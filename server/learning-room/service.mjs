/**
 * The Learning Room's Gemini side, in one place for the Node server and the
 * Worker: checking a pasted video, its transcript (clip by clip, cached for
 * every learner) and quizzes. On the Worker one shared Durable Object runs it,
 * so a clip is read once for all learners; the Gemini key never leaves it.
 * Mock mode reads a saved lecture instead of Gemini and skips the YouTube check.
 */
import { checkYouTubeVideo } from './link.mjs'
import { cancelled } from './gemini.mjs'
import { quizStops } from './context.mjs'
import { geminiQuiz, mockQuiz } from './quiz.mjs'
import { createTranscriber, geminiClipReader, mockClipReader } from './transcript.mjs'

/** A prepared video's question bank is written three minutes at a time. */
export const BANK_SECTION_SEC = 180
/** A last stretch shorter than this joins the one before it. */
const BANK_SHORTEST_SEC = 60
/** A bank question may start or end this far outside the stretch watched. */
const BANK_SLACK_SEC = 30

/** The stretches a prepared video's questions are written for: [0,180], [180,360], ... to the end. */
export function bankSections(durationSec) {
  const sections = []
  for (let fromSec = 0; fromSec < durationSec; fromSec += BANK_SECTION_SEC) sections.push({ fromSec, toSec: Math.min(fromSec + BANK_SECTION_SEC, durationSec) })
  const last = sections.at(-1)
  if (sections.length > 1 && last.toSec - last.fromSec < BANK_SHORTEST_SEC) { sections.pop(); sections.at(-1).toSec = last.toSec }
  return sections
}

/** `cache`: { get(key), put(key, value) }, possibly async; a Map-backed one when left out. */
/** The stretches between quiz stops: a title-only video gets one set of questions per stop. */
export function stopSections(durationSec) {
  let fromSec = 0
  return quizStops(durationSec).map(toSec => { const section = { fromSec, toSec }; fromSec = toSec; return section })
}

