import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig, ROOT } from '../server/config.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { parseStartTime, parseYouTubeLink, checkYouTubeVideo } from '../server/learning-room/link.mjs'
import { buildRoomContext, contextWindow, CONTEXT_SEC, normaliseCitations, readRoomPosition } from '../server/learning-room/context.mjs'
import { CLIP_CONCURRENCY, clipsBetween, createTranscriber, mockClipReader, parseClipReply } from '../server/learning-room/transcript.mjs'
import { callGeminiJson, joinStream } from '../server/learning-room/gemini.mjs'
import { geminiQuiz, gradeQuizAnswer, readQuizReply, toClientQuiz } from '../server/learning-room/quiz.mjs'
import { bankSections, createLearningRoom, stopSections } from '../server/learning-room/service.mjs'
import { quizPrompt } from '../server/learning-room/quiz.mjs'

const mockSource = JSON.parse(readFileSync(`${ROOT}/data/learning-room/mock-source.json`, 'utf8'))
const practice = JSON.parse(readFileSync(`${ROOT}/data/tutor15_questions.json`, 'utf8')).questions[0]
const ID = 'dIkSolqAef8'

test('the link parser takes every common YouTube link form and its start time', () => {
  const cases = [
    [`https://www.youtube.com/watch?v=${ID}`, 0],
    [`https://youtube.com/watch?v=${ID}&t=90`, 90],
    [`https://m.youtube.com/watch?feature=share&v=${ID}&t=1m30s`, 90],
    [`www.youtube.com/watch?v=${ID}&list=PL123&index=2`, 0],
    [`https://youtu.be/${ID}`, 0],
    [`https://youtu.be/${ID}?si=abc&t=75`, 75],
    [`youtu.be/${ID}?t=1h2m3s`, 3723],
    [`https://www.youtube.com/shorts/${ID}`, 0],
    [`https://www.youtube.com/embed/${ID}?start=42`, 42],
    [`https://www.youtube-nocookie.com/embed/${ID}`, 0],
    [`https://www.youtube.com/live/${ID}?feature=share`, 0],
    [`https://www.youtube.com/watch?v=${ID}#t=2:05`, 125],
    [`  ${ID}  `, 0],
  ]
  for (const [input, startSec] of cases) assert.deepEqual(parseYouTubeLink(input), { videoId: ID, startSec }, input)
  for (const bad of ['', 'hello', 'https://vimeo.com/123456', `https://www.youtube.com/watch?v=${ID.slice(0, 10)}`, 'https://www.youtube.com/channel/UC123', `https://evil.com/watch?v=${ID}`, `https://youtube.com.evil.com/watch?v=${ID}`, `javascript:alert(1)//youtu.be/${ID}`, 'https://youtu.be/']) {
    assert.equal(parseYouTubeLink(bad), null, bad)
  }
  // An unreadable start time plays from the beginning rather than rejecting the link.
  assert.deepEqual(parseYouTubeLink(`https://youtu.be/${ID}?t=soon`), { videoId: ID, startSec: 0 })
  assert.equal(parseStartTime('2m'), 120)
  assert.equal(parseStartTime('1:02:03'), 3723)
  assert.equal(parseStartTime('abc'), null)
})

test('the YouTube check reports private, blocked and public videos', async () => {
  const reply = status => async () => new Response(status === 200 ? JSON.stringify({ title: '  Profit  and loss ', author_name: 'Teacher' }) : 'x', { status })
  assert.deepEqual(await checkYouTubeVideo(ID, { fetchImpl: reply(200) }), { videoId: ID, url: `https://www.youtube.com/watch?v=${ID}`, title: 'Profit and loss', channel: 'Teacher' })
  await assert.rejects(checkYouTubeVideo(ID, { fetchImpl: reply(401) }), { code: 'NOT_EMBEDDABLE' })
  await assert.rejects(checkYouTubeVideo(ID, { fetchImpl: reply(404) }), { code: 'NOT_FOUND' })
  await assert.rejects(checkYouTubeVideo(ID, { fetchImpl: async () => { throw new Error('offline') } }), { code: 'YOUTUBE_UNREACHABLE' })
})

