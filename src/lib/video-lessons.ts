/**
 * Video lessons on the test page: the types the server sends (server/video-lessons.mjs, which
 * keeps answers, explanations and the transcript to itself), the pure playback rules ported from
 * Clymber's video-lessons feature, and the learner's progress, kept in this browser.
 */
export type VideoLessonSummary = { id: string; slug: string; section: string; topic: string; title: string; teacher: string | null; channel: string; durationSec: number; youtubeId: string; chapters: number; checkpoints: number; endCheck: number }
export type LessonOption = { key: 'A' | 'B' | 'C' | 'D'; text: string }
type Gradable = { id: string; question: string; sourceStartSec: number; sourceEndSec: number } & ({ format: 'MCQ'; options: LessonOption[] } | { format: 'TITA' })
export type LessonCheckpoint = Gradable & { chapterId: string; atSec: number }
export type EndCheckQuestion = Gradable & { difficulty: 'EASY' | 'MEDIUM' | 'HARD' }
export type LessonChapter = { id: string; startSec: number; endSec: number; title: string; summary: string; concepts: string[]; suggestedPrompts: string[] }
export type LessonNote = { id: string; atSec: number; showBySec: number } & ({ kind: 'TEACHER_ERROR'; minor: boolean; videoSays: string; correct: string; why: string } | { kind: 'UNSOLVED'; question: string })
export type VideoLesson = {
  id: string; slug: string; section: string; topic: string; version: string; title: string; teacher: string | null
  source: { youtubeId: string; url: string; title: string; channel: string; channelUrl: string; durationSec: number }
  chapters: LessonChapter[]; checkpoints: LessonCheckpoint[]; clyNotes: LessonNote[]; endCheck: EndCheckQuestion[]
}
export type AnswerResult = { correct: boolean; answer: string; explanation: string; sourceStartSec: number; sourceEndSec: number; response: string }
export type LessonProgress = { lastSec: number; watchedSec: number; answers: Record<string, AnswerResult>; moments: Array<{ atSec: number; note: string }> }

/** 494 -> "8:14", 3723 -> "1:02:03". */
export function formatClock(total: number): string {
  const whole = Math.max(0, Math.floor(total))
  const h = Math.floor(whole / 3600); const m = Math.floor((whole % 3600) / 60); const s = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function chapterIndexAt(chapters: readonly LessonChapter[], seconds: number): number {
  const index = chapters.findIndex(chapter => seconds >= chapter.startSec && seconds < chapter.endSec)
  return index >= 0 ? index : seconds >= (chapters.at(-1)?.endSec ?? 0) ? chapters.length - 1 : 0
}

/** More than this between two readings of the playback time is a jump, not playing. */
export const PLAYING_STEP_MAX_SEC = 2
/** The video counts as ended within this many seconds of its end (a player's last reading can fall short). */
export const END_SLACK_SEC = 5

/**
 * What playing from `previous` to `now` reaches, in Clymber's order: a quick check due in this
 * step (not answered, not skipped) pauses the video first; otherwise the first Cly note due, a
 * real teacher error before a minor one before an unsolved question. Notes show once per visit.
 * A jump (seek) reaches nothing.
 */
export function playingStep(lesson: Pick<VideoLesson, 'checkpoints' | 'clyNotes'>, previous: number, now: number, done: { answers: Record<string, unknown>; skipped: ReadonlySet<string>; shownNotes: ReadonlySet<string> }): { check: LessonCheckpoint | null; note: LessonNote | null } {
  if (now < previous || now - previous > PLAYING_STEP_MAX_SEC) return { check: null, note: null }
  const check = lesson.checkpoints.find(item => previous < item.atSec && now >= item.atSec && !done.answers[item.id] && !done.skipped.has(item.id)) ?? null
  const rank = (note: LessonNote) => note.kind === 'TEACHER_ERROR' ? (note.minor ? 1 : 0) : 2
  const note = lesson.clyNotes.filter(item => !done.shownNotes.has(item.id) && previous < item.showBySec && now >= item.showBySec).sort((a, b) => rank(a) - rank(b) || a.showBySec - b.showBySec)[0] ?? null
  return { check, note }
}

/** A real teacher error stops the video; a minor slip and an unsolved question do not. */
export const notePauses = (note: LessonNote) => note.kind === 'TEACHER_ERROR' && !note.minor

const emptyProgress = (): LessonProgress => ({ lastSec: 0, watchedSec: 0, answers: {}, moments: [] })
const progressKey = (profileId: string, lessonId: string) => `cly:video-lesson:${profileId}:${lessonId}`
/** This browser's record for a profile and lesson; an unreadable or blocked store starts fresh. */
export function readProgress(profileId: string, lessonId: string): LessonProgress {
  try {
    const value = JSON.parse(localStorage.getItem(progressKey(profileId, lessonId)) || 'null')
    return value && typeof value === 'object' ? { ...emptyProgress(), ...value } : emptyProgress()
  } catch { return emptyProgress() }
}
export function saveProgress(profileId: string, lessonId: string, progress: LessonProgress) {
  try { localStorage.setItem(progressKey(profileId, lessonId), JSON.stringify(progress)) } catch {}
}
