import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createClyBridgeResolver, parseQuestionRequest, type ClyBridgeDependencies, type ClyQuestionRequest, type ClyResolvedQuestion } from '../integration/nextjs/question-bridge'
import { checkedTeachingMaterials, combineTeachingMaterials, ClyMaterialError, loadCheckedSiteNotes, type ClyTeachingMaterial } from '../integration/nextjs/site-materials'
import { createQuestionMaterialLoader, type ClyQaMaterialQuestion } from '../integration/nextjs/website-question-materials'

const user = { id: 'signed-in-learner' }
const locator: ClyQuestionRequest = { domain: 'QA', track: 'practice', topicSlug: 'work', questionIndex: 42 }
const material = (id: string, access: 'hint' | 'explain' = 'explain', content = 'The unit of work rate is jobs per hour.'): ClyTeachingMaterial => ({ id, title: 'Clymber work-rate notes', content, access })
function source(overrides: Partial<ClyResolvedQuestion> = {}): ClyResolvedQuestion {
  return { domain: 'QA', phase: 'REVIEW', contentUnitId: 'QA:practice:work:42', contentFingerprint: 'host-content-v1', attemptId: 'host-attempt-9',
    topic: 'Time and work', mode: 'explain', evidence: { prompt: 'A takes 6 hours and B takes 3 hours. Find the time together.', options: [{ key: 'A', text: '2 hours' }], canonicalAnswer: '2', solution: 'Add the work rates.\n\nThe rate is \\(\\frac16+\\frac13=\\frac12\\) jobs per hour.', learnerAnswer: '9', verdict: 'INCORRECT' }, ...overrides }
}
function dependencies(overrides: Partial<ClyBridgeDependencies<typeof user>> = {}): ClyBridgeDependencies<typeof user> {
  return { authorize: async () => undefined, resolveQuestion: async () => source(), ...overrides }
}