test('a doubt reads the two minutes before the pause, and the position is checked', () => {
  assert.deepEqual(contextWindow(300), { fromSec: 300 - CONTEXT_SEC, toSec: 300 })
  assert.deepEqual(contextWindow(45), { fromSec: 0, toSec: 45 })
  const lines = [
    { startSec: 150, endSec: 160, spoken: 'too early' },
    { startSec: 175, endSec: 185, spoken: 'runs into the window' },
    { startSec: 250, endSec: 258, spoken: 'the key step' },
    { startSec: 301, endSec: 310, spoken: 'after the pause' },
  ]
  const board = [{ atSec: 170, latex: 'x', description: 'before' }, { atSec: 251, latex: 'a^2+b^2', description: 'the identity' }]
  const { material, position } = buildRoomContext({ label: 'Learning Room video: "T" by C (YouTube).', durationSec: 600, atSec: 300, lines, board })
  assert.match(material, /TRANSCRIPT, 3:00 to 5:00/)
  assert.match(material, /\[2:55\] runs into the window/)
  assert.match(material, /\[4:10\] the key step/)
  assert.doesNotMatch(material, /too early|after the pause|-- before/)
  assert.match(material, /\$a\^2\+b\^2\$ -- the identity/)
  assert.match(position, /paused at 5:00 of 10:00/)
  assert.deepEqual(readRoomPosition({ videoSec: 300.5, videoDurationSec: 600 }), { videoSec: 300.5, videoDurationSec: 600 })
  assert.deepEqual(readRoomPosition({ videoSec: 603, videoDurationSec: 600 }), { videoSec: 600, videoDurationSec: 600 })
  for (const bad of [{}, { videoSec: 10 }, { videoSec: -1, videoDurationSec: 600 }, { videoSec: 700, videoDurationSec: 600 }, { videoSec: 10, videoDurationSec: 16 * 60 }, { videoSec: '10', videoDurationSec: 600 }]) {
    assert.throws(() => readRoomPosition(bad), TypeError, JSON.stringify(bad))
  }
  // Cly's moments snap to the line they fall in; a moment it did not read stays plain text.
  assert.equal(normaliseCitations('See [[t:4:14]] and [[t:9:00]] and [[t:9:99]].', lines), 'See [[t:4:10]] and 9:00 and .')
})

test('a video up to 15 minutes is read in one call, once, and cut to the stretch asked', async () => {
  assert.deepEqual(clipsBetween(600, 180, 300).map(window => [window.startSec, window.endSec]), [[0, 600]])
  assert.deepEqual(clipsBetween(905, 800, 900).map(window => [window.startSec, window.endSec]), [[0, 905]])
  const reads = []
  const read = mockClipReader(mockSource)
  const cache = new Map()
  const transcriber = createTranscriber({ readClip: async (videoId, window) => { reads.push(`${videoId}:${window.startSec}`); return read(videoId, window) }, cache: { get: key => cache.get(key), put: (key, value) => { cache.set(key, value) } } })
  const [first, second] = await Promise.all([transcriber.between(ID, 537, 180, 300), transcriber.between(ID, 537, 180, 300)])
  assert.deepEqual(reads, [`${ID}:0`])
  assert.deepEqual(first, second)
  assert.ok(first.lines.length > 5 && first.lines.every(line => line.endSec > 180 && line.startSec < 300))
  assert.ok(first.lines.every((line, index) => index === 0 || line.startSec >= first.lines[index - 1].startSec))
  // Every line of the saved lecture in the stretch comes back once, at its time.
  const expected = mockSource.transcript.filter(line => line.startSec >= 185 && line.startSec < 295).map(line => line.spoken)
  for (const spoken of expected) assert.equal(first.lines.filter(line => line.spoken === spoken).length, 1, spoken)
  await transcriber.between(ID, 537, 200, 260)
  assert.equal(reads.length, 1)
  assert.deepEqual(parseClipReply({ startSec: 80, endSec: 170 }, { speech: [{ t: '00:05', spoken: ' a  b ' }, { t: 'bad', spoken: 'x' }], board: [] }).speech, [{ relSec: 5, spoken: 'a b' }])
})

