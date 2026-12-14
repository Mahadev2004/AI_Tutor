import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig, ROOT } from '../server/config.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { buildTextRequest } from '../server/provider.mjs'
import { buildLecture, buildRecap, buildVideoLessons, gradeAnswer, normaliseCitations, readLessonPosition, readRecap, revealNote, toClientLesson, LECTURE_VOICE_LIMIT_CHARS } from '../server/video-lessons.mjs'

const lessons = JSON.parse(readFileSync(`${ROOT}/data/video-lessons/demo-lessons.json`, 'utf8'))
const library = buildVideoLessons(lessons)
const withNotes = lessons.find(lesson => lesson.clyNotes?.length)
const practice = JSON.parse(readFileSync(`${ROOT}/data/tutor15_questions.json`, 'utf8')).questions[0]

function serverOnlyKeys(value, path = '') {
  if (Array.isArray(value)) return value.flatMap((item, i) => serverOnlyKeys(item, `${path}[${i}]`))
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, child]) => [...(['answer', 'explanation', 'transcript', 'board', 'problems', 'ingest'].includes(key) ? [`${path}.${key}`] : []), ...serverOnlyKeys(child, `${path}.${key}`)])
}

test('the demo lessons load and the page copy never carries answers, explanations or the transcript', () => {
  assert.ok(lessons.length >= 3)
  assert.equal(library.list().length, lessons.length)
  for (const lesson of lessons) {
    const client = toClientLesson(lesson)
    assert.deepEqual(serverOnlyKeys(client), [], lesson.id)
    assert.equal(client.checkpoints.length, lesson.checkpoints.length)
    assert.ok(client.endCheck.length === 5 && client.chapters.length > 0)
  }
  const unsolved = toClientLesson(withNotes).clyNotes.find(note => note.kind === 'UNSOLVED')
  assert.ok(unsolved && !('why' in unsolved))
  assert.throws(() => buildVideoLessons([{ id: 'bad' }]))
})

test('quick checks and end-check questions are marked on the server', () => {
  const lesson = lessons[0]
  const mcq = lesson.checkpoints.find(item => item.format === 'MCQ')
  const wrong = mcq.options.find(option => option.key !== mcq.answer).key
  assert.equal(gradeAnswer(lesson, mcq.id, { format: 'MCQ', choice: mcq.answer.toLowerCase() }).correct, true)
  const miss = gradeAnswer(lesson, mcq.id, { format: 'MCQ', choice: wrong })
  assert.equal(miss.correct, false); assert.equal(miss.answer, mcq.answer); assert.ok(miss.explanation)
  const tita = lessons.flatMap(item => item.checkpoints.map(check => ({ item, check }))).find(entry => entry.check.format === 'TITA')
  assert.equal(gradeAnswer(tita.item, tita.check.id, { format: 'TITA', value: ` ${tita.check.answer} ` }).correct, true)
  assert.equal(gradeAnswer(tita.item, tita.check.id, { format: 'TITA', value: String(Number(tita.check.answer) + 1) }).correct, false)
  assert.equal(gradeAnswer(tita.item, tita.check.id, { format: 'TITA', value: 'twelve' }), null)
  assert.equal(gradeAnswer(lesson, mcq.id, { format: 'MCQ', choice: 'E' }), null)
  assert.equal(gradeAnswer(lesson, 'q999', { format: 'MCQ', choice: 'A' }), null)
  const end = lesson.endCheck[0]
  assert.equal(gradeAnswer(lesson, end.id, end.format === 'MCQ' ? { format: 'MCQ', choice: end.answer } : { format: 'TITA', value: end.answer }).correct, true)
})

