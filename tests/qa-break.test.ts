import test from 'node:test'
import assert from 'node:assert/strict'
import sample from '../src/data/qa-break/sample.json' with { type: 'json' }
import { partBeats, partPieces, piecesAt, speakable, texToWords, type QaQuestion } from '../src/lib/qa-break/narration'
import { layDrawing } from '../src/lib/qa-break/drawing-layout'

const questions = sample.questions as unknown as QaQuestion[]
const triangle = questions.find(q => q.id === 'cat-2017-slot1#50')!

test('the sample is small, has answers, parts and drawings that lay out', () => {
  assert.ok(questions.length > 0 && questions.length <= 15, 'only a sample of the unreleased content')
  for (const q of questions) {
    assert.ok(q.answer, q.id)
    if (q.type === 'MCQ') assert.ok(q.options.some(option => option.id === q.answer), q.id)
    assert.ok(q.breakdown.parts.length >= 2, q.id)
    assert.ok(layDrawing(q.drawing).pieces.length > 0, q.id)
  }
})

test('maths is read out in words', () => {
  assert.equal(texToWords('\\frac{500}{\\sqrt{3}}'), '500 over square root of 3')
  assert.equal(speakable('The area is $250\\sqrt{3}$ sq ft.'), 'The area is 250 square root of 3 sq ft.')
})

test('a part draws in its own facts with its line, and the working lines with its explanation', () => {
  const a = partPieces(triangle.drawing, triangle.breakdown.parts, 'a')
  assert.ok(a.given.length > 0 && a.added.length === 0)
  const b = partPieces(triangle.drawing, triangle.breakdown.parts, 'b')
  // Triangle ABC belongs to parts a and b: part a brought it, so part b keeps it on as context.
  assert.ok(b.given.every(piece => !piece.parts?.includes('a')))
  assert.ok(b.added.length > 0 && b.added.every(piece => piece.added))
  const beats = partBeats(triangle, 'b')
  assert.equal(beats[0].caption, triangle.breakdown.parts[1].say)
  // Formula names are card titles, so they follow a colon.
  assert.equal(beats[1].say, 'The idea this part needs: A triangle cut at the centroid.')
  assert.equal(partBeats(triangle, 'a')[1].say, "The idea this part needs: Heron's formula.")
  assert.equal(beats.at(-1)!.flash, true)
  assert.deepEqual(beats.at(-1)!.reveal, b.added)
  assert.equal(partBeats(triangle, 'nope').length, 0)
})

test('pieces appear in order as the line is said', () => {
  const beat = partBeats(triangle, 'a')[0]
  assert.equal(piecesAt(beat, 0).length, 1)
  assert.equal(piecesAt(beat, 0.999).length, beat.reveal.length)
  assert.equal(piecesAt(beat, 5).length, beat.reveal.length)
  assert.deepEqual(piecesAt({ caption: '', say: '', reveal: [] }, 1), [])
})

test('the page renders a question, its parts and its drawing', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: QaBreakPage } = await import('../src/components/qa-break/QaBreakPage')
  const html = renderToStaticMarkup(createElement(QaBreakPage))
  assert.match(html, /Break the question/)
  assert.match(html, /Part A/)
  assert.match(html, /<svg[^>]*viewBox="0 0 760/)
  // Before the check a part can already be picked to hear it explained; the working stays hidden.
  assert.match(html, /Did a part not make sense\?/)
  assert.match(html, /aria-pressed="false"[^>]*>Part A/)
  assert.doesNotMatch(html, /Which part felt tricky/)
})

test('before solving, a part is explained without giving its working or the answer away', () => {
  for (const question of questions) for (const part of question.breakdown.parts) {
    const before = partBeats(question, part.id, false)
    const { given } = partPieces(question.drawing, question.breakdown.parts, part.id)
    assert.equal(before[0].caption, part.say)
    assert.deepEqual(before.flatMap(beat => beat.reveal), given, `${question.id} ${part.id}: only the given facts are drawn`)
    assert.ok(!before.some(beat => beat.caption === part.why), `${question.id} ${part.id}: no "why"`)
    assert.ok(before.length >= 2 && before.at(-1)!.flash)
    if (part.nudge) assert.equal(before[1].caption, `Ask yourself: ${part.nudge}`)
    // Every formula the part names comes with the concept note's statement of it.
    assert.equal(part.concepts?.length ?? 0, part.formulas?.length ?? 0, `${question.id} ${part.id}`)
  }
  const [heron] = partBeats(triangle, 'a', false).filter(beat => beat.caption.startsWith('The idea here'))
  assert.match(heron.say, /^The idea here: Heron's formula\. Area equals square root of s\(s minus a\)/)
  const two = questions.flatMap(q => q.breakdown.parts.map(p => ({ q, p }))).find(({ p }) => (p.concepts?.length ?? 0) > 1)!
  const ideas = partBeats(two.q, two.p.id, false).filter(beat => /^(The|Another) idea here: /.test(beat.caption))
  assert.equal(ideas.length, 2)
  assert.match(ideas[1].caption, /^Another idea here: /)
  assert.match(partBeats(two.q, two.p.id)[1].say, /^The ideas this part needs: .+ and .+\.$/)
  assert.ok(partBeats(triangle, 'a', false).some(beat => beat.caption.startsWith('For example, sides 3, 4 and 5')))
})

test('maths reads aloud cleanly: fractions with degrees, choose, dots, factorial, modulus', () => {
  assert.equal(texToWords('\\frac{\\theta}{360^\\circ}'), 'theta over 360 degrees')
  assert.equal(texToWords('\\binom{n}{r} = \\frac{n(n - 1) \\cdots}{r!}'), 'n choose r equals n(n minus 1) and so on over r factorial')
  assert.equal(texToWords('|u + v| = |u| + |v|'), 'the modulus of u plus v equals the modulus of u plus the modulus of v')
  assert.equal(texToWords('a \\cdot b'), 'a times b')
})

test('the drawing gets whole colours, not this site\'s bare Tailwind channels', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: QaBreakPage } = await import('../src/components/qa-break/QaBreakPage')
  const html = renderToStaticMarkup(createElement(QaBreakPage))
  assert.match(html, /--ink:rgb\(32 32 37\)/)
  assert.match(html, /--paper:rgb\(255 255 255\)/)
})