test('a quiz keeps only the questions a second model answers the same way, and grades without leaking keys', async () => {
  const segment = { title: 'T', fromSec: 0, toSec: 540, lines: mockSource.transcript.slice(0, 20), board: [] }
  const question = (n, answer) => ({ question: `Q${n}?`, options: ['1', '2', '3', '4'], sourceStart: '1:00', sourceEnd: '99:00', explanation: `Because ${n}.`, answer })
  const replies = [
    { questions: [question(1, 'A'), question(2, 'B'), question(3, 'C'), { question: 'bad', options: ['x'], answer: 'A', explanation: 'e' }] },
    { answers: [{ id: 'q1', working: '', answer: 'A' }, { id: 'q2', working: '', answer: 'D' }, { id: 'q3', working: '', answer: 'C' }] },
  ]
  const usageMetadata = { promptTokenCount: 100, candidatesTokenCount: 20 }
  const fetchImpl = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(replies.shift()) }] }, finishReason: 'STOP' }], usageMetadata }))
  const quiz = await geminiQuiz(segment, { apiKey: 'test-key-1234567890', fetchImpl, backoffMs: [] })
  assert.deepEqual(quiz.questions.map(item => [item.id, item.question, item.answer]), [['q1', 'Q1?', 'A'], ['q2', 'Q3?', 'C']])
  assert.equal(quiz.tokens, 240)
  assert.equal(quiz.questions[0].sourceEndSec, 540)
  const client = toClientQuiz('id-1', { fromSec: 0, toSec: 540, questions: quiz.questions })
  assert.doesNotMatch(JSON.stringify(client), /answer|explanation|Because/)
  assert.deepEqual(gradeQuizAnswer({ questions: quiz.questions }, 'q2', 'c'), { correct: true, response: 'C', answer: 'C', explanation: 'Because 3.', sourceStartSec: 60, sourceEndSec: 540 })
  assert.equal(gradeQuizAnswer({ questions: quiz.questions }, 'q2', 'E'), null)
  assert.equal(readQuizReply({ questions: [question(1, 'A'), question(2, 'A'), question(3, 'A'), question(4, 'A')] }, segment).length, 3)
  // When the two models agree on fewer than two questions, the tokens already spent still count.
  replies.push({ questions: [question(1, 'A'), question(2, 'B')] }, { answers: [{ id: 'q1', working: '', answer: 'B' }, { id: 'q2', working: '', answer: 'B' }] })
  await assert.rejects(geminiQuiz(segment, { apiKey: 'test-key-1234567890', fetchImpl, backoffMs: [] }), { code: 'QUIZ_UNAVAILABLE', tokens: 240 })
})

test('the practice prompt is unchanged: no Learning Room text without a lecture', () => {
  const text = buildTutorInstruction(practice, { mode: 'explain' })
  assert.doesNotMatch(text, /LEARNING ROOM|WHERE THE LEARNER IS/)
})

