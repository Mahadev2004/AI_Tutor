import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createStore, StoreError } from '../server/store.mjs';
import { normalizeQuestion, readCookie, sessionCookie, signSiteToken, verifySiteToken } from '../server/auth.mjs';

const SECRET = 'test-only-signing-secret-32-characters-minimum';
const NOW = 1_800_000_000;
const question = (id = 'q01') => ({ id, topic: 'Linear equations', stem: 'Find the value of 2a + 3b − 3c.', answer: '18', solution_steps: ['Use the two given equations.'], mode: 'explain' });
const claims = (overrides = {}) => ({ sub: 'learner-a', name: 'Aditi', iat: NOW, exp: NOW + 60, nonce: 'nonce_with_twenty_or_more_characters', questions: [question()], ...overrides });
function signedRaw(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `cly-site-v1.${encoded}.${createHmac('sha256', SECRET).update(`cly-site-v1.${encoded}`).digest('base64url')}`;
}
function fixture(t, filename = ':memory:') {
  let time = NOW * 1000;
  const store = createStore(filename, { now: () => time });
  t.after(() => store.close());
  for (const [id, displayName] of [['learner-a', 'Aditi'], ['learner-b', 'Rohan']]) {
    store.upsertUser({ id, displayName });
    store.saveQuestion(id, question());
    store.saveQuestion(id, question('q02'));
  }
  return { store, advance: (ms) => { time += ms; } };
}
const notFound = (fn) => assert.throws(fn, (error) => error instanceof StoreError && error.status === 404 && error.code === 'NOT_FOUND');

test('signed token round trip and validated fields', () => {
  const token = signSiteToken(claims(), SECRET, { now: NOW });
  assert.deepEqual(verifySiteToken(token, SECRET, { now: NOW }), claims());
  assert.equal(verifySiteToken(token, SECRET + 'wrong', { now: NOW }), null);
  assert.equal(verifySiteToken(token, SECRET, { now: NOW + 60 }), null);
});

test('signature and fixed format cannot be tampered', () => {
  const token = signSiteToken(claims(), SECRET, { now: NOW });
  const [, body, signature] = token.split('.');
  const other = Buffer.from(JSON.stringify(claims({ sub: 'learner-b' }))).toString('base64url');
  for (const bad of [token + '.extra', `other.${body}.${signature}`, `cly-site-v1.${other}.${signature}`, `cly-site-v1.${body}.`]) {
    assert.equal(verifySiteToken(bad, SECRET, { now: NOW }), null);
  }
});

for (const [label, override] of [
  ['expired', { exp: NOW }], ['too long', { exp: NOW + 121 }],
  ['future issue', { iat: NOW + 10, exp: NOW + 30 }], ['reversed dates', { exp: NOW - 1 }],
  ['non-numeric issue', { iat: 'now' }], ['short nonce', { nonce: 'short' }],
  ['empty user', { sub: '' }], ['empty name', { name: '' }],
  ['no context', { questions: [] }], ['duplicate context', { questions: [question(), question()] }],
  ['unknown question mode', { questions: [{ ...question(), mode: 'admin' }] }],
  ['too many questions', { questions: Array.from({ length: 16 }, (_, i) => question(`q${i}`)) }],
]) {
  test(`rejects correctly signed but invalid claims: ${label}`, () => {
    assert.equal(verifySiteToken(signedRaw(claims(override)), SECRET, { now: NOW }), null);
  });
}

test('token size is bounded before parsing and signing secrets must be long enough', () => {
  assert.equal(verifySiteToken('x'.repeat(100_000), SECRET, { now: NOW }), null);
  assert.throws(() => signSiteToken(claims(), 'short', { now: NOW }));
  assert.equal(verifySiteToken(signedRaw(claims()), 'short', { now: NOW }), null);
});

test('hint question references strip hidden solution fields and unknown values', () => {
  const input = { ...question(), mode: 'hint', alternate_method: ['Secret answer'], common_misconceptions: ['Use 18'], apiKey: 'not-to-be-stored' };
  assert.deepEqual(normalizeQuestion(input), { id: 'q01', topic: 'Linear equations', stem: input.stem, mode: 'hint' });
  const token = signSiteToken(claims({ questions: [input] }), SECRET, { now: NOW });
  const decoded = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(decoded.questions[0].answer, undefined);
  assert.equal(decoded.questions[0].apiKey, undefined);
});

