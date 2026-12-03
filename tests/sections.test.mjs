import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { questionKind, sectionInstruction } from '../server/sections.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { normalizeQuestion } from '../server/auth.mjs'

const paper = JSON.parse(readFileSync(new URL('../data/papers/cat2025-slot1-full.json', import.meta.url), 'utf8'))
const questions = paper.questions.map(q => normalizeQuestion({ ...q, bank_id: paper.id, source_document_id: paper.id }))

test('every question in the CAT paper gets a section-specific kind', () => {
  const kinds = {}
  for (const q of questions) kinds[questionKind(q)] = (kinds[questionKind(q)] ?? 0) + 1
  assert.equal(kinds.qa, 22)
  assert.equal(kinds.dilr_set, 22)
  assert.equal(kinds.varc_para_jumble, 4)
  assert.equal(kinds.varc_sentence_placement, 2)
  assert.equal(kinds.varc_summary, 2)
  assert.equal(kinds.varc_reading_comprehension, 16)
  assert.equal(kinds.general, undefined)
})

test('reading comprehension teaches from passage evidence and wrong-option reasons', () => {
  const rc = questions.find(q => questionKind(q) === 'varc_reading_comprehension')
  const text = sectionInstruction(rc)
  assert.match(text, /supplied text only/)
  assert.match(text, /too broad, too extreme, distorted/)
  assert.doesNotMatch(text, /show_math/)
  assert.match(sectionInstruction(rc, { voice: true }), /Do not call show_math for VARC/)
})

test('para jumbles build mandatory pairs and DILR builds a grid with cases', () => {
  const jumble = questions.find(q => questionKind(q) === 'varc_para_jumble')
  assert.match(sectionInstruction(jumble), /mandatory pairs/)
  const dilr = questions.find(q => q.section === 'DILR')
  assert.match(sectionInstruction(dilr), /grid or table/)
  assert.match(sectionInstruction(dilr), /must be true from what could be true/)
  assert.match(sectionInstruction(dilr), /Markdown table/)
  assert.match(sectionInstruction(dilr, { voice: true }), /row by row/)
})

test('hint mode keeps VARC and DILR answers hidden', () => {
  const dilr = questions.find(q => q.section === 'DILR')
  const varc = questions.find(q => q.section === 'VARC')
  assert.match(sectionInstruction(dilr, { hint: true }), /Do not fill the grid or state the answer/)
  assert.match(sectionInstruction(varc, { hint: true }), /Do not name the correct option/)
})

test('the tutor instruction includes the section rules for the current question', () => {
  const dilr = questions.find(q => q.section === 'DILR')
  assert.match(buildTutorInstruction(dilr), /SECTION: DILR/)
  const qa = questions.find(q => q.section === 'QA')
  assert.match(buildTutorInstruction(qa), /SECTION: QA/)
  assert.doesNotMatch(buildTutorInstruction({ id: 'x1', topic: 'Other', stem: 'A question' }), /SECTION:/)
})