test('the Learning Room API: open a video, a doubt with the last two minutes, quizzes, and the daily allowance', async t => {
  const seen = []
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  const app = createApp({ config, store, textProvider: async (_config, args) => { seen.push(args.question); return 'Look again at [[t:4:14]] and [[t:12:00]].' } })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  assert.equal((await call('/learning-room/allowance')).status, 401)
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.deepEqual((await call('/learning-room/allowance', { cookie })).data, { limitTokens: 24000, usedTokens: 0, tokensPerMinute: 8000 })

  const bad = await call('/learning-room/videos', { cookie, body: { url: 'https://vimeo.com/1' } })
  assert.equal(bad.status, 400); assert.equal(bad.data.error.code, 'INVALID_LINK')
  const opened = await call('/learning-room/videos', { cookie, body: { url: `https://youtu.be/${ID}?t=95` } })
  assert.equal(opened.status, 200)
  assert.deepEqual(opened.data.video, { videoId: ID, startSec: 95, title: 'YouTube video (mock mode)', channel: 'Mock mode' })
  assert.equal(opened.data.questionId, `lr-${ID}`)
  // Video questions never join the practice list's banks.
  const listed = (await call('/questions', { cookie })).data.questions.find(item => item.id === `lr-${ID}`)
  assert.equal(listed.bankId, 'learning-room')

  const conversation = (await call('/conversations', { cookie, body: { questionId: `lr-${ID}` } })).data.conversation.id
  const missing = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Why?', clientTurnId: 'turn-0', mode: 'explain' } })
  assert.equal(missing.status, 400)
  const turn = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Why does the power multiply?', clientTurnId: 'turn-1', mode: 'explain', videoSec: 300, videoDurationSec: 537, activeSeconds: 12 } })
  assert.equal(turn.status, 200, JSON.stringify(turn.data))
  const { lecture } = seen.at(-1)
  assert.match(lecture.material, /TRANSCRIPT, 3:00 to 5:00/)
  assert.match(lecture.position, /paused at 5:00 of 8:57/)
  assert.equal(seen.at(-1).cachedVisual, undefined)
  const reply = turn.data.messages.at(-1).contentMarkdown
  assert.match(reply, /\[\[t:4:1\d\]\]/)
  assert.match(reply, /and 12:00\./)

  // A quiz on the whole video; the keys stay on the server.
  const short = await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 30, videoDurationSec: 537 } })
  assert.equal(short.data.error.code, 'QUIZ_TOO_SHORT')
  const made = await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 537, videoDurationSec: 537 } })
  assert.equal(made.status, 200, JSON.stringify(made.data))
  assert.doesNotMatch(JSON.stringify(made.data), /"answer"|explanation/)
  assert.ok(made.data.quiz.questions.length >= 2)
  const first = made.data.quiz.questions[0]
  const results = await Promise.all(['A', 'B', 'C', 'D'].map(choice => call(`/learning-room/quizzes/${made.data.quiz.id}/answers`, { cookie, body: { questionId: first.id, choice } })))
  assert.equal(results.filter(result => result.data.correct).length, 1)
  assert.ok(results.every(result => result.data.explanation && result.data.answer))
  assert.equal((await call(`/learning-room/quizzes/${made.data.quiz.id}/answers`, { cookie, body: { questionId: 'q9', choice: 'A' } })).status, 400)
  // Another profile cannot use this learner's quiz or ask about a video it never opened.
  const other = (await call('/demo/login', { body: { profileId: 'learner-b' } })).cookie
  assert.equal((await call(`/learning-room/quizzes/${made.data.quiz.id}/answers`, { cookie: other, body: { questionId: first.id, choice: 'A' } })).status, 404)
  assert.equal((await call(`/learning-room/videos/${ID}/quizzes`, { cookie: other, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })).status, 404)

  // Over the daily allowance, quizzes stop.
  const userId = store.getSession(decodeURIComponent(cookie.split('=')[1]))?.userId
  assert.ok(userId)
  store.addDailyTokens(userId, new Date().toISOString().slice(0, 10), 30000)
  assert.ok((await call('/learning-room/allowance', { cookie })).data.usedTokens >= 24000)
  assert.equal((await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })).data.error.code, 'DAILY_LIMIT')
})

test('a learner makes one quiz at a time, so parallel quizzes cannot pass the daily budget together', async t => {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  const slowRoom = {
    check: async videoId => ({ videoId, url: '', title: 'T', channel: 'C' }),
    transcript: async () => ({ lines: [], board: [] }),
    quiz: async () => { await new Promise(resolve => setTimeout(resolve, 300)); return { questions: [{ id: 'q1', question: 'Q?', options: ['A', 'B', 'C', 'D'].map(key => ({ key, text: key })), answer: 'A', explanation: 'E', sourceStartSec: 0, sourceEndSec: 60 }], tokens: 100 } },
  }
  const app = createApp({ config, store, learningRoom: slowRoom })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  const pair = await Promise.all([0, 1].map(() => call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })))
  assert.deepEqual(pair.map(result => result.status).sort(), [200, 409])
  assert.equal((await call('/learning-room/allowance', { cookie })).data.usedTokens, 100)
  // The slot is free again once the quiz is made.
  assert.equal((await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })).status, 200)
})