test('browser locator drops forged notes, answers and learner IDs', () => {
  assert.deepEqual(parseQuestionRequest({ ...locator, userId: 'another-user', teaching_materials: [material('forged')], answer: '999' }), locator)
  assert.equal(parseQuestionRequest({ ...locator, questionIndex: -1 }), null)
  assert.equal(parseQuestionRequest({ domain: 'DILR', setNumber: 1 }), null)
})
test('website authorization finishes before question or notes loaders run', async () => {
  const order: string[] = []
  const resolve = createClyBridgeResolver(dependencies({
    authorize: async (actualUser, request) => { assert.equal(actualUser.id, user.id); assert.deepEqual(request, locator); order.push('authorize') },
    resolveQuestion: async () => { order.push('question'); return source() },
    loadQuestionMaterials: async () => { order.push('authored-materials'); return [material('host-hint')] },
    resolveSiteNotes: async query => { order.push('notes'); assert.equal(query.userId, user.id); assert.equal(query.contentUnitId, source().contentUnitId); return { status: 'included', materials: [material('host-notes')] } },
  }))
  const question = await resolve(user, locator)
  assert.deepEqual(order, ['authorize', 'question', 'authored-materials', 'notes'])
  assert.match(question.id, /^site-/)
  assert.equal(question.answer, '2')
  assert.match(question.stem, /Student's recorded answer:\n9/)
  assert.equal(question.teaching_materials.length, 2)
  assert.equal(question.materials_status, 'included')
  assert.equal(question.solution_steps?.length, 2)
})
test('denied learner access prevents all question/material reads', async () => {
  let reads = 0
  const resolve = createClyBridgeResolver(dependencies({ authorize: async () => { throw new Error('Denied') }, resolveQuestion: async () => { reads++; return source() }, resolveSiteNotes: async () => { reads++; return { status: 'included', materials: [] } } }))
  await assert.rejects(resolve(user, locator), /Denied/)
  assert.equal(reads, 0)
})
test('hint mode strips answer-only website notes and solution fields', async () => {
  const resolve = createClyBridgeResolver(dependencies({
    resolveQuestion: async () => source({ mode: 'hint', phase: 'PRACTICE' }),
    loadQuestionMaterials: async () => [material('answer', 'explain', 'PRIVATE ANSWER MATERIAL')],
    resolveSiteNotes: async () => ({ status: 'included', materials: [material('safe-hint', 'hint', 'Compare equal amounts of time.'), material('private-note', 'explain', 'PRIVATE SOLUTION')] }),
  }))
  const question = await resolve(user, locator)
  assert.equal(question.answer, undefined)
  assert.equal(question.solution_steps, undefined)
  assert.deepEqual(question.teaching_materials.map(item => item.id), ['safe-hint'])
  assert.doesNotMatch(JSON.stringify(question), /PRIVATE|Add the work rates/)
})
test('missing extra notes source is explicit while authored question material remains available', async () => {
  const question = await createClyBridgeResolver(dependencies({ loadQuestionMaterials: async () => [material('authored-hint')] }))(user, locator)
  assert.equal(question.materials_status, 'not_configured')
  assert.equal(question.teaching_materials[0]?.id, 'authored-hint')
})
test('required website notes fail clearly until the host source is connected', async () => {
  await assert.rejects(createClyBridgeResolver(dependencies({ requireSiteNotes: true }))(user, locator), (error: unknown) => error instanceof ClyMaterialError && error.code === 'SITE_NOTES_NOT_CONFIGURED')
})
test('connected source with no relevant notes differs from an unconfigured source', async () => {
  const question = await createClyBridgeResolver(dependencies({ resolveSiteNotes: async () => ({ status: 'question_only', materials: [] }) }))(user, locator)
  assert.equal(question.materials_status, 'question_only')
})
test('source errors do not echo database credentials or private errors', async () => {
  const resolve = createClyBridgeResolver(dependencies({ resolveSiteNotes: async () => { throw new Error('private-database-password and hidden student record') } }))
  await assert.rejects(resolve(user, locator), (error: unknown) => error instanceof ClyMaterialError && error.code === 'SITE_MATERIALS_UNAVAILABLE' && !/password|student record/.test(error.message))
})
test('edited website notes are reloaded and change the bound question context', async () => {
  let content = 'Original reviewed note.'
  const resolve = createClyBridgeResolver(dependencies({ resolveSiteNotes: async () => ({ status: 'included', materials: [material('same-source-id', 'explain', content)] }) }))
  const first = await resolve(user, locator)
  assert.equal((await resolve(user, locator)).id, first.id)
  content = 'Corrected reviewed note.'
  const corrected = await resolve(user, locator)
  assert.notEqual(corrected.id, first.id)
  assert.equal(corrected.teaching_materials[0]?.content, content)
})
test('active tests, unsupported CAT sections and figure assets stop before material loading', async () => {
  for (const current of [source({ phase: 'UNAVAILABLE' }), source({ domain: 'CAT', section: 'VARC' }), source({ domain: 'CAT', section: 'QA', phase: 'PRACTICE' }), source({ evidence: { ...source().evidence, figureAssetPath: '/figures/triangle.png' } })]) {
    let reads = 0
    const request = current.domain === 'CAT' ? { domain: 'CAT' as const, mockId: 'mock-1', questionNumber: 1 } : locator
    const resolve = createClyBridgeResolver(dependencies({ resolveQuestion: async () => current, resolveSiteNotes: async () => { reads++; return { status: 'question_only', materials: [] } } }))
    await assert.rejects(resolve(user, request))
    assert.equal(reads, 0)
  }
})
test('teaching material limits reject oversized or ambiguous context', () => {
  assert.throws(() => checkedTeachingMaterials(Array.from({ length: 7 }, (_, i) => material(String(i))), 'explain'))
  assert.throws(() => checkedTeachingMaterials([material('too-long', 'explain', 'x'.repeat(4_001))], 'explain'))
  assert.throws(() => checkedTeachingMaterials(Array.from({ length: 4 }, (_, i) => material(String(i), 'explain', 'x'.repeat(3_001))), 'explain'))
  assert.throws(() => checkedTeachingMaterials([material('same'), material('same')], 'explain'))
  assert.throws(() => checkedTeachingMaterials([{ ...material('x'), access: 'public' }], 'explain'))
  assert.throws(() => checkedTeachingMaterials([{ ...material('x'), title: 'misleading\nsource' }], 'explain'))
})
test('identical sources deduplicate, conflicting source contents are rejected', () => {
  assert.equal(combineTeachingMaterials([material('x')], [material('x')], 'explain').length, 1)
  assert.throws(() => combineTeachingMaterials([material('x')], [material('x', 'explain', 'Different version')], 'explain'))
})
test('source metadata is projected, not spread into tutor context', () => {
  const [safe] = checkedTeachingMaterials([{ ...material('x'), internalToken: 'not-for-model', ownerEmail: 'private@example.invalid' }], 'explain')
  assert.deepEqual(Object.keys(safe!).sort(), ['access', 'content', 'id', 'title'])
})
test('notes provider receives frozen question identity and cannot invent source status', async () => {
  const query = { userId: user.id, contentUnitId: 'site-question', contentFingerprint: 'v1', topic: 'Rates', mode: 'hint' as const, request: locator }
  const result = await loadCheckedSiteNotes(async value => {
    assert.ok(Object.isFrozen(value)); assert.ok(Object.isFrozen(value.request))
    return { status: 'included', materials: [material('answer-only', 'explain')] }
  }, query)
  assert.deepEqual(result, { status: 'question_only', materials: [] })
  await assert.rejects(loadCheckedSiteNotes(async () => ({ status: 'not_configured', materials: [material('bad')] }), query))
})

const catalogQuestion: ClyQaMaterialQuestion = {
  prompt: 'A takes 6 hours and B takes 3 hours. Find the time together.',
  options: [{ key: 'A', text: '2 hours' }], canonicalAnswer: '2',
  hint1: 'Compare work completed in one hour.', hint2: 'Add one-sixth and one-third.',
  hint3: 'The answer is 2 hours.', figureAssetPath: null,
}
const catalogFingerprint = createHash('sha256').update(JSON.stringify(catalogQuestion)).digest('hex')

test('real catalogue material loader reads authored hints for the exact reviewed question', async () => {
  let reads = 0
  const load = createQuestionMaterialLoader(async request => { reads++; assert.deepEqual(request, locator); return catalogQuestion })
  const result = await load(user, locator, source({ contentFingerprint: catalogFingerprint }))
  assert.equal(reads, 1)
  assert.deepEqual(result.map(item => item.content), [catalogQuestion.hint1, catalogQuestion.hint2])
  assert.ok(result.every(item => item.access === 'explain' && item.id.startsWith('clymber-')))
  assert.equal(new Set(result.map(item => item.id)).size, 2)
})
test('hint access does not read the raw catalogue or option answer explanations', async () => {
  const load = createQuestionMaterialLoader(async () => { throw new Error('Hidden catalogue must not be read') })
  const result = await load(user, locator, source({ mode: 'hint', evidence: { ...source().evidence, firstHint: 'A safe authored first hint.', optionExplanations: { A: 'HIDDEN CORRECT ANSWER' } } }))
  assert.equal(result.length, 1)
  assert.equal(result[0]?.access, 'hint')
  assert.equal(result[0]?.content, 'A safe authored first hint.')
  assert.doesNotMatch(JSON.stringify(result), /HIDDEN/)
})
test('changed or deleted catalogue question prevents stale extra hints', async () => {
  const changed = createQuestionMaterialLoader(async () => ({ ...catalogQuestion, hint2: 'Edited after context was loaded' }))
  await assert.rejects(changed(user, locator, source({ contentFingerprint: catalogFingerprint })), /question changed/)
  const deleted = createQuestionMaterialLoader(async () => null)
  await assert.rejects(deleted(user, locator, source()), /no longer available/)
})
test('CAT material loader includes only explanations for actual current options', async () => {
  const load = createQuestionMaterialLoader(async () => { throw new Error('CAT must use its authorized review evidence') })
  const result = await load(user, { domain: 'CAT', mockId: 'mock-1', questionNumber: 1 }, source({ domain: 'CAT', section: 'QA', evidence: {
    ...source().evidence, optionExplanations: { A: 'Two hours follows from adding the rates.', unrelated: 'OTHER QUESTION ANSWER' },
  } }))
  assert.equal(result.length, 1)
  assert.match(result[0]!.title, /option A/)
  assert.doesNotMatch(JSON.stringify(result), /OTHER QUESTION/)
})
