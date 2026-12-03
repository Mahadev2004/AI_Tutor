/**
 * Visual explanations (Cly 1.9.0).
 *
 * The model describes a visual as data, never as code: a small JSON object of one of six types.
 * The server validates every object against fixed limits and, for highlights, against the
 * current question's own text, then stores it in the reply as a ```cly-visual fenced block that
 * the panel draws. Anything invalid is dropped, so a bad visual can never break a reply.
 */
export const VISUAL_FENCE = 'cly-visual'
export const VISUAL_LIMITS = Object.freeze({ perReply: 3, label: 48, caption: 160, quote: 300, context: 80 })
export const VISUAL_TYPES = Object.freeze(['highlight', 'steps', 'number_line', 'venn', 'bar_chart', 'geometry'])

const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
function text(value, max, { required = false } = {}) {
  if (value === undefined || value === null || value === '') { if (required) throw new TypeError('Missing text.'); return undefined }
  if (typeof value !== 'string' && typeof value !== 'number') throw new TypeError('Invalid text.')
  const clean = String(value).replace(CONTROL, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()
  if (!clean) { if (required) throw new TypeError('Missing text.'); return undefined }
  return clean.slice(0, max)
}
function number(value) {
  const result = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof result !== 'number' || !Number.isFinite(result) || Math.abs(result) > 1e12) throw new TypeError('Invalid number.')
  return result
}
function list(value, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new TypeError('Invalid list.')
  return value
}
const label = value => text(value, VISUAL_LIMITS.label)
const caption = value => text(value, VISUAL_LIMITS.caption)

/** The text a highlight may point into: the stem, the shared passage/data, or one option. */
function highlightSource(question, target, option) {
  if (target === 'question') return question?.stem
  if (target === 'passage') return question?.context
  if (target === 'option') return question?.options?.find(item => item?.label?.toUpperCase() === String(option || '').toUpperCase())?.text
  return undefined
}
const fold = value => value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').toLowerCase()

/** Finds `quote` in `source` ignoring case, curly quotes, dashes and spacing; returns the exact span. */
export function locateQuote(source, quote) {
  if (typeof source !== 'string' || typeof quote !== 'string') return null
  const words = fold(quote).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const escaped = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const match = new RegExp(escaped.join('\\s+')).exec(fold(source))
  return match ? { start: match.index, end: match.index + match[0].length } : null
}

function normalizeHighlight(spec, question) {
  const target = ['question', 'passage', 'option'].includes(spec.target) ? spec.target : 'question'
  const option = target === 'option' ? text(spec.option, 2, { required: true }).toUpperCase() : undefined
  const quote = text(spec.quote, VISUAL_LIMITS.quote, { required: true })
  if (quote.length < 3) throw new TypeError('Quote too short.')
  const source = highlightSource(question, target, option)
  const found = locateQuote(source, quote)
  if (!found) throw new TypeError('Quote is not in the question.')
  const before = source.slice(Math.max(0, found.start - VISUAL_LIMITS.context), found.start)
  const after = source.slice(found.end, found.end + VISUAL_LIMITS.context)
  return {
    type: 'highlight', target, ...(option ? { option } : {}),
    quote: source.slice(found.start, found.end),
    before: (found.start > VISUAL_LIMITS.context ? '…' : '') + before.replace(/\s+/g, ' ').trimStart(),
    after: after.replace(/\s+/g, ' ').trimEnd() + (found.end + VISUAL_LIMITS.context < source.length ? '…' : ''),
    ...(caption(spec.note) ? { note: caption(spec.note) } : {}),
  }
}

const NORMALIZERS = {
  highlight: normalizeHighlight,
  steps(spec) {
    return { type: 'steps', steps: list(spec.steps, 2, 6).map(step => ({ title: text(plain(step) ? step.title : step, 60, { required: true }), ...(plain(step) && text(step.detail, 120) ? { detail: text(step.detail, 120) } : {}) })) }
  },
  number_line(spec) {
    const min = number(spec.min); const max = number(spec.max)
    if (!(min < max)) throw new TypeError('Invalid range.')
    const inside = value => { const n = number(value); if (n < min || n > max) throw new TypeError('Outside the line.'); return n }
    return {
      type: 'number_line', min, max,
      points: list(spec.points ?? [], 0, 8).map(point => ({ value: inside(point.value), ...(label(point.label) ? { label: label(point.label) } : {}), ...(point.open ? { open: true } : {}) })),
      ranges: list(spec.ranges ?? [], 0, 4).map(range => { const from = inside(range.from); const to = inside(range.to); if (!(from <= to)) throw new TypeError('Invalid range.'); return { from, to, ...(label(range.label) ? { label: label(range.label) } : {}) } }),
    }
  },
  venn(spec) {
    const sets = list(spec.sets, 2, 3).map(set => label(plain(set) ? set.label : set) ?? (() => { throw new TypeError('Missing set.') })())
    const regions = list(spec.regions ?? [], 0, 8).map(region => {
      const members = [...new Set(list(region.sets, 1, sets.length).map(name => { const index = sets.indexOf(label(name)); if (index < 0) throw new TypeError('Unknown set.'); return index }))].sort()
      return { sets: members, value: text(region.value ?? region.label, VISUAL_LIMITS.label, { required: true }) }
    })
    return { type: 'venn', sets, regions, ...(label(spec.outside) ? { outside: label(spec.outside) } : {}) }
  },
  bar_chart(spec) {
    return { type: 'bar_chart', bars: list(spec.bars, 1, 8).map(bar => ({ label: label(bar.label) ?? '', value: number(bar.value) })), ...(label(spec.unit) ? { unit: label(spec.unit) } : {}) }
  },
  geometry(spec) {
    const coord = value => { const n = number(value); if (n < 0 || n > 100) throw new TypeError('Coordinate outside 0-100.'); return n }
    const points = list(spec.points, 2, 10).map(point => ({ id: text(point.id, 6, { required: true }), x: coord(point.x), y: coord(point.y), ...(label(point.label) ? { label: label(point.label) } : {}) }))
    const ids = new Set(points.map(point => point.id))
    if (ids.size !== points.length) throw new TypeError('Duplicate point.')
    const known = id => { const value = text(id, 6, { required: true }); if (!ids.has(value)) throw new TypeError('Unknown point.'); return value }
    return {
      type: 'geometry', points,
      segments: list(spec.segments ?? [], 0, 15).map(segment => ({ from: known(segment.from), to: known(segment.to), ...(label(segment.label) ? { label: label(segment.label) } : {}), ...(segment.dashed ? { dashed: true } : {}) })),
      circles: list(spec.circles ?? [], 0, 3).map(circle => { const radius = number(circle.radius); if (radius <= 0 || radius > 60) throw new TypeError('Invalid radius.'); return { center: known(circle.center), radius, ...(label(circle.label) ? { label: label(circle.label) } : {}) } }),
    }
  },
}

