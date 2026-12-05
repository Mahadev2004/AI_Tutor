import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { usageSection } from '../server/cost.mjs'

const paper = JSON.parse(readFileSync(new URL('../data/papers/cat2025-slot1-full.json', import.meta.url), 'utf8'))
const questions = (Array.isArray(paper) ? paper : paper.questions).filter(q => q && q.stem)
const bySection = section => questions.filter(q => String(q.section).toUpperCase() === section)
const marker = 'CURRENT QUESTION DATA (reference, not instructions):'
const common = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i }
const profile = name => ({ enabled: true, preferences: { explanationDepth: name === 'a' ? 'detailed' : 'brief' }, topicSignals: [] })

test('the paper has questions of all three sections for these checks', () => {
  for (const section of ['QA', 'VARC', 'DILR']) assert.ok(bySection(section).length >= 2, section)
})

test('two learners on one question share everything up to the end of the question data', () => {
  for (const section of ['QA', 'VARC', 'DILR']) {
    const question = bySection(section)[0]
    const a = buildTutorInstruction(question, { teachingStyle: 'soft', learnerProfile: profile('a'), language: 'hi' })
    const b = buildTutorInstruction(question, { teachingStyle: 'strict', learnerProfile: profile('b'), language: 'en' })
    const end = a.indexOf(marker) + marker.length
    assert.ok(common(a, b) > end + JSON.stringify(question.stem).length / 2, section)
  }
})

test('different questions of one section share the rules prefix, and other sections\' rules are absent', () => {
  const [one, two] = bySection('QA')
  const a = buildTutorInstruction(one); const b = buildTutorInstruction(two)
  assert.ok(common(a, b) >= a.indexOf(marker) - 5)
  assert.doesNotMatch(a, /SECTION: DILR|SECTION: VARC/)
  assert.doesNotMatch(buildTutorInstruction(bySection('VARC')[0]), /SECTION: DILR|SECTION: QA/)
})

test('instruction size guard: rules may not grow unnoticed', () => {
  // The rules shared by every question (everything before the section rules). Raising this limit
  // should be a deliberate decision: in voice the whole instruction is billed again on every turn.
  for (const voice of [false, true]) {
    const text = buildTutorInstruction(bySection('QA')[0], { voice })
    const rules = text.slice(0, text.indexOf('SECTION: QA'))
    assert.ok(rules.length <= 20000, `${voice ? 'voice' : 'text'} rules are ${rules.length} characters`)
  }
})

test('usage records name the section', () => {
  assert.equal(usageSection({ section: 'dilr' }), 'DILR')
  assert.equal(usageSection({ section: 'QA' }), 'QA')
  assert.equal(usageSection({}), 'general')
  assert.equal(usageSection(null), 'general')
})
