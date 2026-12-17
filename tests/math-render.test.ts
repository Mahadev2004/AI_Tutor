import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MathText } from '../src/components/mock-test/MathText'
import { ClyMarkdown } from '../src/components/ai-companion/ClyMarkdown'
import { loadKatex } from '../src/components/ai-companion/katex-loader'

// KaTeX is a lazily loaded chunk in the panel; load it before rendering synchronously.
await loadKatex()

const inline = (text: string, lenientMath = false) => renderToStaticMarkup(createElement(MathText, { text, lenientMath }))
const markdown = (content: string) => renderToStaticMarkup(createElement(ClyMarkdown, { content }))
const equations = (html: string) => (html.match(/class="katex"/g) ?? []).length

test('inline symbolic fractions, roots, powers, and subscripts have accessible MathML', () => {
  const html = inline(String.raw`Use \(x_1 = \frac{-b + \sqrt{b^2 - 4ac}}{2a}\).`)
  assert.equal(equations(html), 1)
  for (const tag of ['<mfrac>', '<msqrt>', '<msub>', '<msup>']) assert.ok(html.includes(tag), tag)
  assert.match(html, /<math/)
  assert.match(inline(String.raw`\(A = 4\text{ cm²}\)`), /<mtext>[^<]*cm²<\/mtext>/)
})

test('multiline bracket display and aligned equations stay in one rendered block', () => {
  const html = markdown(String.raw`Add the rates:
\[
\begin{aligned}
r &= \frac{1}{6} + \frac{1}{3} \\
  &= \frac{1}{2}
\end{aligned}
\]
The job takes two hours.`)
  assert.equal(equations(html), 1)
  assert.match(html, /class="cly-math-display"/)
  assert.match(html, /<mtable/)
  assert.match(html, /Add the rates/)
  assert.match(html, /The job takes two hours/)
})

test('dollar display delimiters can share a line with content and span lines', () => {
  const html = markdown('Before $$x = 1 +\n2$$ after.\n\n$$\\frac{1}{2}$$')
  assert.equal(equations(html), 2)
  assert.equal((html.match(/class="cly-math-display"/g) ?? []).length, 2)
})

test('bare aligned environments and explicitly tagged math fences render symbolically', () => {
  const html = markdown('\\begin{align*}\nx &= 2 \\\\\ny &= 3\n\\end{align*}\n\n```latex\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n```')
  assert.equal(equations(html), 2)
  assert.doesNotMatch(html, /cly-math-fallback/)
})

test('bold text containing math and ordered lists retain their existing structure', () => {
  const html = markdown('3. **Answer: \\(x=2\\)**\n4. Use \\(x^2\\).')
  assert.match(html, /<ol[^>]*start="3"/)
  assert.match(html, /<strong>/)
  assert.equal(equations(html), 2)
})

test('vertical bars inside a formula do not split Markdown table columns', () => {
  const html = markdown('| Quantity | Value |\n| --- | --- |\n| \\(\\left|x\\right|\\) | \\(2\\) |')
  assert.equal((html.match(/<th /g) ?? []).length, 2)
  assert.equal((html.match(/<td /g) ?? []).length, 2)
  assert.equal(equations(html), 2)
})

test('legacy whole equations render with lenientMath but spoken prose is not rewritten', () => {
  assert.equal(equations(inline('E = mc²', true)), 1)
  assert.match(inline('1/6 + 1/3 = 1/2', true), /<mfrac>/)
  assert.equal(equations(inline(String.raw`\frac{a+b}{c}=2`, true)), 1)
  for (const text of ['x squared plus two equals three', 'The answer is x = 2', 'This is 2 = 2', String.raw`\frac{1}{2} of the job`]) {
    assert.equal(equations(inline(text, true)), 0, text)
  }
  assert.equal(equations(inline('E = mc²')), 0)
})

test('prices, escaped dollars, and ordinary code stay as literal text', () => {
  const price = inline(String.raw`Prices are $5 to $10 and $5–$10; save \$2.`, true)
  assert.equal(equations(price), 0)
  assert.match(price, /Prices are \$5 to \$10/)
  assert.match(price, /save \$2/)
  const code = markdown('```js\nconst formula = "$x^2$";\n```')
  assert.equal(equations(code), 0)
  assert.match(code, /<pre/)
  assert.equal(equations(inline('`x = 2`', true)), 1)
})

test('HTML and unsafe TeX cannot introduce executable markup or links', () => {
  const html = markdown(String.raw`<img src=x onerror=alert(1)>
\(\href{javascript:alert(1)}{click}\)
\(\htmlClass{injected}{x}\)
\(\includegraphics{https://example.test/a.png}\)`)
  assert.doesNotMatch(html, /<img\b|<script\b|<a\b|class="injected"/)
  assert.match(html, /&lt;img/)
})