test('Cly reads the lecture and where the learner is, without spoiling an open check or an unrevealed answer', () => {
  const lesson = withNotes
  const late = lesson.source.durationSec - 1
  const { material, position } = buildLecture(lesson, { videoSec: late })
  assert.match(material, /^VIDEO LESSON:/)
  assert.ok(material.includes(lesson.transcript[0].spoken))
  assert.match(position, /WHERE THE LEARNER IS: paused at/)
  const note = lesson.clyNotes.find(item => item.kind === 'UNSOLVED')
  assert.ok(position.includes(note.question) && !position.includes(note.why))
  assert.ok(buildLecture(lesson, { videoSec: late, revealedNoteIds: [note.id] }).position.includes(note.why))
  // A problem the video never works out keeps its answer out of the lecture until it is revealed.
  const unsolved = lesson.problems.find(problem => problem.solvedAtSec === null)
  assert.ok(unsolved && !material.includes(unsolved.answer))
  const check = lesson.checkpoints.find(item => item.format === 'MCQ')
  const open = buildLecture(lesson, { videoSec: check.atSec, openCheckId: check.id }).position
  assert.match(open, /OPEN QUICK CHECK/)
  assert.ok(!open.includes(check.explanation))
  assert.match(buildLecture(lesson, { videoSec: 0 }).position, /at the start/)
  assert.ok(buildLecture(lesson, { videoSec: 0, limitChars: 3000 }).material.length < buildLecture(lesson, { videoSec: 0 }).material.length)
  assert.ok(buildLecture(lesson, { videoSec: 0, limitChars: LECTURE_VOICE_LIMIT_CHARS }).material.length <= LECTURE_VOICE_LIMIT_CHARS + 500)
  assert.equal(revealNote(lesson, note.id).answer, note.answer)
  assert.equal(revealNote(lesson, 'n999'), null)
})

test('cited moments snap to a transcript line and times outside the video are not left as links', () => {
  const lesson = lessons[0]
  const line = lesson.transcript[2]
  const inside = `${Math.floor((line.startSec + 0.5) / 60)}:${String(Math.floor(line.startSec + 0.5) % 60).padStart(2, '0')}`
  assert.match(normaliseCitations(`See [[t:${inside}]].`, lesson), /\[\[t:\d+:\d{2}\]\]/)
  assert.equal(normaliseCitations('At [[t:99:00]].', lesson), 'At 99:00.')
  assert.equal(normaliseCitations('At [[t:soon]].', lesson), 'At .')
  assert.throws(() => readLessonPosition({ videoSec: -1 }))
  assert.throws(() => readLessonPosition({ openCheckId: 'x' }))
  assert.deepEqual(readLessonPosition({ videoSec: 12, revealedNoteIds: ['n1'] }), { videoSec: 12, revealedNoteIds: ['n1'] })
})

