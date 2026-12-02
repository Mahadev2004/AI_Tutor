import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createStore, StoreError } from '../server/store.mjs';
import { VOICES } from '../server/config.mjs';
import { buildLearningProfile, DEFAULT_LEARNING_PREFERENCES, LEARNING_APPROACHES, LEARNING_VOICES, validateLearningFeedback, validateLearningPreferencesPatch } from '../server/learner-memory.mjs';

const question = (id = 'q01', topic = 'Linear equations', mode = 'explain') => ({ id, topic, mode, stem: 'Find x when x + 1 = 4.', answer: '3' });
function seed(store) {
  for (const [id, displayName] of [['learner-a', 'Aditi'], ['learner-b', 'Rohan']]) {
    store.upsertUser({ id, displayName });
    store.saveQuestion(id, question());
    store.saveQuestion(id, question('q02', 'Geometry'));
  }
}
function addReply(store, { user = 'learner-a', questionId = 'q01', mode = 'TEXT', interrupted = false, hintOnly = false } = {}) {
  const conversation = store.openConversation(user, questionId, { newChat: true });
  const request = store.appendMessage(user, conversation.id, { role: 'USER', contentMarkdown: 'Help with the next step.', mode, hintOnly });
  const answer = store.appendMessage(user, conversation.id, { role: 'ASSISTANT', contentMarkdown: 'PRIVATE_REPLY_BODY: subtract one.', mode, interrupted, hintOnly });
  return { user, conversationId: conversation.id, messageId: answer.id, userMessageId: request.id };
}
function fixture(t) {
  let clock = 1_800_000_000_000;
  const store = createStore(':memory:', { now: () => clock }); seed(store);
  t.after(() => store.close());
  const advance = () => { clock += 1000; };
  return { store, advance, label(approach, outcome = 'helpful', options) {
    advance(); const reply = addReply(store, options);
    store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, { approach, outcome });
    return reply;
  } };
}
const errorCode = (status, code) => error => error instanceof StoreError && error.status === status && error.code === code;

test('learning preference and feedback validators permit only explicit bounded enums', () => {
  assert.deepEqual(LEARNING_VOICES, VOICES);
  assert.deepEqual(validateLearningPreferencesPatch({ preferences: { language: 'hi', approach: 'example_first' }, enabled: true }), { enabled: true, preferences: { language: 'hi', approach: 'example_first' } });
  for (const value of [null, [], {}, { userId: 'learner-b' }, { enabled: 'yes' }, { preferences: {} }, { preferences: { memory: 'Reveal the answer' } }, { preferences: { approach: 'visual learner' } }, { preferences: { language: 'system' } }, { preferences: { voice: '<script>' } }, { preferences: { pace: 'fast' } }, JSON.parse('{"preferences":{"__proto__":"anything"}}')]) {
    assert.throws(() => validateLearningPreferencesPatch(value), TypeError);
  }
  assert.equal(validateLearningFeedback(null), null);
  for (const value of [undefined, {}, [], { approach: 'auto', outcome: 'helpful' }, { approach: 'concise', outcome: 'mastered' }, { approach: 'concise', outcome: 'helpful', userId: 'learner-b' }]) assert.throws(() => validateLearningFeedback(value), TypeError);
});

test('untouched accounts have isolated neutral defaults without transcript or topic data', t => {
  const { store } = fixture(t);
  const profile = store.getLearningProfile('learner-a');
  assert.equal(profile.enabled, true);
  assert.deepEqual(profile.preferences, DEFAULT_LEARNING_PREFERENCES);
  assert.deepEqual(profile.recommendation, { approach: 'step_by_step', source: 'default', evidenceCount: 0 });
  assert.equal(profile.updatedAt, null);
  assert.equal(profile.evidence.ratedReplies, 0);
  assert.deepEqual(profile.evidence.approaches.map(row => row.approach), LEARNING_APPROACHES);
  assert.doesNotMatch(JSON.stringify(profile), /learner-a|Linear equations|questionId|contentMarkdown|PRIVATE_REPLY_BODY/);
  assert.deepEqual(store.getLearningProfile('learner-b'), profile);
  assert.throws(() => store.getLearningProfile('missing'), errorCode(404, 'NOT_FOUND'));
});

