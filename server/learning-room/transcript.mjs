/**
 * What a pasted video says, made on demand: Gemini reads the public YouTube
 * video in 90 s clips that overlap by 10 s (the video-lessons package's
 * pass 1, scripts/video-lessons/ingest.ts), and the clips a moment needs are
 * stitched into timed lines (stitch.mjs). Each clip is read once per video and
 * kept in `cache` for every learner, so Cly's doubts and quizzes read text,
 * not video: about 600 tokens for two minutes, instead of about 12,000.
 */
import { callGeminiJson, cancelled } from './gemini.mjs'
import { planVideoWindows, stitchWindowTranscriptions } from './stitch.mjs'
import { parseClockToSeconds } from './time.mjs'

/**
 * One clip is the whole video (the Learning Room takes up to 15 minutes, MAX_VIDEO_SEC plus
 * slack). Gemini's clip offsets are documented for uploaded video, not YouTube links, and every
 * 90 s "clip" call took 40-80 s and sometimes hung (17 Dec 2026): one read per video is faster.
 */
export const CLIP_SEC = 905
export const CLIP_OVERLAP_SEC = 10
export const TRANSCRIBE_MODEL = 'gemini-3.8-flash'
/** Read a clip with this model when TRANSCRIBE_MODEL is busy. */
export const TRANSCRIBE_FALLBACK_MODEL = 'gemini-3.5-flash'
/**
 * Clip reads in flight at once for everyone the transcriber serves (on the Worker, one shared
 * object): more than this at once got 503s and then 429s from Gemini (15 Dec 2026).
 */
export const CLIP_CONCURRENCY = 2

function mmss(seconds) {
  const whole = Math.round(seconds)
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** The package's transcription prompt, for any lecture rather than only a CAT one. */
export function transcriptionPrompt(clipSeconds) {
  const end = mmss(clipSeconds)
  return [
    'You are transcribing one clip of a recorded lecture, most likely CAT (Indian MBA entrance exam) preparation.',
    `This clip is exactly ${Math.round(clipSeconds)} seconds long. 00:00 is the first frame of the clip and ${end} the last.`,
    '',
    'Return JSON with two lists.',
    '',
    '"speech": every sentence the teacher says in this clip, in order, complete and word for word.',
    `- "t": when the sentence starts, as MM:SS measured from the start of THIS CLIP (between 00:00 and ${end}).`,
    '- "spoken": exactly what was said: the teacher\'s own words, with repetitions and fillers such as "right?" and "okay". Write Hindi words in Roman letters (Hinglish), never in Devanagari. Do not translate, correct or summarise.',
    '- "english": only when the sentence is not entirely English, an English rendering of it. Leave it out for English sentences.',
    'Split long stretches of speech into sentences of at most about 20 words. Include a sentence cut off at the start or end of the clip as far as it is heard.',
    '',
    '"board": each new thing the teacher writes or draws on the board or screen in this clip, at the moment it appears.',
    '- "t": MM:SS from the start of this clip.',
    '- "latex": the maths written, in LaTeX without dollar signs; empty when it is a drawing with no maths.',
    '- "description": a short plain description of what was written or drawn.',
    'List a thing once, when it first appears; list it again only if the teacher writes it again.',
  ].join('\n')
}

export const TRANSCRIPTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    speech: { type: 'ARRAY', items: { type: 'OBJECT', properties: { t: { type: 'STRING' }, spoken: { type: 'STRING' }, english: { type: 'STRING', nullable: true } }, required: ['t', 'spoken'], propertyOrdering: ['t', 'spoken', 'english'] } },
    board: { type: 'ARRAY', items: { type: 'OBJECT', properties: { t: { type: 'STRING' }, latex: { type: 'STRING' }, description: { type: 'STRING' } }, required: ['t', 'latex', 'description'], propertyOrdering: ['t', 'latex', 'description'] } },
  },
  required: ['speech', 'board'],
  propertyOrdering: ['speech', 'board'],
}

const text = value => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const clock = value => (typeof value === 'string' ? parseClockToSeconds(value) : null)