test('question validation bounds strings and list sizes', () => {
  assert.throws(() => normalizeQuestion({ ...question(), stem: 'x'.repeat(12_001) }));
  assert.throws(() => normalizeQuestion({ ...question(), solution_steps: Array(25).fill('step') }));
  assert.throws(() => normalizeQuestion({ ...question(), solution_steps: ['x'.repeat(2_001)] }));
  assert.throws(() => normalizeQuestion({ ...question(), id: ' bad-id ' }));
  assert.throws(() => normalizeQuestion({ ...question(), topic: '' }));
  assert.throws(() => normalizeQuestion({ ...question(), answer: { value: '18' } }));
  assert.throws(() => normalizeQuestion({ ...question(), answer: Number.NaN }));
});

test('original 15-question reference pack loads and persists all authored step structures', (t) => {
  const { store } = fixture(t);
  const bank = JSON.parse(readFileSync(new URL('../data/tutor15_questions.json', import.meta.url), 'utf8'));
  assert.equal(bank.questions.length, 15);
  for (const original of bank.questions) {
    store.saveQuestion('learner-a', original);
    const saved = store.getQuestion('learner-a', original.id);
    assert.deepEqual(saved.solution_steps, original.solution_steps);
    assert.deepEqual(saved.common_misconceptions, original.common_misconceptions);
    assert.equal(saved.alternate_method, original.alternate_method);
    assert.equal(saved.displayNumber, original.display_number);
    assert.equal(saved.answer, original.answer);
  }
  assert.equal(store.listQuestions('learner-a').length, 15);
});

test('reference objects are bounded, whitelisted and stripped from hint context', () => {
  const input = { ...question(), solution_steps: [{ title: 'One step', expression: 'a = 8', explanation: 'Use the shared difference.', apiKey: 'discarded' }], common_misconceptions: [{ mistake: 'Too many variables.', correction: 'Use their difference.', privateData: 'discarded' }] };
  const checked = normalizeQuestion(input);
  assert.equal(checked.solution_steps[0].apiKey, undefined);
  assert.equal(checked.common_misconceptions[0].privateData, undefined);
  assert.equal(normalizeQuestion({ ...input, mode: 'hint' }).solution_steps, undefined);
  assert.throws(() => normalizeQuestion({ ...input, solution_steps: [{ expression: 'x'.repeat(2_001) }] }));
  assert.throws(() => normalizeQuestion({ ...input, common_misconceptions: [{ mistake: 'No correction' }] }));
});

test('cookie parser accepts one opaque value and rejects ambiguity/injection', () => {
  const token = 'x'.repeat(43);
  assert.equal(readCookie({ headers: { cookie: `foo=bar; cly_session=${token}; other=1` } }), token);
  assert.equal(readCookie({ headers: { cookie: `cly_session=${token}; cly_session=${token}` } }), null);
  assert.equal(readCookie({ headers: { cookie: 'cly_session=short' } }), null);
  assert.equal(readCookie({ headers: { cookie: `cly_session=${token}%0a` } }), null);
  assert.equal(readCookie({ headers: { cookie: 'x'.repeat(9_000) } }), null);
});

test('cookies have explicit security flags and bounded expiration', () => {
  const cookie = sessionCookie('x'.repeat(43), { secure: true, maxAge: 60 });
  for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/', 'Max-Age=60']) assert.ok(cookie.includes(flag));
  assert.ok(!sessionCookie('x'.repeat(43), { secure: false }).includes('; Secure'));
  assert.ok(sessionCookie('', { secure: true, maxAge: 0 }).includes('Max-Age=0'));
  assert.throws(() => sessionCookie('oops; injected=true'));
  assert.throws(() => sessionCookie('', { maxAge: 60 }));
  assert.throws(() => sessionCookie('x'.repeat(43), { maxAge: -1 }));
});

test('user updates retain stable ID, not a name-based identity', (t) => {
  const { store } = fixture(t);
  store.upsertUser({ id: 'learner-a', displayName: 'Rohan' });
  assert.equal(store.getUser('learner-a').displayName, 'Rohan');
  assert.equal(store.getUser('learner-b').id, 'learner-b');
  assert.equal(store.getUser('missing'), null);
});