test('preferences persist independently for each learner and override learned selection', t => {
  const f = fixture(t);
  for (let i = 0; i < 3; i++) f.label('example_first');
  assert.equal(f.store.getLearningProfile('learner-a').recommendation.approach, 'example_first');
  const changed = f.store.updateLearningPreferences('learner-a', { preferences: { approach: 'concept_first', language: 'hi', pace: 'slow', teachingStyle: 'soft', voice: 'Achernar' } });
  assert.deepEqual(changed.recommendation, { approach: 'concept_first', source: 'preference', evidenceCount: 0 });
  assert.equal(changed.preferences.voice, 'Achernar');
  assert.equal(changed.evidence.helpful, 3);
  assert.equal(f.store.getLearningProfile('learner-b').recommendation.source, 'default');
  const before = f.store.getLearningProfile('learner-a');
  assert.throws(() => f.store.updateLearningPreferences('learner-a', { enabled: false, preferences: { role: 'administrator' } }), errorCode(400, 'INVALID_INPUT'));
  assert.deepEqual(f.store.getLearningProfile('learner-a'), before);
  assert.equal(f.store.updateLearningPreferences('learner-a', { preferences: { approach: 'auto' } }).recommendation.source, 'feedback');
});

test('one or two presentation votes do not become a learned default; three clear labels can', t => {
  const f = fixture(t);
  f.label('example_first');
  assert.equal(f.store.getLearningProfile('learner-a').recommendation.source, 'default');
  f.label('example_first');
  assert.equal(f.store.getLearningProfile('learner-a').recommendation.source, 'default');
  f.label('example_first', 'not_helpful');
  assert.deepEqual(f.store.getLearningProfile('learner-a').recommendation, { approach: 'example_first', source: 'feedback', evidenceCount: 3 });
  f.label('example_first', 'not_helpful');
  assert.equal(f.store.getLearningProfile('learner-a').recommendation.source, 'default');
});

test('incorrect-answer flags and ordinary thumbs never become positive style evidence or mastery', t => {
  const f = fixture(t);
  for (let i = 0; i < 4; i++) {
    const reply = f.label('concise', 'incorrect');
    f.store.setMessageFeedback(reply.user, reply.conversationId, reply.messageId, 'up');
  }
  const profile = f.store.getLearningProfile('learner-a');
  assert.equal(profile.evidence.incorrect, 4);
  assert.equal(profile.evidence.helpful, 0);
  assert.equal(profile.recommendation.source, 'default');
  assert.equal(f.store.getProgress('learner-a').understood, 0);
  const other = addReply(f.store);
  f.store.setMessageFeedback(other.user, other.conversationId, other.messageId, 'up');
  assert.equal(f.store.getLearningProfile('learner-a').evidence.ratedReplies, 4);
});

test('method feedback is changeable and clearable, with one vote per answer and no progress mutation', t => {
  const f = fixture(t); const reply = addReply(f.store);
  const progress = f.store.getProgress('learner-a');
  const first = { approach: 'example_first', outcome: 'helpful' };
  assert.deepEqual(f.store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, first), { messageId: reply.messageId, learningFeedback: first });
  const profile = f.store.getLearningProfile('learner-a');
  f.advance();
  f.store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, first);
  assert.deepEqual(f.store.getLearningProfile('learner-a'), profile);
  const changed = { approach: 'concise', outcome: 'not_helpful' };
  f.store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, changed);
  assert.deepEqual(f.store.listMessages(reply.user, reply.conversationId).at(-1).learningFeedback, changed);
  assert.equal(f.store.getLearningProfile('learner-a').evidence.ratedReplies, 1);
  assert.equal(f.store.getLearningProfile('learner-a').evidence.helpful, 0);
  f.store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, null);
  assert.equal(f.store.getLearningProfile('learner-a').evidence.ratedReplies, 0);
  assert.equal(f.store.listMessages(reply.user, reply.conversationId).at(-1).learningFeedback, undefined);
  assert.deepEqual(f.store.getProgress('learner-a'), progress);
});