test('a busy Gemini is tried again on the fallback model, waiting as a 429 asks but never too long', async () => {
  const seen = []
  const replies = [
    new Response(JSON.stringify({ error: { message: 'The model is overloaded.' } }), { status: 503 }),
    new Response(JSON.stringify({ error: { message: 'Quota', details: [{ retryDelay: '40s' }] } }), { status: 429 }),
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] })),
  ]
  const fetchImpl = async url => { seen.push(new URL(url).pathname.split('/').at(-1)); return replies.shift() }
  const startedAt = Date.now()
  const result = await callGeminiJson({ apiKey: 'test-key-1234567890', model: 'main-model', fallbackModel: 'spare-model', parts: [{ text: 'x' }], timeoutMs: 1000, fetchImpl, backoffMs: [0, 0, 0], maxWaitMs: 50 })
  assert.equal(result.text, '{"ok":true}')
  assert.deepEqual(seen, ['main-model:generateContent', 'spare-model:generateContent', 'spare-model:generateContent'])
  assert.ok(Date.now() - startedAt < 1000, 'the 40 s the 429 asked for is capped')
})

test('clip reads are limited for everyone at once, so a quiz and a doubt cannot flood Gemini', async () => {
  let running = 0; let most = 0
  const read = mockClipReader(mockSource)
  const cache = new Map()
  const transcriber = createTranscriber({
    readClip: async (videoId, window) => { running += 1; most = Math.max(most, running); await new Promise(resolve => setTimeout(resolve, 20)); running -= 1; return read(videoId, window) },
    cache: { get: key => cache.get(key), put: (key, value) => { cache.set(key, value) } },
  })
  await Promise.all([ID, 'abcdefghijk', 'bcdefghijkl', 'cdefghijklm'].map(id => transcriber.between(id, 537, 0, 300)))
  assert.equal(most, CLIP_CONCURRENCY)
  assert.equal(cache.size, 4)
})

test('a doubt is answered without the video when it cannot be read, and a quiz being made never blocks it', async t => {
  const seen = []
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  let finishQuiz
  const room = {
    check: async videoId => ({ videoId, url: '', title: 'T', channel: 'C' }),
    transcript: async () => { throw new Error('Gemini 503: The model is overloaded.') },
    quiz: () => new Promise(resolve => { finishQuiz = () => resolve({ questions: [{ id: 'q1', question: 'Q?', options: ['A', 'B', 'C', 'D'].map(key => ({ key, text: key })), answer: 'A', explanation: 'E', sourceStartSec: 0, sourceEndSec: 60 }], tokens: 100 }) }),
  }
  const app = createApp({ config, store, learningRoom: room, textProvider: async (_config, args) => { seen.push(args.question); return 'I could not hear that part, but here is the idea [[t:4:14]].' } })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  // The 9-minute quiz starts and stays busy with Gemini...
  const quiz = call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })
  while (!finishQuiz) await new Promise(resolve => setTimeout(resolve, 5))
  // ...and the learner asks a doubt meanwhile: it is answered, without the transcript.
  const conversation = (await call('/conversations', { cookie, body: { questionId: `lr-${ID}` } })).data.conversation.id
  const turn = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Why?', clientTurnId: 'turn-1', mode: 'explain', videoSec: 300, videoDurationSec: 537, activeSeconds: 5 } })
  assert.equal(turn.status, 200, JSON.stringify(turn.data))
  assert.match(seen.at(-1).lecture.material, /could not read this part of the video/)
  assert.match(seen.at(-1).lecture.position, /paused at 5:00/)
  assert.doesNotMatch(turn.data.messages.at(-1).contentMarkdown, /\[\[t:/)
  // A second quiz waits for the first; the first still completes.
  assert.equal((await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })).status, 409)
  finishQuiz()
  assert.equal((await quiz).status, 200)
})