test('opening a conversation neither discusses nor marks understanding', (t) => {
  const { store } = fixture(t);
  const first = store.openConversation('learner-a', 'q01');
  const second = store.openConversation('learner-a', 'q01');
  assert.equal(first.id, second.id);
  const progress = store.getProgress('learner-a');
  assert.equal(progress.discussed, 0);
  assert.equal(progress.understood, 0);
  assert.equal(progress.doubtsAsked, 0);
  assert.equal(progress.items[0].status, 'not_started');
});

test('every conversation and message operation enforces ownership', (t) => {
  const { store } = fixture(t);
  const own = store.openConversation('learner-a', 'q01');
  assert.equal(store.getConversation('learner-b', own.id), null);
  notFound(() => store.listMessages('learner-b', own.id));
  notFound(() => store.appendMessage('learner-b', own.id, { role: 'USER', contentMarkdown: 'Hijack' }));
  notFound(() => store.saveTurnResult('learner-b', own.id, 'client-1', {}));
  notFound(() => store.commitTurn('learner-b', own.id, 'client-1', { userText: 'Hijack', assistantText: 'No' }));
  assert.equal(store.getTurnResult('learner-b', own.id, 'client-1'), null);
});

test('question references are scoped per user, even when IDs match', (t) => {
  const { store } = fixture(t);
  store.saveQuestion('learner-a', { ...question(), answer: 'A-only' });
  assert.equal(store.getQuestion('learner-a', 'q01').answer, 'A-only');
  assert.equal(store.getQuestion('learner-b', 'q01').answer, '18');
  store.saveQuestion('learner-a', question('private-a'));
  assert.equal(store.getQuestion('learner-b', 'private-a'), null);
  notFound(() => store.openConversation('learner-b', 'private-a'));
  notFound(() => store.setProgress('learner-b', 'private-a', 'understood'));
});

test('durable commits increment discussion once and replay returns current history', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  const first = store.commitTurn('learner-a', conversation.id, 'turn-1', { userText: 'Why subtract?', assistantText: 'To remove the shared quantity.' });
  assert.equal(first.messages.length, 2);
  assert.equal(first.progress.discussed, 1);
  assert.equal(first.progress.doubtsAsked, 1);
  store.commitTurn('learner-a', conversation.id, 'turn-2', { userText: 'Show that step.', assistantText: 'Here is the next step.' });
  const replay = store.commitTurn('learner-a', conversation.id, 'turn-1', { userText: 'Changed', assistantText: 'Changed' });
  assert.equal(replay.messages.length, 4);
  assert.equal(replay.messages[0].contentMarkdown, 'Why subtract?');
  assert.equal(replay.progress.doubtsAsked, 2);
  assert.equal(store.getProgress('learner-b').doubtsAsked, 0);
});

test('trusted hint markers persist across consecutive turns without marking prior explanation history', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  store.commitTurn('learner-a', conversation.id, 'explain-1', { userText: 'Solve it', assistantText: 'The answer is 18.' });
  store.commitTurn('learner-a', conversation.id, 'hint-1', { userText: 'Give me a hint', assistantText: 'Look at the shared difference.', hintOnly: true });
  store.commitTurn('learner-a', conversation.id, 'hint-2', { userText: 'Why that difference?', assistantText: 'It occurs in both equations.', hintOnly: true });
  const messages = store.listMessages('learner-a', conversation.id);
  assert.equal(messages[0].hintOnly, undefined);
  assert.equal(messages[1].hintOnly, undefined);
  assert.equal(messages.slice(2).length, 4);
  assert.ok(messages.slice(2).every((message) => message.hintOnly === true));
  // A replay must not relabel old answer-bearing material as hint-only.
  store.commitTurn('learner-a', conversation.id, 'explain-1', { userText: 'Changed', assistantText: 'Changed', hintOnly: true });
  assert.equal(store.listMessages('learner-a', conversation.id)[1].hintOnly, undefined);
  const spoken = store.appendMessage('learner-a', conversation.id, { role: 'USER', contentMarkdown: 'Explain that hint.', mode: 'VOICE', hintOnly: true });
  assert.equal(spoken.hintOnly, true);
  assert.throws(() => store.appendMessage('learner-a', conversation.id, { role: 'USER', contentMarkdown: 'x', hintOnly: 'true' }));
});