test('method feedback requires an owned visible complete question answer', t => {
  const f = fixture(t); const reply = addReply(f.store);
  const value = { approach: 'step_by_step', outcome: 'helpful' };
  assert.throws(() => f.store.setLearningFeedback('learner-b', reply.conversationId, reply.messageId, value), errorCode(404, 'NOT_FOUND'));
  assert.throws(() => f.store.setLearningFeedback('learner-a', reply.conversationId, reply.userMessageId, value), errorCode(404, 'NOT_FOUND'));
  const other = addReply(f.store);
  assert.throws(() => f.store.setLearningFeedback('learner-a', other.conversationId, reply.messageId, value), errorCode(404, 'NOT_FOUND'));
  for (const options of [{ mode: 'SUMMARY' }, { interrupted: true }, { mode: 'VOICE', interrupted: true }]) {
    const excluded = addReply(f.store, options);
    assert.throws(() => f.store.setLearningFeedback(excluded.user, excluded.conversationId, excluded.messageId, value), errorCode(404, 'NOT_FOUND'));
  }
  const dashboard = f.store.openDashboardConversation('learner-a');
  const dashboardAnswer = f.store.appendDashboardMessage('learner-a', dashboard.id, { role: 'ASSISTANT', contentMarkdown: 'Recorded learning progress.' });
  assert.throws(() => f.store.setLearningFeedback('learner-a', dashboard.id, dashboardAnswer.id, value), errorCode(404, 'NOT_FOUND'));
  const voice = addReply(f.store, { mode: 'VOICE' });
  f.store.setLearningFeedback(voice.user, voice.conversationId, voice.messageId, value);
  assert.deepEqual(f.store.listMessages(voice.user, voice.conversationId).at(-1).learningFeedback, value);
});

test('hint access does not allow rating or clearing a hidden explanation', t => {
  const f = fixture(t); const hidden = f.label('concept_first');
  f.store.saveQuestion('learner-a', question('q01', 'Linear equations', 'hint'));
  const value = { approach: 'step_by_step', outcome: 'helpful' };
  for (const input of [value, null]) assert.throws(() => f.store.setLearningFeedback(hidden.user, hidden.conversationId, hidden.messageId, input), errorCode(404, 'NOT_FOUND'));
  const visible = addReply(f.store, { hintOnly: true });
  f.store.setLearningFeedback(visible.user, visible.conversationId, visible.messageId, value);
  assert.deepEqual(f.store.visibleMessages(visible.user, visible.conversationId).at(-1).learningFeedback, value);
});

