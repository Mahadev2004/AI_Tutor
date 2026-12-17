/**
 * One Gemini generateContent call for the Learning Room: a YouTube clip
 * (`fileData` + `videoMetadata`) or plain text in, JSON out. Ported from the
 * video-lessons package (scripts/video-lessons/gemini-video.ts), which used
 * Vertex with gcloud credentials; this uses the Gemini API key Cly already has
 * (server/provider.mjs), and the caller's fetch, so the Worker can send it
 * through its Gemini relay. Only public YouTube videos can be read this way.
 */

function readUsage(metadata) {
  const number = value => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
  const details = Array.isArray(metadata?.promptTokensDetails) ? metadata.promptTokensDetails : []
  const byModality = modality => number(details.find(detail => detail.modality === modality)?.tokenCount)
  return {
    inputTokens: number(metadata?.promptTokenCount),
    videoTokens: byModality('VIDEO'),
    audioTokens: byModality('AUDIO'),
    outputTokens: number(metadata?.candidatesTokenCount),
    thoughtTokens: number(metadata?.thoughtsTokenCount),
  }
}

/** A streamed reply (`data: {...}` lines) as one generateContent reply: the text joined, the last finish reason and usage. */
export function joinStream(text) {
  const chunks = text.split('\n').filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5)))
  const parts = chunks.flatMap(chunk => chunk?.candidates?.[0]?.content?.parts ?? [])
  const finishReason = chunks.map(chunk => chunk?.candidates?.[0]?.finishReason).filter(Boolean).at(-1)
  const usageMetadata = chunks.map(chunk => chunk?.usageMetadata).filter(Boolean).at(-1)
  return { candidates: [{ content: { parts: [{ text: parts.map(part => (part.thought ? '' : part.text ?? '')).join('') }] }, finishReason }], usageMetadata }
}

/** Thrown when the learner moved on to another video and its work was stopped. */
export function cancelled() { return Object.assign(new Error('Stopped: the learner opened another video.'), { code: 'ABORTED' }) }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
/**
 * Waits before each further attempt when Gemini is busy (429/500/503) or the
 * connection drops. Shorter than the package's ten minutes: a learner is
 * waiting, and the whole lesson has to finish inside one background run.
 */
const BACKOFF_MS = [5_000, 15_000, 30_000]
/** The longest wait between attempts, even when a 429 asks for longer: a learner is waiting. */
const MAX_WAIT_MS = 30_000

/** The wait a 429 asks for (google.rpc.RetryInfo, "23s"), in ms; 0 when it names none. */
function retryDelayMs(payload) {
  const delay = (payload?.error?.details ?? []).find(detail => typeof detail?.retryDelay === 'string')?.retryDelay
  const seconds = Number.parseFloat(delay ?? '')
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0
}

/**
 * One call, tried again when busy (429/500/503 or no answer in time). After the first
 * busy try it switches to `fallbackModel`, when given: Gemini's 503s are per model.
 * Returns the JSON text and the billed tokens.
 */
export async function callGeminiJson({ apiKey, model, fallbackModel, parts, responseSchema, thinkingLevel, maxOutputTokens, timeoutMs, mediaResolution, stream = false, signal, fetchImpl = globalThis.fetch, backoffMs = BACKOFF_MS, maxWaitMs = MAX_WAIT_MS }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set.')
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0, maxOutputTokens, responseMimeType: 'application/json', responseSchema, thinkingConfig: { thinkingLevel }, ...(mediaResolution ? { mediaResolution } : {}) },
  })
  const startedAt = Date.now()
  let lastError = ''
  let wantMs = 0
  for (let attempt = 0; attempt <= backoffMs.length; attempt += 1) {
    if (attempt > 0) await sleep(Math.min(Math.max(backoffMs[attempt - 1], wantMs), maxWaitMs))
    if (signal?.aborted) throw cancelled()
    const using = attempt > 0 && fallbackModel ? fallbackModel : model
    // Streaming keeps bytes flowing during a long video read: a silent call is cut at ~125 s (524).
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(using)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`
    let response
    try {
      response = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs) })
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      lastError = `Gemini request failed: ${error instanceof Error ? error.message : String(error)}`
      console.warn(JSON.stringify({ event: 'learning_room_gemini_retry', model: using, attempt, error: lastError }))
      wantMs = 0
      continue
    }
    const text = await response.text()
    let payload = null
    try { payload = response.ok && stream ? joinStream(text) : JSON.parse(text) } catch { payload = null }
    if (!response.ok) {
      lastError = `Gemini ${response.status}: ${payload?.error?.message ?? 'no detail'}`
      // The status and Google's message only, never the request.
      console.warn(JSON.stringify({ event: 'learning_room_gemini_error', model: using, attempt, status: response.status, message: String(payload?.error?.message ?? '').slice(0, 300) }))
      wantMs = retryDelayMs(payload)
      if ([429, 500, 503].includes(response.status)) continue
      throw new Error(lastError)
    }
    const candidate = payload?.candidates?.[0]
    const reply = (candidate?.content?.parts ?? []).map(part => part.text ?? '').join('').trim()
    if (!reply) throw new Error(`Gemini returned no text (finish reason ${candidate?.finishReason ?? 'unknown'}).`)
    if (candidate?.finishReason === 'MAX_TOKENS') throw new Error('Gemini stopped at the output limit.')
    const usage = readUsage(payload?.usageMetadata)
    console.info(JSON.stringify({ event: 'learning_room_gemini_ok', model: using, attempt, ...usage, latencyMs: Date.now() - startedAt }))
    return { text: reply, usage, latencyMs: Date.now() - startedAt }
  }
  throw new Error(lastError || 'Gemini was busy.')
}
