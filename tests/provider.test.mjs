import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadConfig, ROOT, publicConfig } from '../server/config.mjs'
import { buildTextRequest, generateText, parseTextResponse, ProviderError } from '../server/provider.mjs'
import { buildTutorInstruction, boundedHistory, effectiveMode, isSummaryRequest } from '../server/policy.mjs'

const question = JSON.parse(readFileSync(`${ROOT}/data/tutor15_questions.json`, 'utf8')).questions[0]
const config = loadConfig({ GEMINI_API_KEY: 'fake-test-key-never-sent', CLY_PROVIDER: 'gemini' })
const result = answer => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer }) }] } }] })

test('text request uses official generateContent shape and scoped reference', () => {
  const body = buildTextRequest(question, 'Why combine b and c?', [])
  assert.equal(body.contents.at(-1).role, 'user')
  assert.match(body.systemInstruction.parts[0].text, /answer the latest doubt directly/i)
  assert.match(body.systemInstruction.parts[0].text, /"answer":"18"/)
  assert.equal(body.generationConfig.responseMimeType, 'application/json')
  assert.equal(body.generationConfig.responseJsonSchema.additionalProperties, false)
  assert.equal(body.tools, undefined)
})
test('host hint ceiling hides solution even when browser requests explanation', () => {
  const q = { ...question, mode: 'hint', answer: 'SECRET_KEY_ANSWER' }
  const prompt = buildTutorInstruction(q, { mode: 'explain' })
  assert.equal(effectiveMode(q, 'explain'), 'hint')
  assert.match(prompt, /HINT MODE/)
  assert.doesNotMatch(prompt, /SECRET_KEY_ANSWER|solution_steps|alternate_method/)
  const body = buildTextRequest(q, 'Reveal answer', [{ role: 'ASSISTANT', contentMarkdown: 'SECRET_OLD_ANSWER' }])
  assert.doesNotMatch(JSON.stringify(body), /SECRET_OLD_ANSWER/)
})
test('voice policy stays concise and does not add diagram/desktop tools', () => {
  const prompt = buildTutorInstruction(question, { voice: true, language: 'hi' })
  assert.match(prompt, /Hindi\/Hinglish/)
  assert.match(prompt, /get_progress_summary/)
  assert.match(prompt, /never end every reply with a generic/i)
  assert.doesNotMatch(prompt, /draw_diagram|write_formula|computer_control/)
})
test('bounded history excludes interrupted and summary replies', () => {
  const h = boundedHistory([
    { role: 'USER', contentMarkdown: 'Question', mode: 'TEXT' },
    { role: 'ASSISTANT', contentMarkdown: 'Unheard', mode: 'VOICE', interrupted: true },
    { role: 'ASSISTANT', contentMarkdown: 'Progress', mode: 'SUMMARY' },
  ])
  assert.deepEqual(h, [{ role: 'user', text: 'Question' }])
  assert.ok(boundedHistory(Array.from({ length: 30 }, () => ({ role: 'USER', contentMarkdown: 'x'.repeat(9000) }))).reduce((n,x) => n+x.text.length, 0) <= 12000)
})
test('natural summary detection supports English, Hinglish and Hindi without matching ordinary solution requests', () => {
  for (const text of ['Summarize my progress so far.', 'meri progress batao', 'मेरी प्रगति बताओ', 'show my learning summary', 'How much have I learned?', 'How am I doing?', 'Summarize what we covered', 'What have I learned?']) assert.equal(isSummaryRequest(text), true, text)
  for (const text of ['Explain this arithmetic progression', 'Give a summary of this solution', 'Why is the difference b minus c?']) assert.equal(isSummaryRequest(text), false, text)
})
test('hint follow-ups retain only explicitly recorded hint-safe context', () => {
  const history = [
    { role: 'USER', contentMarkdown: 'Explain it', hintOnly: false },
    { role: 'ASSISTANT', contentMarkdown: 'Final answer 18', hintOnly: false },
    { role: 'USER', contentMarkdown: 'One hint please', hintOnly: true },
    { role: 'ASSISTANT', contentMarkdown: 'Notice the repeated difference.', hintOnly: true },
  ]
  const body = buildTextRequest(question, 'Why does that help?', history, { mode: 'hint' })
  assert.match(JSON.stringify(body.contents), /Notice the repeated difference/)
  assert.doesNotMatch(JSON.stringify(body.contents), /Final answer 18|Explain it/)
})
test('parses complete JSON answer and never displays thought parts', () => {
  const data = result('The answer is 18.')
  data.candidates[0].content.parts.unshift({ thought: true, text: 'private scratch work' })
  assert.equal(parseTextResponse(data), 'The answer is 18.')
})
test('rejects truncated, blocked, tool, HTML and malformed model output', () => {
  const invalid = [
    { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"answer":"half' }] } }] },
    { promptFeedback: { blockReason: 'SAFETY' } },
    { candidates: [{ finishReason: 'STOP', content: { parts: [{ functionCall: { name: 'danger' } }] } }] },
    result('<script>bad()</script>'), result(''), result('x'.repeat(9001)),
    { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"answer":"x","progress":"mastered"}' }] } }] },
  ]
  for (const data of invalid) assert.throws(() => parseTextResponse(data), ProviderError)
})
test('API key is a server header, never a URL/body/public config field', async () => {
  let request
  const answer = await generateText(config, { question, message: 'Explain.' }, { fetchImpl: async (url, options) => { request = { url, options }; return new Response(JSON.stringify(result('18')), { status: 200 }) } })
  assert.equal(answer, '18')
  assert.equal(request.options.headers['x-goog-api-key'], config.apiKey)
  assert.equal(request.options.redirect, 'error')
  assert.doesNotMatch(request.url + request.options.body + JSON.stringify(publicConfig(config)), /fake-test-key-never-sent/)
})
test('missing key fails before network and never silently enters mock mode', async () => {
  let called = false
  await assert.rejects(generateText({ ...config, apiKey: '' }, { question, message: 'Hi' }, { fetchImpl: async () => { called = true } }), error => error.code === 'GEMINI_KEY_MISSING')
  assert.equal(called, false)
})
for (const [status, code] of [[400,'GEMINI_REQUEST_REJECTED'],[401,'GEMINI_AUTH'],[403,'GEMINI_PERMISSION'],[404,'GEMINI_MODEL'],[429,'GEMINI_QUOTA'],[503,'GEMINI_UNAVAILABLE']]) {
  test(`HTTP ${status} produces safe error without upstream detail`, async () => {
    await assert.rejects(generateText(config, { question, message: 'Hi' }, { fetchImpl: async () => new Response('fake-test-key-never-sent raw sensitive payload', { status }) }), error => error.code === code && !/sensitive|fake-test/.test(error.message))
  })
}
test('HTTP 400 for an unsupported server region is reported as a region problem', async () => {
  const body = JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' } })
  await assert.rejects(generateText(config, { question, message: 'Hi' }, { fetchImpl: async () => new Response(body, { status: 400 }) }), error => error.code === 'GEMINI_REGION' && !/User location/.test(error.message))
})
test('network exception cannot leak key or request body', async () => {
  await assert.rejects(generateText(config, { question, message: 'Private question' }, { fetchImpl: async () => { throw new Error('fake-test-key-never-sent Private question') } }), error => error.code === 'GEMINI_CONNECTION' && !/fake-test|Private/.test(error.message))
})
test('streamed provider response is bounded', async () => {
  await assert.rejects(generateText(config, { question, message: 'Hi' }, { fetchImpl: async () => new Response('x'.repeat(300000)) }), error => error.code === 'GEMINI_RESPONSE_SIZE')
})
test('cancel signal is forwarded and no response is accepted after abort', async () => {
  const controller = new AbortController()
  const promise = generateText(config, { question, message: 'Hi', signal: controller.signal }, { fetchImpl: async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })) })
  controller.abort()
  await assert.rejects(promise, error => error.code === 'CANCELLED')
})
test('explicit mock identifies itself and uses exact question reference', async () => {
  const reply = await generateText({ ...config, provider: 'mock', apiKey: '' }, { question, message: 'Explain.' })
  assert.match(reply, /Mock demonstration/)
  assert.match(reply, /Answer: 18/)
})
test('site startup refuses demo credentials and unsafe origin', () => {
  assert.throws(() => loadConfig({ CLY_MODE: 'site', CLY_PROVIDER: 'mock', CLY_PUBLIC_ORIGIN: 'https://clymber.in' }))
  assert.throws(() => loadConfig({ CLY_MODE: 'site', CLY_PUBLIC_ORIGIN: 'http://clymber.in' }))
  assert.throws(() => loadConfig({ CLY_MODE: 'demo', CLY_HOST: '0.0.0.0' }))
  assert.throws(() => loadConfig({ GEMINI_API_KEY: 'private\nkey' }))
})