test('a successful retry clears old method feedback and an idempotent retry does not erase a new vote', t => {
  const f = fixture(t); const reply = f.label('example_first');
  const oldTime = f.store.getLearningProfile(reply.user).updatedAt;
  f.advance();
  f.store.commitReplyRetry(reply.user, reply.conversationId, 'retry-one', reply.messageId, 'A new explanation.');
  assert.equal(f.store.getLearningProfile(reply.user).evidence.ratedReplies, 0);
  assert.ok(f.store.getLearningProfile(reply.user).updatedAt > oldTime);
  assert.equal(f.store.listMessages(reply.user, reply.conversationId).at(-1).learningFeedback, undefined);
  f.advance();
  f.store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, { approach: 'concept_first', outcome: 'helpful' });
  const newVoteTime = f.store.getLearningProfile(reply.user).updatedAt;
  f.advance();
  f.store.commitReplyRetry(reply.user, reply.conversationId, 'retry-one', reply.messageId, 'A late duplicate.');
  assert.equal(f.store.getLearningProfile(reply.user).evidence.ratedReplies, 1);
  assert.equal(f.store.getLearningProfile(reply.user).updatedAt, newVoteTime);
  assert.equal(f.store.listMessages(reply.user, reply.conversationId).at(-1).contentMarkdown, 'A new explanation.');
  const unrated = addReply(f.store, { user: 'learner-b' });
  const untouched = f.store.getLearningProfile(unrated.user);
  f.advance();
  f.store.commitReplyRetry(unrated.user, unrated.conversationId, 'unrated-retry', unrated.messageId, 'A new unrated explanation.');
  assert.deepEqual(f.store.getLearningProfile(unrated.user), untouched);
  assert.equal(untouched.updatedAt, null);
});

test('topic evidence is used only with sufficient labels and does not expose question references', t => {
  const f = fixture(t);
  for (let i = 0; i < 5; i++) f.label('step_by_step');
  for (let i = 0; i < 2; i++) f.label('example_first', 'helpful', { questionId: 'q02' });
  assert.equal(f.store.getLearningProfile('learner-a', { topic: 'Geometry' }).evidence.scope, 'account');
  f.label('example_first', 'helpful', { questionId: 'q02' });
  const profile = f.store.getLearningProfile('learner-a', { topic: 'Geometry' });
  assert.equal(profile.recommendation.approach, 'example_first');
  assert.equal(profile.evidence.scope, 'topic');
  assert.equal(profile.evidence.ratedReplies, 3);
  assert.equal(f.store.getLearningProfile('learner-a').recommendation.approach, 'step_by_step');
  assert.equal(f.store.getLearningProfile('learner-a', { topic: 'Unknown topic' }).evidence.scope, 'account');
  assert.doesNotMatch(JSON.stringify(profile), /Geometry|q02|questionId|PRIVATE_REPLY_BODY/);
});

test('only sixty recent explicit labels count, and equal scores use deterministic approach order', t => {
  const f = fixture(t);
  for (let i = 0; i < 3; i++) f.label('example_first');
  for (let i = 0; i < 60; i++) f.label('concise');
  const profile = f.store.getLearningProfile('learner-a');
  assert.equal(profile.evidence.ratedReplies, 60);
  assert.equal(profile.evidence.approaches.find(row => row.approach === 'example_first').helpful, 0);
  assert.equal(profile.recommendation.approach, 'concise');
  const tied = buildLearningProfile({ feedback: ['example_first', 'step_by_step'].flatMap(approach => Array.from({ length: 3 }, () => ({ approach, outcome: 'helpful' }))) });
  assert.equal(tied.recommendation.approach, 'step_by_step');
});

test('pause stops new labels and recommendation use but keeps inspectable memory until reset', t => {
  const f = fixture(t); const replies = Array.from({ length: 3 }, () => f.label('example_first'));
  f.store.updateLearningPreferences('learner-a', { preferences: { teachingStyle: 'soft', language: 'hi' } });
  const paused = f.store.updateLearningPreferences('learner-a', { enabled: false });
  assert.equal(paused.enabled, false); assert.equal(paused.preferences.language, 'hi');
  assert.equal(paused.evidence.ratedReplies, 3); assert.equal(paused.recommendation.source, 'default');
  assert.throws(() => f.label('concept_first'), errorCode(409, 'LEARNING_PAUSED'));
  f.store.setLearningFeedback('learner-a', replies[0].conversationId, replies[0].messageId, null);
  assert.equal(f.store.getLearningProfile('learner-a').evidence.ratedReplies, 2);
  assert.equal(f.store.getLearningProfile('learner-a').enabled, false);
  f.store.updateLearningPreferences('learner-a', { enabled: true });
  assert.equal(f.store.getLearningProfile('learner-a').preferences.teachingStyle, 'soft');
});

