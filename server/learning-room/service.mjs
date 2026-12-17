/**
 * The Learning Room's Gemini side, in one place for the Node server and the
 * Worker: checking a pasted video, its transcript (clip by clip, cached for
 * every learner) and quizzes. On the Worker one shared Durable Object runs it,
 * so a clip is read once for all learners; the Gemini key never leaves it.
 * Mock mode reads a saved lecture instead of Gemini and skips the YouTube check.
 */
import { checkYouTubeVideo } from './link.mjs'
import { geminiQuiz, mockQuiz } from './quiz.mjs'
import { createTranscriber, geminiClipReader, mockClipReader } from './transcript.mjs'

/** `cache`: { get(key), put(key, value) }, possibly async; a Map-backed one when left out. */
export function createLearningRoom({ config, fetchImpl = globalThis.fetch, cache, mockSource = null }) {
  const mock = config.provider === 'mock'
  if (mock && !mockSource) throw new Error('Mock mode needs data/learning-room/mock-source.json.')
  const memory = new Map()
  const gemini = { apiKey: config.apiKey, fetchImpl }
  const transcriber = createTranscriber({
    readClip: mock ? mockClipReader(mockSource) : geminiClipReader(gemini),
    cache: cache ?? { get: key => memory.get(key), put: (key, value) => { memory.set(key, value) } },
  })
  return {
    async check(videoId) {
      return mock ? { videoId, url: `https://www.youtube.com/watch?v=${videoId}`, title: 'YouTube video (mock mode)', channel: 'Mock mode' } : checkYouTubeVideo(videoId, { fetchImpl })
    },
    transcript: (videoId, durationSec, fromSec, toSec) => transcriber.between(videoId, durationSec, fromSec, toSec),
    /**
     * Starts reading a video once its length is known, so doubts and quizzes find it cached. Returns
     * at once; the read goes on. (The Worker reads it from an alarm instead: LearningRoom.prepare.)
     */
    prepare(videoId, durationSec) {
      transcriber.between(videoId, durationSec, 0, durationSec).catch(error => console.warn(JSON.stringify({ event: 'learning_room_prepare_failed', videoId, error: String(error?.message ?? error).slice(0, 200) })))
    },
    async quiz({ videoId, title, durationSec, fromSec, toSec }) {
      const { lines, board } = await transcriber.between(videoId, durationSec, fromSec, toSec)
      const segment = { title, fromSec, toSec, lines, board }
      return mock ? mockQuiz(segment) : geminiQuiz(segment, gemini)
    },
  }
}

/** The saved lecture mock mode reads; null when the file is missing. */
export function loadMockSource(root) {
  const { existsSync, readFileSync } = process.getBuiltinModule('node:fs')
  const { resolve } = process.getBuiltinModule('node:path')
  const file = resolve(root, 'data/learning-room/mock-source.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}
