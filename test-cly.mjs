#!/usr/bin/env node
// Standalone acceptance runner: Node 24-26, no npm imports required.
// Run against the local package: node test-cly.mjs
// Optional paid text check: node test-cly.mjs --live-text
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const args = process.argv.slice(2)
const urlIndex = args.indexOf('--url')
let origin
try {
  const url = new URL(urlIndex >= 0 ? args[urlIndex + 1] : 'http://localhost:8787')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error()
  origin = url.origin
} catch {
  console.error('Use --url with a localhost URL, for example http://localhost:8787. This file does not test a production account.')
  process.exit(1)
}
const liveText = args.includes('--live-text')
let passed = 0
async function request(path, cookie, body) {
  const response = await fetch(`${origin}/api/cly${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { origin, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(120000),
  })
  const data = await response.json()
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
function ok(label, condition) { assert.ok(condition, label); passed++; console.log(`PASS  ${label}`) }
try {
  console.log(`Cly local acceptance check: ${origin}`)
  console.log('This creates demo chat/progress records for Aditi and Rohan. It never reads an API key.')
  const health = await request('/health')
  ok('Service responds', health.status === 200 && health.data.ok)
  if (health.data.mode !== 'demo') throw new Error('This runner only uses demo profiles. Run the isolated local package, not your website service.')
  console.log(`Provider: ${health.data.provider}. ${health.data.provider === 'mock' ? 'Saved references only; no AI inference.' : liveText ? 'One real text request will use your Gemini quota.' : 'No paid text request; pass --live-text to opt in.'}`)
  const a = await request('/demo/login', null, { profileId: 'learner-a' })
  ok('Demo profile A signs in', a.status === 200 && a.data.profile?.displayName === 'Aditi')
  const questions = await request('/questions', a.cookie)
  ok('Original 15 and uploaded 68-question paper are available', questions.data.questions?.length === 83 && questions.data.questions.filter(question => question.bankId === 'tutor15').length === 15 && questions.data.questions.filter(question => question.bankId === 'cat2025-slot1-full').length === 68)
  ok('Uploaded paper includes every section and flags source ambiguities', ['VARC', 'DILR', 'QA'].every(section => questions.data.questions.some(question => question.bankId === 'cat2025-slot1-full' && question.section === section)) && questions.data.banks?.find(bank => bank.id === 'cat2025-slot1-full')?.reviewNeeded === 3)
  const opened = await request('/conversations', a.cookie, { questionId: 'q01', newChat: true })
  ok('Question-specific chat opens', opened.status === 200 && opened.data.messages?.length === 0)
  const id = opened.data.conversation.id
  if (health.data.provider === 'mock' || liveText) {
    const body = { message: 'Give a compact full solution to this question.', clientTurnId: randomUUID() }
    const result = await request(`/conversations/${id}/turns`, a.cookie, body)
    if (result.status !== 200) throw new Error(result.data.error?.message || 'Text request failed.')
    ok('Explanation returned and saved', result.data.messages.length === 2 && result.data.messages[1].contentMarkdown.trim().length > 0)
    console.log(`Reply excerpt: ${result.data.messages[1].contentMarkdown.slice(0, 220).replace(/\n/g, ' ')}`)
    const duplicate = await request(`/conversations/${id}/turns`, a.cookie, body)
    ok('Retry does not duplicate the exchange', duplicate.data.messages.length === 2 && duplicate.data.messages[1].id === result.data.messages[1].id)
  }
  const mark = await request('/progress', a.cookie, { questionId: 'q01', status: 'understood' })
  ok('Explicit understanding is saved', mark.status === 200 && mark.data.progress.items.some(item => item.questionId === 'q01' && item.status === 'understood'))
  const summary = await request(`/conversations/${id}/turns`, a.cookie, { message: 'Summarize my progress.', intent: 'summary', clientTurnId: randomUUID() })
  ok('Summary uses stored facts', summary.status === 200 && summary.data.messages.at(-1).contentMarkdown.includes('self-reported'))
  const b = await request('/demo/login', null, { profileId: 'learner-b' })
  const blocked = await request(`/conversations/${id}`, b.cookie)
  ok('Profile B cannot open profile A conversation', blocked.status === 404)
  const returned = await request(`/conversations/${id}`, a.cookie)
  ok('Profile A can reload its own history', returned.status === 200 && returned.data.messages.length >= 2)
  const hostile = await fetch(`${origin}/api/cly/progress`, { method: 'POST', headers: { origin: 'https://untrusted.example', cookie: a.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ questionId: 'q01', status: 'needs_review' }) })
  ok('Foreign-origin writes are rejected', hostile.status === 403)
  console.log(`\n${passed} checks passed. Real microphone quality, barge-in, explanation quality and pronunciation are manual checks at ${origin}/test-cly.html.`)
  console.log('To check persistence, restart with the same launcher and reopen Aditi. Keep its runtime database; the Charon launcher uses runtime/charon-test.sqlite.')
} catch (error) {
  console.error(`FAIL after ${passed} checks: ${error.message}`)
  console.error('Start the package first. For API-free testing, run start-mock.bat or ./start-cly.sh --mock.')
  process.exitCode = 1
}