export function createLearningRoom({ config, fetchImpl = globalThis.fetch, cache, mockSource = null }) {
  const mock = config.provider === 'mock'
  /** Off: no video is read (no transcript cost); quizzes come from the title, doubts from the learner's words. */
  const readsVideo = config.roomReadsVideo !== false
  if (mock && !mockSource) throw new Error('Mock mode needs data/learning-room/mock-source.json.')
  const memory = new Map()
  const gemini = { apiKey: config.apiKey, fetchImpl }
  const store = cache ?? { get: key => memory.get(key), put: (key, value) => { memory.set(key, value) }, remove: prefix => { for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key) } }
  const transcriber = createTranscriber({ readClip: mock ? mockClipReader(mockSource) : geminiClipReader(gemini), cache: store })
  const writeQuiz = async (segment, signal) => {
    if (!segment.topicOnly) return mock ? mockQuiz(segment) : geminiQuiz(segment, { ...gemini, signal })
    const made = mock ? titleMockQuiz(segment) : await geminiQuiz(segment, { ...gemini, signal })
    // A title-only question is about the whole stretch, so it fits any quiz that covers it.
    return { ...made, questions: made.questions.map(item => ({ ...item, sourceStartSec: segment.fromSec, sourceEndSec: segment.toSec })) }
  }

  /**
   * The Gemini work on each video, with the learners who still want it. When the last of them opens
   * another video the work stops (release), so it never holds up the video they are on now.
   */
  const work = new Map()
  function signalFor(videoId, learnerId) {
    let entry = work.get(videoId)
    if (!entry || entry.controller.signal.aborted) { entry = { controller: new AbortController(), learners: new Set() }; work.set(videoId, entry) }
    if (learnerId) entry.learners.add(learnerId)
    return entry.controller.signal
  }
  /**
   * A learner left `videoId`. With nobody else on it, its work stops and nothing of an unfinished
   * lesson is kept (owner, 17 Dec 2026). Returns true when the work was stopped.
   */
  async function release(learnerId, videoId) {
    const entry = work.get(videoId)
    if (!entry) return false
    entry.learners.delete(learnerId)
    if (entry.learners.size) return false
    entry.controller.abort(); work.delete(videoId)
    if (!(await store.get(`lesson:${videoId}`))) { await store.remove?.(`bank:${videoId}:`); await store.remove?.(`${videoId}:`) }
    return true
  }

  /**
   * Reads a video once and writes its question bank, three minutes at a time, so learners get
   * quizzes with no wait and no Gemini call. A stretch already written is kept, so a retry after
   * a busy Gemini picks up where it stopped. Returns the lesson; throws when Gemini fails.
   */
  async function prepareLesson(videoId, durationSec, title, learnerId) {
    const signal = signalFor(videoId, learnerId) // before any await, so a release right after stops it
    const kept = await store.get(`lesson:${videoId}`)
    if (kept) return kept
    const { lines, board } = readsVideo ? await transcriber.between(videoId, durationSec, 0, durationSec, signal) : { lines: [], board: [] }
    const questions = []
    for (const section of readsVideo ? bankSections(durationSec) : stopSections(durationSec)) {
      const key = `bank:${videoId}:${section.fromSec}-${section.toSec}`
      let part = await store.get(key)
      if (!part) {
        const segment = { title, ...section, durationSec, topicOnly: !readsVideo, lines: lines.filter(line => line.endSec > section.fromSec && line.startSec < section.toSec), board: board.filter(item => item.atSec >= section.fromSec && item.atSec < section.toSec) }
        // A stretch with nothing sure to ask about gets no questions rather than failing the lesson.
        try { part = (await writeQuiz(segment, signal)).questions } catch (error) { if (error?.code !== 'QUIZ_UNAVAILABLE') throw error; part = [] }
        if (signal.aborted) throw cancelled()
        await store.put(key, part)
      }
      questions.push(...part)
    }
    const lesson = { videoId, title, durationSec, questions, preparedAt: new Date().toISOString() }
    if (signal.aborted) throw cancelled()
    await store.put(`lesson:${videoId}`, lesson)
    console.info(JSON.stringify({ event: 'learning_room_lesson_ready', videoId, questions: questions.length }))
    return lesson
  }

  return {
    async check(videoId) {
      return mock ? { videoId, url: `https://www.youtube.com/watch?v=${videoId}`, title: 'YouTube video (mock mode)', channel: 'Mock mode' } : checkYouTubeVideo(videoId, { fetchImpl })
    },
    transcript: (videoId, durationSec, fromSec, toSec, learnerId) => transcriber.between(videoId, durationSec, fromSec, toSec, signalFor(videoId, learnerId)),
    /**
     * Starts preparing a video once its length is known (transcript, then question bank). Returns at
     * once; the work goes on. (The Worker prepares from an alarm instead: LearningRoom.prepare.)
     */
    prepare(videoId, durationSec, title, learnerId) {
      prepareLesson(videoId, durationSec, title, learnerId).catch(error => console.warn(JSON.stringify({ event: 'learning_room_prepare_failed', videoId, error: String(error?.message ?? error).slice(0, 200) })))
    },
    /** A prepared video's questions on what was watched (up to three, the latest), else a quiz written now. */
    async quiz({ videoId, title, durationSec, fromSec, toSec, learnerId }) {
      const lesson = await store.get(`lesson:${videoId}`)
      const fits = (lesson?.questions ?? []).filter(item => item.sourceStartSec >= fromSec - BANK_SLACK_SEC && item.sourceEndSec <= toSec + BANK_SLACK_SEC)
      if (fits.length) {
        const picked = [...fits].sort((a, b) => b.sourceEndSec - a.sourceEndSec).slice(0, 3).sort((a, b) => a.sourceStartSec - b.sourceStartSec)
        return { questions: picked.map((item, index) => ({ ...item, id: `q${index + 1}` })), tokens: 0, prepared: true }
      }
      const signal = signalFor(videoId, learnerId)
      if (!readsVideo) return writeQuiz({ title, fromSec, toSec, durationSec, lines: [], board: [], topicOnly: true }, signal)
      const { lines, board } = await transcriber.between(videoId, durationSec, fromSec, toSec, signal)
      return writeQuiz({ title, fromSec, toSec, lines, board }, signal)
    },
    prepareLesson,
    release,
    /** Whether a video's quizzes are ready (its question bank written). */
    async ready(videoId) { return Boolean(await store.get(`lesson:${videoId}`)) },
  }
}

/** Mock mode, title only: two fixed questions on the title, no Gemini. */
function titleMockQuiz({ title, fromSec, toSec }) {
  const options = ['The main idea of this topic', 'An unrelated topic', 'A rule from another subject', 'None of these'].map((text, index) => ({ key: ['A', 'B', 'C', 'D'][index], text }))
  return { questions: [1, 2].map(n => ({ id: `q${n}`, question: `(Mock quiz ${n}) What does "${title}" teach?`, options, answer: 'A', explanation: 'Mock mode asks this from the title; with Gemini the questions test the topic.', sourceStartSec: fromSec, sourceEndSec: toSec })), tokens: 0 }
}

/** The saved lecture mock mode reads; null when the file is missing. */
export function loadMockSource(root) {
  const { existsSync, readFileSync } = process.getBuiltinModule('node:fs')
  const { resolve } = process.getBuiltinModule('node:path')
  const file = resolve(root, 'data/learning-room/mock-source.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}
