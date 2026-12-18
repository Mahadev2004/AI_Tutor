// Builds src/data/qa-break/sample.json from the client's QA Revision package (14 Dec 2026).
// Only a small sample goes on the testing site: QA Revision is the client's unreleased content.
// Run: node --import tsx scripts/qa-break-sample.mjs <path to QA-Revision-package-2026-12-14>
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.argv[2]
if (!root || !existsSync(join(root, 'qa-revision-only'))) throw new Error('Pass the QA-Revision package folder.')
const data = join(root, 'qa-revision-only/core/src/data/qa-revision')
const banks = join(root, 'clymber-web/src/data/cat-mocks')
const PER_AREA = { geometry: 6, algebra: 4, 'number-system-modern-maths': 2 }

const bankCache = new Map()
async function bank(paper) {
  if (!bankCache.has(paper)) {
    const dir = join(banks, paper)
    if (!existsSync(join(dir, 'question-bank.ts'))) bankCache.set(paper, null)
    else bankCache.set(paper, {
      questions: (await import(pathToFileURL(join(dir, 'question-bank.ts')).href)).questions,
      key: (await import(pathToFileURL(join(dir, 'answer-key.ts')).href)).answerKey,
    })
  }
  return bankCache.get(paper)
}

const picked = []
for (const [area, count] of Object.entries(PER_AREA)) {
  let taken = 0
  for (const file of readdirSync(join(data, 'drawings', area)).sort()) {
    if (taken >= count) break
    const solutionPath = join(data, 'solutions', area, file)
    if (!existsSync(solutionPath)) continue
    const solution = JSON.parse(readFileSync(solutionPath, 'utf8'))
    const parts = solution.breakdown?.parts ?? []
    if (parts.length < 2 || !parts.every(part => part.id && part.text && part.say && part.why)) continue
    const paper = await bank(solution.paperId)
    const question = paper?.questions.find(item => item.questionNumber === solution.questionNumber)
    const answer = paper?.key[solution.questionNumber]
    if (!question || !answer) continue
    picked.push({
      id: solution.id, area, subtopic: solution.subtopic, skill: solution.skillName, move: solution.move,
      type: question.questionType, prompt: question.prompt, options: question.options ?? [], answer: String(answer),
      breakdown: { ask: solution.breakdown.ask, parts },
      working: solution.note?.here ?? [], finalAnswer: solution.note?.answer ?? null,
      drawing: JSON.parse(readFileSync(join(data, 'drawings', area, file), 'utf8')),
    })
    taken += 1
  }
}
writeFileSync('src/data/qa-break/sample.json', JSON.stringify({ source: 'QA Revision package, 14 Dec 2026 (sample)', questions: picked }) + '\n')
console.log(picked.map(q => `${q.id} ${q.area} ${q.type} parts=${q.breakdown.parts.length} answer=${q.answer}`).join('\n'))