test('invalid and incomplete equations remain readable rather than crashing', () => {
  const incomplete = markdown('Start \\[\\frac{1}{2}\nStill streaming')
  assert.match(incomplete, /Start/)
  const invalid = inline(String.raw`\(\notarealcommand{x}\)`)
  assert.equal(equations(invalid), 0)
  assert.match(invalid, /cly-math-fallback/)
  assert.match(invalid, /notarealcommand/)
  const macro = inline(String.raw`\(\def\a{\a}\a\)`)
  assert.equal(equations(macro), 0)
  assert.match(macro, /cly-math-fallback/)
})

test('reported literal voice math call renders a symbolic fraction in saved and live replies', () => {
  const source = String.raw`The total reservations are 140.
\show_math{caption: "Calculating tickets starting before Station C", latex: "AE + BE = \frac{4}{7} \times 140 = 80"}
Since 30 tickets were booked from B to E, 50 were booked from A to E.`
  for (const html of [markdown(source), inline(source, true)]) {
    assert.equal(equations(html), 1)
    assert.match(html, /<mfrac>/)
    assert.match(html, /Calculating tickets starting before Station C/)
    assert.match(html, /50 were booked from A to E/)
    assert.doesNotMatch(html, /show_math|caption:|latex:|cly-math-fallback/)
  }
})

test('multiline function-shaped JSON retains math before Markdown splits its lines', () => {
  const content = `Before.\nshow_math({\n"caption": "Combined rates",\n"latex": "\\\\frac{1}{6}+\\\\frac{1}{3}=\\\\frac{1}{2}"\n})\nAfter.`
  const html = markdown(content)
  assert.equal(equations(html), 1)
  assert.equal((html.match(/<mfrac>/g) ?? []).length, 3)
  assert.match(html, /Before/)
  assert.match(html, /After/)
  assert.doesNotMatch(html, /show_math|cly-math-fallback/)
})

test('pending tool-shaped transcript and structured-card duplicates do not leak into the UI', () => {
  const partial = renderToStaticMarkup(createElement(ClyMarkdown, { content: String.raw`Before \show_math{latex:"x`, final: false }))
  assert.match(partial, /Before/)
  assert.doesNotMatch(partial, /show_math|latex:|could not be displayed/)
  const html = renderToStaticMarkup(createElement(ClyMarkdown, { content: 'show_math{latex:"x=1"}\nExplanation.', knownMath: [{ latex: 'x=1' }] }))
  assert.equal(equations(html), 0)
  assert.match(html, /Explanation/)
  assert.doesNotMatch(html, /show_math/)
})


test('spoken operators inside assistant Markdown become inline symbolic math', () => {
  for (const source of ['Subtract to get y minus x.', 'So x equals 5.', 'Use x squared plus y squared.', 'The answer is x = 2.']) {
    const html = markdown(source)
    assert.equal(equations(html), 1, source)
    assert.doesNotMatch(html, /cly-math-fallback/)
  }
  assert.doesNotMatch(markdown('Subtract to get y minus x.'), /y minus x/)
})

test('fragmented answer stays one complete equation without joining unrelated options', () => {
  const html = markdown('Answer:\nx\n=\n5')
  assert.equal(equations(html), 1)
  assert.equal(equations(markdown('A\nB\nC\nD')), 0)
  assert.equal(equations(markdown('1\n2\n3')), 0)
})

test('formatting preserves existing LaTeX, visual JSON, code and ordinary prose', () => {
  assert.equal(equations(markdown('Use \\(y-x\\).')), 1)
  assert.equal(equations(markdown('It is minus the fee.')), 0)
  const fence = String.fromCharCode(96).repeat(3)
  assert.equal(equations(markdown(fence+'js\nconst text = "y minus x";\n'+fence)), 0)
  assert.equal(equations(markdown('The price is $5 to $10.')), 0)
})


test('existing complete fraction equations and complex numeric expressions are not partially rewritten', () => {
  assert.equal(equations(markdown('1/6 + 1/3 = 1/2')), 1)
  assert.equal((markdown('1/6 + 1/3 = 1/2').match(/<mfrac>/g) ?? []).length, 3)
})

test('a display equation written inside brackets stays inline with its brackets', () => {
  for (const content of [String.raw`gain from bonds (\[0.06 \times B\]), not just the principal (\[B\]).`,
    'gain from bonds (\n\\[0.06 \\times B\\]\n), not just the principal.']) {
    const html = markdown(content)
    assert.equal((html.match(/<p>/g) ?? []).length, 1, content)
    assert.doesNotMatch(html, /cly-math-display/)
    assert.match(html, /bonds \(<span class="cly-math-inline"/)
  }
  // A standalone display is unchanged.
  assert.match(markdown('So\n\\[x = 5\\]\nThen.'), /cly-math-display/)
})