/** Validates one visual for this question; returns the normalized visual or null. */
export function normalizeVisual(spec, question) {
  try {
    if (!plain(spec) || !VISUAL_TYPES.includes(spec.type)) return null
    const visual = NORMALIZERS[spec.type](spec, question)
    const title = caption(spec.caption)
    return title && spec.type !== 'highlight' ? { ...visual, caption: title } : visual
  } catch { return null }
}

export function visualFence(visual) {
  return '```' + VISUAL_FENCE + '\n' + JSON.stringify(visual) + '\n```'
}

/**
 * Replaces every cly-visual block in a reply with its validated form and drops invalid ones,
 * keeping at most VISUAL_LIMITS.perReply. Without a question (homepage replies) all are dropped.
 */
export function sanitizeVisuals(answer, question) {
  if (typeof answer !== 'string' || !answer.includes('```' + VISUAL_FENCE)) return answer
  let kept = 0
  const result = answer.replace(/```cly-visual[^\n]*\n([\s\S]*?)(?:\n```|$)/g, (_, body) => {
    let visual = null
    try { visual = question && kept < VISUAL_LIMITS.perReply ? normalizeVisual(JSON.parse(body), question) : null } catch { visual = null }
    if (!visual) return ''
    kept += 1
    return visualFence(visual)
  })
  return result.replace(/\n{3,}/g, '\n\n').trim()
}

const SHAPES = `Shapes (JSON, double quotes, numbers as numbers):
- highlight: {"type":"highlight","target":"question|passage|option","option":"B (only for option)","quote":"exact words copied from that text, 3 to 300 characters","note":"optional short reason"}
- steps: {"type":"steps","steps":[{"title":"Given: a - 6d = 4","detail":"optional"}, ... 2 to 6 steps],"caption":"optional"}
- number_line: {"type":"number_line","min":-5,"max":10,"points":[{"value":2,"label":"x = 2","open":false}],"ranges":[{"from":2,"to":7,"label":"solution"}]}
- venn: {"type":"venn","sets":["Cricket","Football"],"regions":[{"sets":["Cricket"],"value":"12"},{"sets":["Cricket","Football"],"value":"5"}],"outside":"3"}
- bar_chart: {"type":"bar_chart","bars":[{"label":"2023","value":40}],"unit":"%"}
- geometry: {"type":"geometry","points":[{"id":"A","x":10,"y":80},{"id":"B","x":90,"y":80},{"id":"C","x":50,"y":15}],"segments":[{"from":"A","to":"B","label":"8 cm"}],"circles":[{"center":"C","radius":20}]} (coordinates 0 to 100, y grows downward; a sketch, not to scale)`

const WHEN = 'Use a visual only when it makes this explanation easier to follow, at most two per reply. Use highlight to show exactly which words of the question, passage or option you are talking about; copy the words exactly. Use steps for the flow of a multi-step solution, number_line for inequalities, ranges or positions, venn for overlapping groups, bar_chart for comparing a few quantities, and geometry for a triangle, circle or other figure. Do not repeat the visual in words. In hint mode, a visual may point to where to look but must not show the answer or later steps.'

/** Prompt rules for visuals; text replies embed blocks, voice calls show_visual. */
export function visualInstruction({ voice = false } = {}) {
  return voice
    ? `VISUALS: ${WHEN} To show one, call show_visual as a real function call with one argument "visual": the JSON object as a string. Never speak or write the JSON, the function name or its arguments. Keep talking naturally while it is shown.\n${SHAPES}`
    : `VISUALS: ${WHEN} To add one, put a fenced block in the answer string on its own lines: three backticks followed by ${VISUAL_FENCE}, a newline, one JSON object, a newline and three closing backticks. Escape it correctly inside the JSON answer.\n${SHAPES}`
}

export const SHOW_VISUAL_DECLARATION = Object.freeze({
  name: 'show_visual',
  description: 'Display a simple visual in the Cly conversation while you explain: a highlight of the exact words in the question, passage or an option, a step flow, a number line, a Venn diagram, a small bar chart or a geometry sketch. Invoke as a real function call; never say the JSON or the tool name aloud.',
  behavior: 'BLOCKING',
  parameters: { type: 'OBJECT', properties: { visual: { type: 'STRING', description: 'One visual as a JSON object string. At most 2000 characters.' } }, required: ['visual'] },
})
