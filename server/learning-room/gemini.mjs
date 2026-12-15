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

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
/**
 * Waits before each further attempt when Gemini is busy (429/500/503) or the
 * connection drops. Shorter than the package's ten minutes: a learner is
 * waiting, and the whole lesson has to finish inside one background run.
 */
const BACKOFF_MS = [5_000, 15_000, 30_000]

/** One call, tried again when busy. Returns the JSON text and the billed tokens. */
export async function callGeminiJson({ apiKey, model, parts, responseSchema, thinkingLevel, maxOutputTokens, timeoutMs, fetchImpl = globalThis.fetch, backoffMs = BACKOFF_MS }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set.')
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0, maxOutputTokens, responseMimeType: 'application/json', responseSchema, thinkingConfig: { thinkingLevel } },
  })
  const startedAt = Date.now()
  let lastError = ''
  for (let attempt = 0; attempt <= backoffMs.length; attempt += 1) {
    if (attempt > 0) await sleep(backoffMs[attempt - 1])
    let response
    try {
      response = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: AbortSignal.timeout(timeoutMs) })
    } catch (error) {
      lastError = `Gemini request failed: ${error instanceof Error ? error.message : String(error)}`
      continue
    }
    const text = await response.text()
    let payload = null
    try { payload = JSON.parse(text) } catch { payload = null }
    if (!response.ok) {
      lastError = `Gemini ${response.status}: ${payload?.error?.message ?? 'no detail'}`
      if ([429, 500, 503].includes(response.status)) continue
      throw new Error(lastError)
    }
    const candidate = payload?.candidates?.[0]
    const reply = (candidate?.content?.parts ?? []).map(part => part.text ?? '').join('').trim()
    if (!reply) throw new Error(`Gemini returned no text (finish reason ${candidate?.finishReason ?? 'unknown'}).`)
    if (candidate?.finishReason === 'MAX_TOKENS') throw new Error('Gemini stopped at the output limit.')
    return { text: reply, usage: readUsage(payload?.usageMetadata), latencyMs: Date.now() - startedAt }
  }
  throw new Error(lastError || 'Gemini was busy.')
}