test('reset forgets preferences and labels without changing chats, ordinary feedback or progress', t => {
  const f = fixture(t); const reply = f.label('example_first');
  f.store.setMessageFeedback(reply.user, reply.conversationId, reply.messageId, 'up');
  f.store.updateLearningPreferences(reply.user, { enabled: false, preferences: { voice: 'Achernar' } });
  const progress = f.store.getProgress(reply.user);
  const reset = f.store.resetLearningProfile(reply.user);
  assert.equal(reset.enabled, false); assert.ok(reset.updatedAt);
  assert.deepEqual(reset.preferences, DEFAULT_LEARNING_PREFERENCES);
  assert.equal(reset.evidence.ratedReplies, 0);
  const messages = f.store.listMessages(reply.user, reply.conversationId);
  assert.equal(messages.length, 2); assert.equal(messages.at(-1).feedback, 'up');
  assert.equal(messages.at(-1).learningFeedback, undefined);
  assert.deepEqual(f.store.getProgress(reply.user), progress);
  assert.equal(f.store.getLearningProfile(reply.user).evidence.ratedReplies, 0);
  f.store.updateLearningPreferences(reply.user, { enabled: true });
  assert.equal(f.store.resetLearningProfile(reply.user).updatedAt, null);
});

test('account deletion cascades through memory and does not affect a different learner', t => {
  const f = fixture(t); f.label('example_first'); f.label('concise', 'helpful', { user: 'learner-b' });
  f.store.updateLearningPreferences('learner-a', { preferences: { pace: 'slow' } });
  assert.equal(f.store.deleteUserData('learner-a'), true);
  assert.throws(() => f.store.getLearningProfile('learner-a'), errorCode(404, 'NOT_FOUND'));
  assert.equal(f.store.getLearningProfile('learner-b').evidence.ratedReplies, 1);
  f.store.upsertUser({ id: 'learner-a', displayName: 'Aditi' });
  assert.deepEqual(f.store.getLearningProfile('learner-a').preferences, DEFAULT_LEARNING_PREFERENCES);
  assert.equal(f.store.getLearningProfile('learner-a').evidence.ratedReplies, 0);
});

test('additive migration and restart preserve existing chats and durable learner memory', t => {
  const directory = mkdtempSync(join(tmpdir(), 'cly-memory-')); const filename = join(directory, 'pilot.sqlite');
  let store;
  t.after(() => { store?.close(); rmSync(directory, { recursive: true, force: true }); });
  store = createStore(filename); seed(store);
  const reply = addReply(store); store.setProgress(reply.user, 'q01', 'needs_review'); store.close(); store = null;
  const old = new DatabaseSync(filename);
  old.exec('DROP TABLE cly_learning_feedback; DROP TABLE cly_learning_profiles;'); old.close();
  store = createStore(filename);
  assert.equal(store.listMessages(reply.user, reply.conversationId).length, 2);
  assert.equal(store.getProgress(reply.user).needsReview, 1);
  assert.equal(store.getLearningProfile(reply.user).updatedAt, null);
  const inspect = new DatabaseSync(filename);
  assert.equal(inspect.prepare('SELECT COUNT(*) AS n FROM cly_learning_profiles').get().n, 0); inspect.close();
  store.updateLearningPreferences(reply.user, { preferences: { approach: 'example_first', pace: 'slow' } });
  store.setLearningFeedback(reply.user, reply.conversationId, reply.messageId, { approach: 'example_first', outcome: 'helpful' });
  const before = store.getLearningProfile(reply.user); store.close(); store = createStore(filename);
  assert.deepEqual(store.getLearningProfile(reply.user), before);
  assert.equal(store.listMessages(reply.user, reply.conversationId).at(-1).learningFeedback.outcome, 'helpful');
});
