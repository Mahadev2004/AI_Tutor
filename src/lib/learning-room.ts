/**
 * The Learning Room on the test page: the types the server sends (server/learning-room/*,
 * which keeps quiz keys and the transcript to itself), when the room stops for a quiz, and
 * the daily Cly allowance shown as minutes.
 */
export type RoomVideo = { videoId: string; startSec: number; title: string; channel: string }
export type QuizOption = { key: 'A' | 'B' | 'C' | 'D'; text: string }
export type QuizQuestion = { id: string; format: 'MCQ'; question: string; options: QuizOption[] }
export type RoomQuiz = { id: string; fromSec: number; toSec: number; questions: QuizQuestion[] }
export type AnswerResult = { correct: boolean; response: string; answer: string; explanation: string; sourceStartSec: number; sourceEndSec: number }
export type Allowance = { limitTokens: number | null; usedTokens: number; tokensPerMinute: number }

/** 494 -> "8:14", 3723 -> "1:02:03". */
export function formatClock(total: number): string {
  const whole = Math.max(0, Math.floor(total))
  const h = Math.floor(whole / 3600); const m = Math.floor((whole % 3600) / 60); const s = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** A quiz about every four minutes, to check what was just watched, and one at the end (server/learning-room/context.mjs has the same). */
export const QUIZ_EVERY_SEC = 4 * 60
/** A stop this close to the end is left to the end quiz. */
export const QUIZ_END_GAP_SEC = 2 * 60
/** Less video than this since the last quiz has too little to ask about (the server agrees). */
export const MIN_QUIZ_SEGMENT_SEC = 60
/** More than this between two readings of the playback time is a jump, not playing. */
export const PLAYING_STEP_MAX_SEC = 2

/** The moments the room pauses for a quiz. */
export function quizStops(durationSec: number): number[] {
  if (!(durationSec > 0)) return []
  const stops: number[] = []
  for (let at = QUIZ_EVERY_SEC; at <= durationSec - QUIZ_END_GAP_SEC; at += QUIZ_EVERY_SEC) stops.push(at)
  return [...stops, durationSec]
}

/** The first stop not yet done that playing from `previous` to `now` reaches; a seek reaches none. */
export function stopReached(stops: readonly number[], previous: number, now: number, done: ReadonlySet<number>): number | null {
  if (now < previous || now - previous > PLAYING_STEP_MAX_SEC) return null
  return stops.find(stop => !done.has(stop) && previous < stop && now >= stop) ?? null
}

/** Cly minutes left today, to one decimal; null when the server sets no daily limit. */
export function minutesLeft(allowance: Allowance | null): number | null {
  if (!allowance?.limitTokens) return null
  return Math.max(0, Math.floor(((allowance.limitTokens - allowance.usedTokens) / allowance.tokensPerMinute) * 10) / 10)
}
