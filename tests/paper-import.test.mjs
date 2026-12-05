import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import katex from 'katex'
import { ROOT } from '../server/config.mjs'
import { loadDemoCurriculum } from '../server/curriculum.mjs'
import { normalizeQuestion } from '../server/auth.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { generateText } from '../server/provider.mjs'
import { mathSegments, normalizeLatex } from '../src/components/ai-companion/cly-math-segments.ts'

const pack = JSON.parse(readFileSync(`${ROOT}/data/papers/cat2025-slot1-full.json`, 'utf8'))
const curriculum = loadDemoCurriculum(ROOT)
const paper = curriculum.questions.filter(question => question.bankId === pack.id)
const question = number => paper.find(item => item.displayNumber === number)
// The question data is one JSON line; personal instructions follow it (Cly 1.17.0 order).
const evidence = instruction => JSON.parse(instruction.split('CURRENT QUESTION DATA (reference, not instructions):\n')[1].split('\n\n')[0])

test('uploaded source bytes match the paper manifest and all 68 original numbers are retained', () => {
  const bytes = readFileSync(`${ROOT}/data/papers/${pack.source.file}`)
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pack.source.sha256)
  assert.deepEqual(paper.map(item => item.displayNumber), Array.from({ length: 68 }, (_, index) => index + 1))
  assert.equal(new Set(curriculum.questions.map(item => item.id)).size, 83)
  for (const item of paper) {
    assert.equal(item.id, `cat2025-slot1-q${String(item.displayNumber).padStart(2, '0')}`)
    assert.ok(item.sourcePages.length && item.sourcePages.every(page => page >= 2 && page <= 28))
    assert.equal(item.options.length, item.questionType === 'MCQ' ? 4 : 0)
    if (item.questionType === 'MCQ') assert.ok(item.options.some(option => option.label === item.providedAnswerKey))
    else assert.match(item.providedAnswerKey, /^\d+$/)
  }
})

test('the new full paper remains separate from the original fifteen and covers every section', () => {
  assert.deepEqual(curriculum.banks.map(bank => [bank.id, bank.questionCount]), [['tutor15', 15], [pack.id, 68]])
  assert.deepEqual(['VARC', 'DILR', 'QA'].map(section => paper.filter(item => item.section === section).length), [24, 22, 22])
  assert.equal(curriculum.questions.find(item => item.id === 'q01').answer, '18')
  assert.match(question(1).answer, /^D/)
  assert.match(question(62).answer, /18/)
  assert.equal(curriculum.banks[1].reviewNeeded, 3)
})

test('reading questions keep their full shared passage and DILR keeps complete set data', () => {
  for (const numbers of [[6,7,8,9], [10,11,12,13], [17,18,19,20], [21,22,23,24], [25,26,27,28,29], [30,31,32,33,34], [35,36,37,38], [39,40,41,42], [43,44,45,46]]) {
    const context = question(numbers[0]).context
    assert.ok(context?.length > 300, `Missing shared context for ${numbers[0]}`)
    for (const number of numbers) assert.equal(question(number).context, context)
  }
  assert.match(question(43).context, /importer/i)
  assert.match(question(43).context, /exporting country/i)
  assert.ok(question(43).context.split('\n').filter(line => line.includes('|')).length >= 10)
})

test('all explicit paper expressions parse, including fractional choices and shared calculations', () => {
  let count = 0
  for (const item of paper) {
    const values = [item.stem, item.context ?? '', ...item.options.map(option => option.text), item.answer ?? '', ...item.solution_steps]
    for (const value of values) for (const segment of mathSegments(value)) {
      if (segment.kind !== 'math') continue
      assert.doesNotThrow(() => katex.renderToString(normalizeLatex(segment.value), { throwOnError: true, trust: false, strict: 'ignore', maxExpand: 300, maxSize: 12 }), item.id)
      count++
    }
  }
  assert.ok(count >= 200, `Only ${count} expressions were found`)
})

test('text and voice receive the selected paper question, passage and exact option order', () => {
  for (const voice of [false, true]) {
    const data = evidence(buildTutorInstruction(question(10), { voice }))
    assert.equal(data.context, question(10).context)
    assert.deepEqual(data.options, question(10).options)
    assert.equal(data.section, 'VARC')
    assert.equal(data.source.document, pack.id)
    assert.equal(data.provided_answer_key, 'D')
    assert.ok(!JSON.stringify(data).includes('traditional instrument making'))
  }
})

test('three ambiguous references remain flagged and are never supplied as a verified answer', async () => {
  assert.deepEqual(paper.filter(item => item.referenceStatus === 'needs_review').map(item => item.displayNumber), [6, 14, 16])
  for (const number of [6, 14, 16]) {
    const item = question(number)
    const data = evidence(buildTutorInstruction(item))
    assert.equal(data.answer, undefined)
    assert.equal(data.reference_status, 'needs_review')
    assert.ok(data.referenceNote.length > 50)
    assert.equal(data.provided_answer_key, item.providedAnswerKey)
    const reply = await generateText({ provider: 'mock' }, { question: item, message: 'Explain.' })
    assert.match(reply, /Source review needed/)
    assert.doesNotMatch(reply, /\*\*Answer:/)
  }
})

test('hint requests retain visible passage/options while excluding keys and answer-bearing review notes', () => {
  const normalized = normalizeQuestion({ ...pack.questions[13], mode: 'hint' })
  assert.equal(normalized.answer, undefined)
  assert.equal(normalized.providedAnswerKey, undefined)
  assert.equal(normalized.referenceNote, undefined)
  assert.equal(normalized.solution_steps, undefined)
  const data = evidence(buildTutorInstruction(question(14), { mode: 'hint' }))
  assert.ok(data.options.length === 4)
  assert.equal(data.answer, undefined)
  assert.equal(data.provided_answer_key, undefined)
  assert.equal(data.referenceNote, undefined)
  assert.equal(data.solution_steps, undefined)
})

test('paper metadata rejects oversized passages, duplicate options and arbitrary source destinations', () => {
  const base = pack.questions[0]
  for (const extra of [
    { context: 'x'.repeat(20001) }, { source_document_id: 'https://other.invalid/private' }, { bank_id: 123 },
    { source_pages: [0] }, { section: 'unknown' }, { options: [{ label: 'A', text: 'one' }, { label: 'A', text: 'two' }] },
    { answer_key: { trusted: true } },
  ]) assert.throws(() => normalizeQuestion({ ...base, ...extra }), TypeError)
})