test('a practice question prompt is unchanged: no lecture text reaches it', () => {
  const prompt = buildTutorInstruction(practice)
  assert.equal(prompt, buildTutorInstruction({ ...practice, lecture: undefined }))
  assert.doesNotMatch(prompt, /VIDEO LESSON|WHERE THE LEARNER IS|\[\[t:/)
  const body = buildTextRequest(practice, 'Explain.', [])
  assert.equal(body.generationConfig.responseMimeType, 'application/json')
  assert.match(body.systemInstruction.parts[0].text, /never spell an operation or relation in words/)
  assert.doesNotMatch(body.systemInstruction.parts[0].text, /VIDEO LESSON/)
})

test('the video lessons API: library, lesson, marking, reveal, and a Cly turn that knows the playhead', async t => {
  const seen = []
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock' })
  const app = createApp({ config, store, textProvider: async (_config, args) => { seen.push(args.question); return 'Look again at [[t:0:01]] and [[t:120:00]].' } })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  assert.equal((await call('/video-lessons')).status, 401)
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  const list = await call('/video-lessons', { cookie })
  assert.equal(list.data.lessons.length, lessons.length)
  const lesson = withNotes
  const opened = await call(`/video-lessons/${lesson.id}`, { cookie })
  assert.equal(opened.status, 200)
  assert.deepEqual(serverOnlyKeys(opened.data.lesson), [])
  assert.equal(opened.data.questionId, `vl-${lesson.id}`)
  assert.equal((await call('/video-lessons/yt-AAAAAAAAAAA', { cookie })).status, 404)
  const check = lesson.checkpoints[0]
  const marked = await call(`/video-lessons/${lesson.id}/answers`, { cookie, body: { questionId: check.id, format: check.format, ...(check.format === 'MCQ' ? { choice: check.answer } : { value: check.answer }) } })
  assert.equal(marked.data.correct, true)
  assert.equal((await call(`/video-lessons/${lesson.id}/answers`, { cookie, body: { questionId: check.id, format: 'MCQ', choice: 'Z' } })).status, 400)
  const note = lesson.clyNotes.find(item => item.kind === 'UNSOLVED')
  assert.equal((await call(`/video-lessons/${lesson.id}/notes/${note.id}/reveal`, { cookie, body: {} })).data.answer, note.answer)

  // The practice list keeps its banks; a lesson's Cly question sits in its own bank.
  const questions = (await call('/questions', { cookie })).data
  assert.ok(questions.questions.some(item => item.id === `vl-${lesson.id}` && item.bankId === 'video-lessons'))
  assert.ok(!questions.banks.some(bank => bank.id === 'video-lessons'))

  const conversation = (await call('/conversations', { cookie, body: { questionId: `vl-${lesson.id}` } })).data.conversation.id
  const turn = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Why does the power multiply?', clientTurnId: 'turn-1', videoSec: 200, revealedNoteIds: [note.id] } })
  assert.equal(turn.status, 200, JSON.stringify(turn.data))
  assert.match(seen[0].lecture.material, /VIDEO LESSON/)
  assert.match(seen[0].lecture.position, /paused at 3:20/)
  assert.equal(seen[0].cachedVisual, undefined)
  const reply = turn.data.messages.at(-1).contentMarkdown
  assert.match(reply, /\[\[t:0:\d{2}\]\]/)
  assert.ok(reply.includes('120:00') && !reply.includes('[[t:120:00]]'))
  assert.equal((await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'x', clientTurnId: 'turn-2', videoSec: 'late' } })).status, 400)

  const recapTurn = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Recap this lesson for me.', clientTurnId: 'turn-r', videoSec: 300, recap: { watchedSec: 300, moments: [], answers: [{ id: check.id, response: check.format === 'MCQ' ? check.answer : check.answer }] } } })
  assert.equal(recapTurn.status, 200, JSON.stringify(recapTurn.data))
  assert.match(seen.at(-1).lecture.position, /PRESSED RECAP[\s\S]*Why does the power multiply\?/)
  // Trying the recap again sends its record again, so the new reply still has it.
  const recapReply = recapTurn.data.retryableMessageId
  const retried = await call(`/conversations/${conversation}/retry`, { cookie, body: { messageId: recapReply, clientTurnId: 'retry-r', videoSec: 300, recap: { watchedSec: 300, moments: [], answers: [] } } })
  assert.equal(retried.status, 200, JSON.stringify(retried.data))
  assert.match(seen.at(-1).lecture.position, /PRESSED RECAP/)
  assert.ok(!/"Recap this lesson for me\."/.test(seen.at(-1).lecture.position))
  assert.equal((await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Recap', clientTurnId: 'turn-r2', recap: { watchedSec: 'all' } } })).status, 400)

  // A practice turn carries no lecture, whatever the page sends.
  const practiceChat = (await call('/conversations', { cookie, body: { questionId: practice.id } })).data.conversation.id
  await call(`/conversations/${practiceChat}/turns`, { cookie, body: { message: 'Explain.', clientTurnId: 'turn-3', videoSec: 10 } })
  assert.equal(seen.at(-1).lecture, undefined)
  assert.equal((await call(`/conversations/${practiceChat}/turns`, { cookie, body: { message: 'Recap', clientTurnId: 'turn-4', recap: {} } })).status, 400)
})

test('the recap is built from what the learner did, marked again on the server, without unanswered end-check keys', () => {
  const lesson = lessons[0]
  const mcq = lesson.checkpoints.find(item => item.format === 'MCQ')
  const wrong = mcq.options.find(option => option.key !== mcq.answer).key
  const [answered, unanswered] = lesson.endCheck
  const response = answered.format === 'MCQ' ? answered.answer : answered.answer
  const recap = buildRecap(lesson, readRecap({ watchedSec: lesson.source.durationSec, moments: [{ atSec: 30, note: 'fixed cost' }], answers: [{ id: mcq.id, response: wrong }, { id: answered.id, response }] }), ['Why subtract?'])
  assert.match(recap, /THE LEARNER PRESSED RECAP/)
  assert.ok(recap.includes(`Missed: "${mcq.question}"`) && recap.includes(`the answer is ${mcq.answer}`))
  assert.ok(recap.includes('"Why subtract?"') && recap.includes('fixed cost'))
  assert.match(recap, /Score: 1 of 5 answered, 1 right/)
  assert.ok(!recap.includes(unanswered.question) && !recap.includes(unanswered.explanation))
  assert.match(buildRecap(lesson, readRecap({}), []), /not answered any of its 5 questions/)
  for (const bad of [[], { watchedSec: -1 }, { answers: [{ id: 'x', response: 'A' }] }, { moments: [{ atSec: 1, note: 'n'.repeat(301) }] }, { extra: 1 }]) assert.throws(() => readRecap(bad))
})