test('hint marker migration treats legacy messages as untrusted for hint history', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cly-hint-migration-'));
  const filename = join(directory, 'cly.sqlite');
  let store;
  let raw;
  try {
    store = createStore(filename);
    store.upsertUser({ id: 'learner-a', displayName: 'Aditi' });
    store.saveQuestion('learner-a', question());
    const conversation = store.openConversation('learner-a', 'q01');
    store.commitTurn('learner-a', conversation.id, 'old', { userText: 'Solve it', assistantText: 'The answer is 18.' });
    store.close(); store = null;
    raw = new DatabaseSync(filename);
    raw.exec('ALTER TABLE cly_messages DROP COLUMN hint_only');
    raw.close(); raw = null;
    store = createStore(filename);
    assert.ok(store.listMessages('learner-a', conversation.id).every((message) => message.hintOnly === undefined));
    store.commitTurn('learner-a', conversation.id, 'new-hint', { userText: 'A hint please', assistantText: 'Use the shared difference.', hintOnly: true });
    assert.ok(store.listMessages('learner-a', conversation.id).slice(2).every((message) => message.hintOnly === true));
  } finally { raw?.close(); store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('failed complete-turn write rolls back messages, activity and dedupe marker', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  assert.throws(() => store.commitTurn('learner-a', conversation.id, 'turn-1', { userText: 'Valid', assistantText: '' }));
  assert.deepEqual(store.listMessages('learner-a', conversation.id), []);
  assert.equal(store.getProgress('learner-a').doubtsAsked, 0);
  assert.equal(store.getTurnResult('learner-a', conversation.id, 'turn-1'), null);
});

test('summaries do not manufacture discussed questions or extra doubts', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  store.commitTurn('learner-a', conversation.id, 'summary-1', { userText: 'My progress?', assistantText: store.getProgress('learner-a').summary, mode: 'SUMMARY' });
  assert.equal(store.getProgress('learner-a').discussed, 0);
  assert.equal(store.getProgress('learner-a').doubtsAsked, 0);
  assert.equal(store.listMessages('learner-a', conversation.id)[0].mode, 'SUMMARY');
});

test('assistant claims cannot set understood; self-report is explicit and user isolated', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  store.appendMessage('learner-a', conversation.id, { role: 'ASSISTANT', contentMarkdown: 'You have mastered this.' });
  assert.equal(store.getProgress('learner-a').understood, 0);
  const progress = store.setProgress('learner-a', 'q01', 'understood');
  assert.equal(progress.understood, 1);
  assert.equal(progress.discussed, 0);
  assert.equal(store.getProgress('learner-b').understood, 0);
  assert.match(progress.summary, /self-reported/);
  assert.match(progress.summary, /not a test score/);
  assert.throws(() => store.setProgress('learner-a', 'q01', 'mastered'));
});

test('voice transcripts keep interruption metadata without inferring understanding', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  store.appendMessage('learner-a', conversation.id, { role: 'USER', contentMarkdown: 'What does that mean?', mode: 'VOICE' });
  store.appendMessage('learner-a', conversation.id, { role: 'ASSISTANT', contentMarkdown: 'The full generated reply.', mode: 'VOICE', interrupted: true });
  const messages = store.listMessages('learner-a', conversation.id);
  assert.equal(messages[1].interrupted, true);
  assert.equal(store.getProgress('learner-a').understood, 0);
  assert.equal(store.getProgress('learner-a').doubtsAsked, 1);
});

test('new chat starts a new transcript but preserves learning records', (t) => {
  const { store } = fixture(t);
  const old = store.openConversation('learner-a', 'q01');
  store.commitTurn('learner-a', old.id, 'turn-1', { userText: 'Help', assistantText: 'One step.' });
  store.setProgress('learner-a', 'q01', 'needs_review');
  const current = store.openConversation('learner-a', 'q01', { newChat: true });
  assert.notEqual(current.id, old.id);
  assert.equal(store.listMessages('learner-a', current.id).length, 0);
  assert.equal(store.getProgress('learner-a').needsReview, 1);
  assert.equal(store.getProgress('learner-a').doubtsAsked, 1);
});