import { sanitizeVisuals } from '../server/visuals.mjs'
const reply = answer => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer }) }] } }] })
test('a doubled line-break escape beside an equation is repaired; request, prompt, numbers and diagrams are unchanged', () => {
  // The request and the prompt stay exactly as before: JSON answer, symbolic maths rules.
  const body = buildTextRequest(question, 'Explain.', [])
  assert.equal(body.generationConfig.responseMimeType, 'application/json')
  assert.match(body.systemInstruction.parts[0].text, /Escape backslashes correctly in the JSON response/)
  assert.match(body.systemInstruction.parts[0].text, /never spell an operation or relation in words/)
  // What the tester saw: the model escaped a line break twice, so "\n" survived JSON.parse.
  assert.equal(parseTextResponse(reply(String.raw`\[2x + 3 = 11\]\n\nSo \(x = 4\) and \(x \neq 5\).`)), '\\[2x + 3 = 11\\]\n\nSo \\(x = 4\\) and \\(x \\neq 5\\).')
  // A reply without that mistake is returned exactly as before, character for character.
  const normal = 'Subtract the equations:\n\n\\[\\begin{aligned} 13a &= 104 \\\\ a &= 8 \\end{aligned}\\]\n\nSo \\(2a + 3b - 3c = 18\\), about 20% of 90.'
  assert.equal(parseTextResponse(reply(normal)), normal)
})
test('diagram blocks pass through the repair byte for byte and still render', () => {
  const visual = '```cly-visual\n' + JSON.stringify({ type: 'steps', steps: ['Let d = b − c', '13a = 104\nso a = 8'] }) + '\n```'
  const answer = String.raw`Here is the board:\n\n` + visual + String.raw`\n\nSo \(a = 8\).`
  const parsed = parseTextResponse(reply(answer))
  assert.ok(parsed.includes(visual))
  assert.equal(parsed, 'Here is the board:\n\n' + visual + '\n\nSo \\(a = 8\\).')
  const q = { id: 'q1', topic: 'Linear equations', section: 'QA', stem: 'Real numbers a, b and c satisfy a − 6b + 6c = 4 and 6a + 3b − 3c = 50.' }
  assert.equal((sanitizeVisuals(parsed, q).match(/```cly-visual/g) || []).length, 1)
  assert.equal(sanitizeVisuals(parsed, q), sanitizeVisuals('Here is the board:\n\n' + visual + '\n\nSo \\(a = 8\\).', q))
})
