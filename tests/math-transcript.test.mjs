import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMathTranscript as normalize } from '../src/lib/math-transcript.mjs';
// The server registers KaTeX for checking recovered equations; these tests run as the server does.
import '../server/math.mjs';

const screenshotCall = String.raw`\show_math{caption: "Calculating tickets starting before Station C", latex: "AE + BE = \frac{4}{7} \times 140 = 80"}`;

test('recovers the exact reported train-reservation equation without changing numbers or surrounding prose', () => {
  const source = `The total reservations must be 140.\n${screenshotCall}\nSince 30 tickets were booked from B to E, 50 were booked from A to E.`;
  const result = normalize(source);
  assert.match(result, /The total reservations must be 140/);
  assert.match(result, /Calculating tickets starting before Station C/);
  assert.ok(result.includes(String.raw`\[AE + BE = \frac{4}{7} \times 140 = 80\]`));
  assert.match(result, /Since 30 tickets were booked from B to E, 50 were booked from A to E/);
  assert.doesNotMatch(result, /show_math|caption:|latex:|[\x0c\t]/);
  assert.equal(normalize(result), result);
});

test('recovers JSON-escaped, raw TeX, quoted keys and named arguments consistently', () => {
  const latex = String.raw`\frac{a+\sqrt{b}}{c}=2`;
  const expected = `\n\\[${latex}\\]\n`;
  assert.equal(normalize(`show_math(${JSON.stringify({ latex })})`), expected);
  assert.equal(normalize(`show_math{'latex': '${latex}'}`), expected);
  assert.equal(normalize(`show_math(latex="${latex}")`), expected);
  // Even valid JSON syntax with raw single slashes must not decode \f or \t.
  assert.equal(normalize(String.raw`show_math({"latex":"\frac{1}{2} \times 4 = 2"})`), '\n\\[\\frac{1}{2} \\times 4 = 2\\]\n');
  const percent = String.raw`p=40\%`;
  assert.equal(normalize(`show_math(${JSON.stringify({ latex: percent })})`), `\n\\[${percent}\\]\n`);
});

test('preserves nested TeX braces, row separators, quoted captions and Hindi', () => {
  const latex = String.raw`\begin{aligned} A &= \frac{1}{2} \\ B &= \text{time (s)} \end{aligned}`;
  for (const source of [`show_math{latex:"${latex}", caption:"Student's working"}`, `show_math(${JSON.stringify({ latex, caption: 'पहला चरण' })})`]) {
    const result = normalize(source);
    assert.ok(result.includes(latex));
    assert.doesNotMatch(result, /could not be displayed|show_math/);
  }
});

test('holds the leaked wrapper at every streaming split and releases only the complete equation', () => {
  for (let end = 1; end < screenshotCall.length; end += 1) {
    const result = normalize(`Before. ${screenshotCall.slice(0, end)}`, { final: false });
    assert.equal(result, 'Before. ', `split ${end}`);
  }
  assert.ok(normalize(`Before. ${screenshotCall}`, { final: false }).includes(String.raw`\frac{4}{7}`));
  for (const partial of [String.raw`\show_ma`, String.raw`\show_`, String.raw`\show_math{latex:"x=1"`]) {
    const result = normalize(`Before. ${partial}`);
    assert.match(result, /^Before\. Equation could not be displayed/);
    assert.doesNotMatch(result, /show_math|show_ma|show_/);
  }
});

test('known structured cards suppress only leaked copies, including cancelled signatures beyond four', () => {
  const source = `${screenshotCall}\nKeep this ordinary equation: \\(x=1\\).`;
  const knownMath = [{ latex: String.raw`AE + BE = \frac{4}{7} \times 140 = 80` }];
  assert.equal(normalize(source, { knownMath }), '\nKeep this ordinary equation: \\(x=1\\).');
  assert.equal(normalize('show_math{latex:"x=5"}', { knownMath: [1, 2, 3, 4, 5].map(x => ({ latex: `x=${x}` })) }), '');
});

test('ordinary prose, mentions, currency and programming examples remain unchanged', () => {
  for (const source of ['The price is $5 to $10.', 'Use show_math as a function name.', 'show_math', 'We show the work.', 's', '`show_math`', '```js\nconst x = show_math({latex: "x=1"});\n```', String.raw`\[\frac{1}{2}=0.5\]`]) {
    assert.equal(normalize(source), source);
  }
});