test('a long video read streams, and the streamed chunks join into one reply', async () => {
  const sse = [
    { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }] } }] },
    { candidates: [{ content: { parts: [{ text: '{"speech":[' }] } }] },
    { candidates: [{ content: { parts: [{ text: ']}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 50000, candidatesTokenCount: 900, promptTokensDetails: [{ modality: 'VIDEO', tokenCount: 40000 }] } },
  ].map(chunk => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join('')
  assert.equal(joinStream(sse).candidates[0].content.parts[0].text, '{"speech":[]}')
  let asked
  const fetchImpl = async (url, init) => { asked = { url, body: JSON.parse(init.body) }; return new Response(sse) }
  const result = await callGeminiJson({ apiKey: 'test-key-1234567890', model: 'm', parts: [{ text: 'x' }], timeoutMs: 1000, mediaResolution: 'MEDIA_RESOLUTION_LOW', stream: true, fetchImpl, backoffMs: [] })
  assert.match(asked.url, /m:streamGenerateContent\?alt=sse$/)
  assert.equal(asked.body.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW')
  assert.equal(result.text, '{"speech":[]}')
  assert.equal(result.usage.videoTokens, 40000)
})

test('opening a video asks the server to read it in the background, for a checked length only', async t => {
  const prepared = []
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  const room = {
    check: async videoId => ({ videoId, url: '', title: 'T', channel: 'C' }),
    transcript: async () => ({ lines: [], board: [] }),
    quiz: async () => ({ questions: [], tokens: 0 }),
    prepare: async (videoId, durationSec, title) => { prepared.push([videoId, durationSec, title]) },
  }
  const app = createApp({ config, store, learningRoom: room })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.equal((await call(`/learning-room/videos/${ID}/prepare`, { cookie, body: { videoDurationSec: 537 } })).status, 404)
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  assert.equal((await call(`/learning-room/videos/${ID}/prepare`, { cookie, body: { videoDurationSec: 7200 } })).status, 400)
  assert.equal((await call(`/learning-room/videos/${ID}/prepare`, { cookie, body: { videoDurationSec: 537.02 } })).status, 202)
  assert.deepEqual(prepared.map(item => item.slice(0, 2)), [[ID, 537.02]])
  assert.equal(typeof prepared[0][2], 'string')
})

test('a pasted video gets its quizzes written once, three minutes at a time, and served with no wait', async () => {
  assert.deepEqual(bankSections(537), [{ fromSec: 0, toSec: 180 }, { fromSec: 180, toSec: 360 }, { fromSec: 360, toSec: 537 }])
  assert.deepEqual(bankSections(400), [{ fromSec: 0, toSec: 180 }, { fromSec: 180, toSec: 400 }])
  const room = createLearningRoom({ config: { provider: 'mock' }, mockSource })
  assert.equal(await room.ready(ID), false)
  const lesson = await room.prepareLesson(ID, 537, 'Functions')
  assert.equal(await room.ready(ID), true)
  assert.ok(lesson.questions.length >= 4)
  assert.equal(await room.prepareLesson(ID, 537, 'Functions'), lesson, 'kept, not written again')
  // The nine-minute stop and "Test me now" both take bank questions on what was watched, free.
  const end = await room.quiz({ videoId: ID, title: 'Functions', durationSec: 537, fromSec: 0, toSec: 537 })
  assert.equal(end.tokens, 0); assert.equal(end.prepared, true)
  assert.deepEqual(end.questions.map(item => item.id), ['q1', 'q2', 'q3'])
  const early = await room.quiz({ videoId: ID, title: 'Functions', durationSec: 537, fromSec: 0, toSec: 200 })
  assert.ok(early.prepared && early.questions.every(item => item.sourceEndSec <= 230))
})

test('the page learns when a pasted video\'s quizzes are ready, and its quizzes then cost no Cly minutes', async t => {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  const app = createApp({ config, store })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.equal((await call(`/learning-room/videos/${ID}`, { cookie })).status, 404)
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  assert.equal((await call(`/learning-room/videos/${ID}/prepare`, { cookie, body: { videoDurationSec: 537 } })).status, 202)
  let ready = false
  for (let tries = 0; tries < 50 && !ready; tries += 1) { ready = (await call(`/learning-room/videos/${ID}`, { cookie })).data.ready; if (!ready) await new Promise(resolve => setTimeout(resolve, 20)) }
  assert.equal(ready, true)
  const made = await call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 537, videoDurationSec: 537 } })
  assert.equal(made.status, 200, JSON.stringify(made.data))
  assert.equal((await call('/learning-room/allowance', { cookie })).data.usedTokens, 0)
})

test('a Gemini call stops at once when its video is left, with no retry', async () => {
  const controller = new AbortController()
  let calls = 0
  const fetchImpl = (_url, init) => { calls += 1; return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))) }
  const call = callGeminiJson({ apiKey: 'test-key-1234567890', model: 'm', parts: [{ text: 'x' }], timeoutMs: 60_000, signal: controller.signal, fetchImpl, backoffMs: [0, 0, 0] })
  controller.abort()
  await assert.rejects(call, { code: 'ABORTED' })
  assert.equal(calls, 1)
})

