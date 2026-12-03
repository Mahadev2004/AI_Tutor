import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROOT, loadLocalEnv } from '../server/config.mjs'
import { buildDemoCurriculum, DEMO_PAPER_PDF } from '../server/curriculum.mjs'
import { buildTextRequest, parseTextResponse } from '../server/provider.mjs'

/**
 * Compares Gemini text models on the same CAT doubts: answer match against the key, latency,
 * tokens and estimated cost. It sends only the test-paper questions, never learner data, and
 * spends real quota: questions x models requests.
 *
 *   npm run compare:models -- --models gemini-3.5-flash-lite,gemini-3.8-flash --per-section 3
 *   Optional prices in USD per 1M tokens: --price gemini-3.8-flash=0.50/3.00
 *
 * Writes runtime/model-compare/<time>.md and .json. Read the answers in the report as well:
 * matching the key does not prove the explanation is good.
 */
const PRICES = { 'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 } }
const DOUBT = {
  QA: 'Explain the full solution step by step.',
  VARC: 'Which option is correct and why are the others wrong?',
  DILR: 'Solve this question and show how you reached the answer from the clues.',
}

function args(argv) {
  const out = { models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'], perSection: 2, prices: { ...PRICES } }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--models') out.models = argv[++i].split(',').map(item => item.trim()).filter(Boolean)
    else if (argv[i] === '--per-section') out.perSection = Math.max(1, Math.min(10, Number(argv[++i]) || 2))
    else if (argv[i] === '--price') {
      const [model, value] = argv[++i].split('=')
      const [input, output] = value.split('/').map(Number)
      out.prices[model] = { input, output }
    }
  }
  if (!out.models.every(model => /^gemini-[a-z0-9.-]{1,60}$/.test(model))) throw new Error('Model names must look like gemini-3.5-flash-lite.')
  return out
}

/** True when the reply states the key's option letter or value as its answer. */
export function matchesKey(answer, question) {
  const key = String(question.providedAnswerKey ?? question.answer ?? '').trim()
  if (!key) return null
  const text = answer.replace(/\*\*/g, '')
  const letter = /^[A-D]$/i.test(key) ? key.toUpperCase() : /^([A-D])\b/.exec(key)?.[1]
  if (letter) return new RegExp(`(?:option|answer|correct)[^.\\n]{0,40}\\(?\\b${letter}\\b\\)?|\\b${letter}\\s*[.)—-]`, 'i').test(text)
  const value = key.replace(/[^0-9.\-]/g, '')
  return value ? new RegExp(`(^|[^0-9.])${value.replace(/[.\-]/g, '\\$&')}([^0-9]|$)`).test(text) : text.includes(key)
}

async function main() {
  loadLocalEnv()
  const apiKey = (process.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) throw new Error('Add GEMINI_API_KEY to .env first. This comparison makes real Gemini requests.')
  const options = args(process.argv.slice(2))
  const read = path => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'))
  const bank = buildDemoCurriculum(read('data/tutor15_questions.json'), read('data/papers/cat2025-slot1-full.json'), DEMO_PAPER_PDF)
  const picked = []
  for (const section of ['QA', 'VARC', 'DILR']) {
    picked.push(...bank.questions.filter(q => q.bankId === 'cat2025-slot1-full' && q.section === section && q.referenceStatus !== 'needs_review').slice(0, options.perSection))
  }
  console.log(`Comparing ${options.models.join(', ')} on ${picked.length} questions: ${picked.length * options.models.length} Gemini requests.`)
  const rows = []
  for (const question of picked) {
    for (const model of options.models) {
      const request = buildTextRequest(question, DOUBT[question.section], [], { mode: 'explain', language: 'en' })
      const started = performance.now()
      let row = { question: question.id, section: question.section, model }
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(request), signal: AbortSignal.timeout(90000),
        })
        const latencyMs = Math.round(performance.now() - started)
        const payload = await response.json()
        if (!response.ok) { row = { ...row, latencyMs, error: `HTTP ${response.status} ${payload?.error?.status ?? ''}`.trim() }; rows.push(row); continue }
        const answer = parseTextResponse(payload)
        const usage = payload.usageMetadata ?? {}
        const input = usage.promptTokenCount ?? 0
        const output = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)
        const price = options.prices[model]
        row = { ...row, latencyMs, inputTokens: input, outputTokens: output, costUsd: price ? (input * price.input + output * price.output) / 1e6 : null, matchesKey: matchesKey(answer, question), answer }
      } catch (error) {
        row = { ...row, latencyMs: Math.round(performance.now() - started), error: error?.name === 'TimeoutError' ? 'timeout' : 'request failed' }
      }
      rows.push(row)
      console.log(`${row.question} ${row.model}: ${row.error ?? `${row.matchesKey ? 'matches key' : 'check'} · ${row.latencyMs} ms`}`)
    }
  }
  const summary = options.models.map(model => {
    const mine = rows.filter(row => row.model === model && !row.error)
    const sum = key => mine.reduce((total, row) => total + (row[key] ?? 0), 0)
    const cost = mine.every(row => row.costUsd !== null) ? sum('costUsd') : null
    return {
      model, replies: mine.length, errors: rows.filter(row => row.model === model && row.error).length,
      keyMatches: mine.filter(row => row.matchesKey).length,
      avgLatencyMs: mine.length ? Math.round(sum('latencyMs') / mine.length) : null,
      avgOutputTokens: mine.length ? Math.round(sum('outputTokens') / mine.length) : null,
      costPer1000Replies: cost === null || !mine.length ? null : Number((cost / mine.length * 1000).toFixed(2)),
    }
  })
  const dir = resolve(ROOT, 'runtime/model-compare')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  writeFileSync(resolve(dir, `${stamp}.json`), JSON.stringify({ summary, rows }, null, 2))
  const table = ['| Model | Replies | Matches key | Avg latency | Avg output tokens | USD per 1,000 replies |', '| --- | --- | --- | --- | --- | --- |',
    ...summary.map(s => `| ${s.model} | ${s.replies} (${s.errors} errors) | ${s.keyMatches} | ${s.avgLatencyMs ?? '-'} ms | ${s.avgOutputTokens ?? '-'} | ${s.costPer1000Replies ?? 'add --price'} |`)]
  const answers = rows.map(row => `### ${row.question} (${row.section}) · ${row.model}\n\n${row.error ? `Error: ${row.error}` : row.answer}`)
  writeFileSync(resolve(dir, `${stamp}.md`), `# Text model comparison\n\n${table.join('\n')}\n\nKey matching is a rough check. Read the answers below for explanation quality.\n\n${answers.join('\n\n')}\n`)
  console.log(`\n${table.join('\n')}\n\nReport: runtime/model-compare/${stamp}.md`)
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(error => { console.error(error.message); process.exitCode = 1 })