test('session expiration, display name updates and logout are enforced', (t) => {
  const { store, advance } = fixture(t);
  const token = store.createSession('learner-a', { ttlSeconds: 60 });
  assert.equal(token.length, 43);
  assert.equal(store.getSession(token).userId, 'learner-a');
  store.upsertUser({ id: 'learner-a', displayName: 'Updated' });
  assert.equal(store.getSession(token).displayName, 'Updated');
  advance(60_000);
  assert.equal(store.getSession(token), null);
  const live = store.createSession('learner-a');
  assert.equal(store.deleteSession(live), true);
  assert.equal(store.getSession(live), null);
  assert.equal(store.deleteSession('bad'), false);
});

test('session question scope is explicit, owned, immutable in storage and separate from history', (t) => {
  const { store } = fixture(t);
  const limited = store.createSession('learner-a', { questionIds: ['q01'] });
  const session = store.getSession(limited);
  assert.deepEqual(session.questionIds, ['q01']);
  session.questionIds.push('q02');
  assert.deepEqual(store.getSession(limited).questionIds, ['q01']);
  assert.equal(store.getSession(store.createSession('learner-a')).questionIds, null);
  assert.deepEqual(store.getSession(store.createSession('learner-a', { questionIds: [] })).questionIds, []);
  assert.throws(() => store.createSession('learner-a', { questionIds: ['q01', 'q01'] }));
  notFound(() => store.createSession('learner-a', { questionIds: ['not-authorized'] }));
  assert.equal(store.getProgress('learner-a').totalQuestions, 2, 'historical progress remains user-scoped, not session-scoped');
});

test('site nonce replay is denied even for another user/session', (t) => {
  const { store } = fixture(t);
  assert.equal(store.consumeNonce(claims().nonce, NOW + 60), true);
  assert.equal(store.consumeNonce(claims().nonce, NOW + 60), false);
  assert.equal(store.consumeNonce('short', NOW + 60), false);
  assert.equal(store.consumeNonce(claims().nonce + 'expired', NOW), false);
  assert.equal(store.consumeNonce(claims().nonce + 'long', NOW + 1000), false);
});

test('messages, progress, sessions and replay protection survive a restart', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cly-store-'));
  const filename = join(directory, 'cly.sqlite');
  let store;
  try {
    store = createStore(filename, { now: () => NOW * 1000 });
    store.upsertUser({ id: 'learner-a', displayName: 'Aditi' });
    store.saveQuestion('learner-a', question());
    const conversation = store.openConversation('learner-a', 'q01');
    store.commitTurn('learner-a', conversation.id, 'turn-1', { userText: 'Explain', assistantText: 'Use the two equations.' });
    store.setProgress('learner-a', 'q01', 'understood');
    const token = store.createSession('learner-a', { questionIds: ['q01'] });
    store.consumeNonce(claims().nonce, NOW + 60);
    store.close();
    store = createStore(filename, { now: () => NOW * 1000 });
    assert.equal(store.listMessages('learner-a', conversation.id).length, 2);
    assert.equal(store.getProgress('learner-a').understood, 1);
    assert.equal(store.getSession(token).userId, 'learner-a');
    assert.deepEqual(store.getSession(token).questionIds, ['q01']);
    assert.equal(store.consumeNonce(claims().nonce, NOW + 60), false);
    assert.ok(store.getTurnResult('learner-a', conversation.id, 'turn-1'));
    store.close(); store = null;
    assert.equal(readFileSync(filename).includes(Buffer.from(token)), false, 'database must not store opaque session tokens in plaintext');
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('trusted account erasure cascades only that user and revokes sessions', (t) => {
  const { store } = fixture(t);
  const conversation = store.openConversation('learner-a', 'q01');
  store.commitTurn('learner-a', conversation.id, 'turn-1', { userText: 'Help', assistantText: 'A step.' });
  const token = store.createSession('learner-a');
  assert.equal(store.deleteUserData('learner-a'), true);
  assert.equal(store.getSession(token), null);
  assert.equal(store.getUser('learner-a'), null);
  assert.equal(store.getConversation('learner-a', conversation.id), null);
  assert.equal(store.getUser('learner-b').displayName, 'Rohan');
  assert.equal(store.listQuestions('learner-b').length, 2);
});

test('input strings are query parameters, not executable SQL', (t) => {
  const { store } = fixture(t);
  const id = "x'); DROP TABLE cly_users; --";
  store.saveQuestion('learner-a', question(id));
  assert.equal(store.getQuestion('learner-a', id).id, id);
  assert.equal(store.getUser('learner-b').displayName, 'Rohan');
});