test('leaving a video stops its preparation and keeps none of it, unless another learner is still on it', async () => {
  const kept = new Map()
  const cache = { get: key => kept.get(key), put: (key, value) => { kept.set(key, value) }, remove: prefix => { for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key) } }
  // Through the service: two learners on one video, then both leave.
  const service = createLearningRoom({ config: { provider: 'mock' }, mockSource, cache })
  const first = service.prepareLesson(ID, 537, 'Functions', 'learner-a')
  const second = service.prepareLesson(ID, 537, 'Functions', 'learner-b')
  assert.equal(await service.release('learner-a', ID), false, 'learner-b still wants it')
  await Promise.all([first, second])
  assert.equal(await service.ready(ID), true)
  // A video nobody is left on: its work stops and nothing unfinished stays.
  const other = 'abcdefghijk'
  const stopping = service.prepareLesson(other, 537, 'Other', 'learner-a')
  assert.equal(await service.release('learner-a', other), true)
  await assert.rejects(stopping, { code: 'ABORTED' })
  assert.deepEqual([...kept.keys()].filter(key => key.includes(other)), [])
  assert.equal(await service.ready(other), false)
})

test('opening another video stops the quiz still being made for the last one, and frees the learner for the new one', async t => {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '24000' })
  const released = []
  const stops = new Map()
  const question = { id: 'q1', question: 'Q?', options: ['A', 'B', 'C', 'D'].map(key => ({ key, text: key })), answer: 'A', explanation: 'E', sourceStartSec: 0, sourceEndSec: 60 }
  const room = {
    check: async videoId => ({ videoId, url: '', title: `T ${videoId}`, channel: 'C' }),
    transcript: async () => ({ lines: [], board: [] }),
    // Video A's quiz hangs on a busy Gemini until its work is stopped; any other video's is quick.
    quiz: ({ videoId }) => videoId === ID ? new Promise((_, reject) => stops.set(videoId, () => reject(Object.assign(new Error('stopped'), { code: 'ABORTED' })))) : Promise.resolve({ questions: [question], tokens: 50 }),
    release: async (learnerId, videoId) => { released.push([learnerId, videoId]); stops.get(videoId)?.(); return true },
  }
  const app = createApp({ config, store, learningRoom: room })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  const other = 'abcdefghijk'
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  const stuck = call(`/learning-room/videos/${ID}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })
  while (!stops.has(ID)) await new Promise(resolve => setTimeout(resolve, 5))
  // The learner reloads with another video.
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: other } })).status, 200)
  assert.equal(released.length, 1); assert.equal(released[0][1], ID)
  const old = await stuck
  assert.equal(old.status, 409); assert.equal(old.data.error.code, 'CANCELLED')
  // The new video's quiz is not held up by the old one.
  assert.equal((await call(`/learning-room/videos/${other}/quizzes`, { cookie, body: { fromSec: 0, toSec: 120, videoDurationSec: 537 } })).status, 200)
  // Reopening the same video releases nothing.
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: other } })).status, 200)
  assert.equal(released.length, 1)
})

test('with video reading off, quizzes come from the title, one set per stop, and the video is never read', async () => {
  assert.deepEqual(stopSections(530), [{ fromSec: 0, toSec: 240 }, { fromSec: 240, toSec: 530 }])
  const prompt = quizPrompt({ title: 'Pythagoras theorem', fromSec: 0, toSec: 240, durationSec: 530, lines: [], board: [], topicOnly: true }, 3)
  assert.match(prompt, /"Pythagoras theorem", 8:50 long/)
  assert.match(prompt, /0:00 to 4:00/)
  assert.doesNotMatch(prompt, /TRANSCRIPT/)
  const kept = new Map()
  const room = createLearningRoom({ config: { provider: 'mock', roomReadsVideo: false }, mockSource, cache: { get: key => kept.get(key), put: (key, value) => { kept.set(key, value) } } })
  const lesson = await room.prepareLesson(ID, 530, 'Pythagoras theorem', 'learner-a')
  assert.deepEqual([...new Set(lesson.questions.map(item => `${item.sourceStartSec}-${item.sourceEndSec}`))], ['0-240', '240-530'])
  assert.deepEqual([...kept.keys()].filter(key => key.startsWith(`${ID}:`)), [], 'no transcript read or kept')
  // The 4:00 stop and the end stop each get their own questions, free.
  const first = await room.quiz({ videoId: ID, title: 'Pythagoras theorem', durationSec: 530, fromSec: 0, toSec: 240 })
  const last = await room.quiz({ videoId: ID, title: 'Pythagoras theorem', durationSec: 530, fromSec: 240, toSec: 530 })
  assert.ok(first.prepared && last.prepared)
  assert.ok(first.questions.every(item => item.sourceEndSec === 240) && last.questions.every(item => item.sourceStartSec === 240))
  // Test me now inside a stretch: written from the title, still without reading the video.
  const now = await room.quiz({ videoId: ID, title: 'Pythagoras theorem', durationSec: 530, fromSec: 0, toSec: 100 })
  assert.equal(now.questions.length, 2)
  assert.deepEqual([...kept.keys()].filter(key => key.startsWith(`${ID}:`)), [])
})

test('with video reading off, a doubt goes to Cly with the title and pause point, and no transcript is fetched', async t => {
  const seen = []
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_DAILY_TOKENS: '0', CLY_ROOM_READ_VIDEO: '0' })
  const room = {
    check: async videoId => ({ videoId, url: '', title: 'Pythagoras theorem', channel: 'C' }),
    transcript: async () => { throw new Error('the video must not be read') },
    quiz: async () => ({ questions: [], tokens: 0 }),
  }
  const app = createApp({ config, store, learningRoom: room, textProvider: async (_config, args) => { seen.push(args.question); return 'Square the two shorter sides and add them.' } })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const call = async (path, { cookie, body } = {}) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const cookie = (await call('/demo/login', { body: { profileId: 'learner-a' } })).cookie
  assert.equal((await call('/learning-room/videos', { cookie, body: { url: ID } })).status, 200)
  const conversation = (await call('/conversations', { cookie, body: { questionId: `lr-${ID}` } })).data.conversation.id
  const turn = await call(`/conversations/${conversation}/turns`, { cookie, body: { message: 'Hypotenuse kaise nikalte hain?', clientTurnId: 'turn-1', mode: 'explain', videoSec: 200, videoDurationSec: 530, activeSeconds: 4 } })
  assert.equal(turn.status, 200, JSON.stringify(turn.data))
  const { lecture } = seen.at(-1)
  assert.match(lecture.material, /You know the video's title and where they paused/)
  assert.match(lecture.material, /Never say you cannot read, watch or access the video/)
  assert.doesNotMatch(lecture.material, /TRANSCRIPT/)
  assert.match(lecture.position, /paused at 3:20 of 8:50/)
})

test('the Learning Room can be switched off: its API answers 404 and health tells the page', async t => {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', CLY_LEARNING_ROOM: '0' })
  const app = createApp({ config, store })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  const health = await (await fetch(`${base}/health`)).json()
  assert.equal(health.learningRoom, false)
  const login = await fetch(`${base}/demo/login`, { method: 'POST', headers: { origin: config.publicOrigin, 'content-type': 'application/json' }, body: JSON.stringify({ profileId: 'learner-a' }) })
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  const opened = await fetch(`${base}/learning-room/videos`, { method: 'POST', headers: { origin: config.publicOrigin, cookie, 'content-type': 'application/json' }, body: JSON.stringify({ url: ID }) })
  assert.equal(opened.status, 404)
})