test('exact code-wrapped leaks recover while incomplete code-wrapped leaks stay hidden during streaming', () => {
  for (const source of [`\`${screenshotCall}\``, `\`\`\`json\n${screenshotCall}\n\`\`\``]) {
    assert.ok(normalize(source).includes(String.raw`\frac{4}{7}`));
    assert.doesNotMatch(normalize(source), /show_math|caption:|latex:/);
  }
  for (const source of ['`show_math{latex:"x=1"}', '```json\nshow_math({latex:"x=1"})', '`\\show_ma']) {
    assert.equal(normalize(source, { final: false }), '');
    assert.doesNotMatch(normalize(source), /show_math|show_ma|latex:/);
  }
  assert.equal(normalize('```js\nconst value = 1', { final: false }), '```js\nconst value = 1');
});

test('rejects executable, unsafe, malformed, unknown and duplicate arguments without exposing protocol', () => {
  for (const source of [
    String.raw`show_math{latex:process.exit()}`,
    String.raw`show_math{latex:"\href{javascript:alert(1)}{click}"}`,
    String.raw`show_math{latex:"\def\a{\a}\a"}`,
    String.raw`show_math{latex:"\htmlClass{injected}{x}"}`,
    String.raw`show_math{latex:"\unknown{x}"}`,
    String.raw`show_math{latex:"x=1", extra:"secret"}`,
    String.raw`show_math{latex:"x=1", latex:"x=2"}`,
    String.raw`show_math{caption:"missing equation"}`,
    `show_math{latex:"${'x'.repeat(2001)}"}`,
    `show_math{latex:"x=1",caption:"${'a'.repeat(161)}"}`,
    `show_math{latex:"${'x'.repeat(9000)}"}`,
  ]) {
    const result = normalize(source);
    assert.match(result, /Equation could not be displayed/, source.slice(0, 80));
    assert.doesNotMatch(result, /show_math|latex:|secret|process\.exit|href|htmlClass/);
  }
});

test('limits recovered equations including known cards and drops markup in captions', () => {
  const source = [1, 2, 3, 4, 5].map(x => `show_math{latex:"x=${x}"}`).join('\n');
  assert.equal((normalize(source).match(/\\\[/g) ?? []).length, 4);
  assert.equal((normalize(source, { knownMath: [{ latex: 'y=2' }] }).match(/\\\[/g) ?? []).length, 3);
  const result = normalize('show_math{latex:"x=1", caption:"<script>alert(1)</script>"}');
  assert.equal(result, '\n\\[x=1\\]\n');
});

import { repairEscapedBreaks } from '../src/lib/math-transcript.mjs'
test('escaped line breaks are repaired without touching LaTeX commands or code', () => {
  assert.equal(repairEscapedBreaks(String.raw`\[x + y = 10\]\n\nSo \(x = 3\).`), '\\[x + y = 10\\]\n\nSo \\(x = 3\\).')
  assert.equal(repairEscapedBreaks(String.raw`One\r\nTwo\nThree`), 'One\nTwo\nThree')
  for (const kept of [String.raw`\(a \neq b\)`, String.raw`\(\nabla f\)`, String.raw`\(\nu\)`, String.raw`\(x \notin A\)`, String.raw`\[a \\ b\]`])
    assert.equal(repairEscapedBreaks(kept), kept)
  // Inside a display equation a stray break is whitespace, so the expression still parses.
  assert.equal(repairEscapedBreaks(String.raw`\[x = 1 \n+ 2\]`), '\\[x = 1  + 2\\]')
  assert.equal(repairEscapedBreaks(String.raw`\begin{aligned}a&=1\n b&=2\end{aligned}\nNext`), '\\begin{aligned}a&=1  b&=2\\end{aligned}\nNext')
  // Visual JSON inside a fence keeps its own escapes.
  const fence = '```cly-visual\n{"label":"a\\nb"}\n```'
  assert.equal(repairEscapedBreaks(fence + '\\nAfter'), fence + '\nAfter')
  assert.equal(repairEscapedBreaks('plain text'), 'plain text')
  // Commands missing from any list are still kept inside math, and $...$ spans are math too.
  for (const kept of [String.raw`\(a \ncong b\)`, String.raw`\(A \nsubset B\)`, String.raw`$A \nsupset B$`, String.raw`\newcommand`])
    assert.equal(repairEscapedBreaks(kept), kept)
  assert.equal(repairEscapedBreaks(String.raw`$x = 1\n+ 2$ then`), '$x = 1 + 2$ then')
  assert.equal(repairEscapedBreaks(String.raw`Price $5\nand $10`), 'Price $5\nand $10')
})
