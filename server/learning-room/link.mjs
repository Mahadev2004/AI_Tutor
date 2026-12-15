/**
 * A pasted YouTube link: its video id and start time, then a check through
 * YouTube's public oEmbed endpoint that the video exists, is public and may be
 * played outside YouTube. No API key; the watch page itself is never fetched.
 */

const ID = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/

/** "90", "90s", "1m30s", "1h2m3s" or "1:30" as seconds; null for anything else. */
export function parseStartTime(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (/^\d{1,6}s?$/.test(raw)) return Number.parseInt(raw, 10)
  const units = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(raw)
  if (units && raw) return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0)
  const clock = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/.exec(raw)
  if (clock && Number(clock[3]) < 60) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
  return null
}

/**
 * { videoId, startSec } from a youtube.com/watch?v=, youtu.be/, /shorts/, /embed/ or /live/ link
 * (with or without https://, www. or m.), or a bare 11-character id; null when there is none.
 */
export function parseYouTubeLink(input) {
  const raw = String(input ?? '').trim()
  if (!raw || raw.length > 2048) return null
  if (ID.test(raw)) return { videoId: raw, startSec: 0 }
  let url
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`) } catch { return null }
  if (!/^https?:$/.test(url.protocol)) return null
  const host = url.hostname.toLowerCase()
  let videoId = null
  if (host === 'youtu.be' || host === 'www.youtu.be') videoId = url.pathname.split('/')[1] ?? null
  else if (YOUTUBE_HOST.test(host)) {
    videoId = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname)?.[1] ?? null
  }
  if (!videoId || !ID.test(videoId)) return null
  // A start time comes as ?t= or ?start=, or as #t= on older shared links.
  const t = url.searchParams.get('t') ?? url.searchParams.get('start') ?? new URLSearchParams(url.hash.slice(1)).get('t')
  const startSec = t === null ? 0 : parseStartTime(t) ?? 0
  return { videoId, startSec }
}

/** A video the Learning Room cannot use; `code` picks the message the page shows. */
export class VideoUnavailable extends Error {
  constructor(code, message) { super(message); this.code = code }
}

/** Title and channel of a public, embeddable video. */
export async function checkYouTubeVideo(videoId, { fetchImpl = globalThis.fetch } = {}) {
  const url = `https://www.youtube.com/watch?v=${videoId}`
  let response
  try {
    response = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new VideoUnavailable('YOUTUBE_UNREACHABLE', 'YouTube could not be reached. Try again in a moment.')
  }
  if (response.status === 401 || response.status === 403) throw new VideoUnavailable('NOT_EMBEDDABLE', 'The creator does not allow this video to play outside YouTube. Try another video.')
  if (response.status === 400 || response.status === 404) throw new VideoUnavailable('NOT_FOUND', 'This video is private, removed or does not exist. Only public videos can be used.')
  if (!response.ok) throw new VideoUnavailable('YOUTUBE_UNREACHABLE', 'YouTube could not be reached. Try again in a moment.')
  const meta = await response.json().catch(() => ({}))
  const clean = (value, limit) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '')
  return { videoId, url, title: clean(meta.title, 200) || 'YouTube video', channel: clean(meta.author_name, 120) || 'YouTube' }
}