/** One clip's reply as the stitcher takes it (the package's parseWindowReply). */
export function parseClipReply(window, reply) {
  const speech = (reply?.speech ?? []).flatMap(item => {
    const relSec = clock(item.t)
    const spoken = text(item.spoken)
    if (relSec === null || !spoken) return []
    const english = text(item.english)
    return [{ relSec, spoken, ...(english ? { english } : {}) }]
  })
  const board = (reply?.board ?? []).flatMap(item => {
    const relSec = clock(item.t)
    const description = text(item.description)
    if (relSec === null || !description) return []
    return [{ relSec, latex: typeof item.latex === 'string' ? item.latex.trim() : '', description }]
  })
  return { window, speech, board }
}

/** The clips of a video that overlap [fromSec, toSec]. */
export function clipsBetween(durationSec, fromSec, toSec) {
  return planVideoWindows(durationSec, CLIP_SEC, CLIP_OVERLAP_SEC).filter(window => window.endSec > fromSec && window.startSec < toSec)
}

/**
 * A transcript reader for one store of clips. `readClip(videoId, window)`
 * returns a clip's reply (Gemini, or a stand-in in mock mode); `cache` is
 * { get(key), put(key, value) }, possibly async. Reads of the same clip at the
 * same time share one call.
 */
export function createTranscriber({ readClip, cache }) {
  const pending = new Map()
  let running = 0
  const waiting = []
  async function limited(work) {
    while (running >= CLIP_CONCURRENCY) await new Promise(resolve => waiting.push(resolve))
    running += 1
    try { return await work() } finally { running -= 1; waiting.shift()?.() }
  }
  async function clip(videoId, window, signal) {
    const key = `${videoId}:${window.startSec}-${window.endSec}`
    const kept = await cache.get(key)
    if (kept) return parseClipReply(window, kept)
    if (!pending.has(key)) {
      pending.set(key, (async () => {
        try {
          const reply = await limited(() => readClip(videoId, window, signal))
          if (signal?.aborted) throw cancelled() // a video left mid-read keeps nothing
          await cache.put(key, reply)
          return reply
        } finally { pending.delete(key) }
      })())
    }
    return parseClipReply(window, await pending.get(key))
  }
  return {
    /** Timed lines and board work for [fromSec, toSec], read clip by clip as needed. */
    async between(videoId, durationSec, fromSec, toSec, signal) {
      const windows = clipsBetween(durationSec, fromSec, toSec)
      const read = await Promise.all(windows.map(window => clip(videoId, window, signal)))
      const stitched = stitchWindowTranscriptions(read, durationSec)
      return {
        lines: stitched.lines.filter(line => line.endSec > fromSec && line.startSec < toSec),
        board: stitched.board.filter(item => item.atSec >= fromSec && item.atSec < toSec),
      }
    },
  }
}

/** Reads one clip with Gemini from the public YouTube video. */
export function geminiClipReader(gemini) {
  return async (videoId, window, signal) => {
    const { text: reply } = await callGeminiJson({
      ...gemini,
      signal,
      model: TRANSCRIBE_MODEL,
      fallbackModel: TRANSCRIBE_FALLBACK_MODEL,
      parts: [
        { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}`, mimeType: 'video/mp4' } },
        { text: transcriptionPrompt(window.endSec - window.startSec) },
      ],
      responseSchema: TRANSCRIPTION_SCHEMA, thinkingLevel: 'low', maxOutputTokens: 32_768,
      // Low resolution (66 tokens a frame, not 258): a lecture is mostly speech, and the read is 3-4x faster.
      mediaResolution: 'MEDIA_RESOLUTION_LOW', stream: true, timeoutMs: 300_000, backoffMs: [10_000],
    })
    return JSON.parse(reply)
  }
}

/**
 * Mock mode: a clip "read" from a saved lecture's transcript (data/learning-room/mock-source.json),
 * looped for longer videos, so the page can be tried without Gemini.
 */
export function mockClipReader(source) {
  const length = source.source.durationSec
  return async (_videoId, window) => {
    const speech = []; const board = []
    for (let sec = window.startSec; sec < window.endSec; sec += 1) {
      const at = sec % length
      for (const line of source.transcript) if (Math.floor(line.startSec) === at) speech.push({ t: mmss(sec - window.startSec), spoken: line.spoken, ...(line.english ? { english: line.english } : {}) })
      for (const item of source.board) if (Math.floor(item.atSec) === at) board.push({ t: mmss(sec - window.startSec), latex: item.latex, description: item.description })
    }
    return { speech, board }
  }
}
