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
    return { type: 'steps', steps: list(spec.steps, 2, 12).slice(0, 6).map(step => ({ title: text(plain(step) ? step.title : step, 60, { required: true }), ...(plain(step) && text(step.detail, 120) ? { detail: text(step.detail, 120) } : {}) })) }
  },
  number_line(spec) {
    const points = list(spec.points ?? [], 0, 8).map(point => ({ value: number(point.value), ...(label(point.label) ? { label: label(point.label) } : {}), ...(point.open ? { open: true } : {}) }))
    const ranges = list(spec.ranges ?? [], 0, 4).map(range => { const from = number(range.from); const to = number(range.to); return { from: Math.min(from, to), to: Math.max(from, to), ...(label(range.label) ? { label: label(range.label) } : {}) } })
    const values = [...points.map(point => point.value), ...ranges.flatMap(range => [range.from, range.to])]
    if (!values.length) throw new TypeError('Nothing on the line.')
    // A line that does not cover its own marks is widened rather than rejected.
    let min = spec.min === undefined || spec.min === null || spec.min === '' ? Math.min(...values) : Math.min(number(spec.min), ...values)
    let max = spec.max === undefined || spec.max === null || spec.max === '' ? Math.max(...values) : Math.max(number(spec.max), ...values)
    if (!(min < max)) { min -= 1; max += 1 }
    return { type: 'number_line', min, max, points, ranges }
  },
  venn(spec) {
    const sets = list(spec.sets, 2, 3).map(set => label(plain(set) ? set.label : set) ?? (() => { throw new TypeError('Missing set.') })())
    const key = value => (label(value) ?? '').toLowerCase()
    // Regions naming an unknown set or carrying no value are skipped, not fatal.
    const regions = list(spec.regions ?? [], 0, 8).flatMap(region => {
      if (!plain(region) || !Array.isArray(region.sets) || !region.sets.length) return []
      const members = [...new Set(region.sets.map(name => sets.findIndex(set => set.toLowerCase() === key(name))))].sort()
      const value = text(region.value ?? region.label, VISUAL_LIMITS.label)
      return members.includes(-1) || members.length > sets.length || value === undefined ? [] : [{ sets: members, value }]
    })
    return { type: 'venn', sets, regions, ...(label(spec.outside) ? { outside: label(spec.outside) } : {}) }
  },
  bar_chart(spec) {
    return { type: 'bar_chart', bars: list(spec.bars, 1, 16).slice(0, 8).map(bar => ({ label: label(bar.label) ?? '', value: number(bar.value) })), ...(label(spec.unit) ? { unit: label(spec.unit) } : {}) }
  },
  geometry(spec) {
    const raw = list(spec.points, 2, 10).map(point => ({ id: text(point.id ?? point.label, 6, { required: true }), x: number(point.x), y: number(point.y), ...(label(point.label) && label(point.label) !== text(point.id, 6) ? { label: label(point.label) } : {}) }))
    const ids = new Set(raw.map(point => point.id))
    if (ids.size !== raw.length) throw new TypeError('Duplicate point.')
    const known = id => { const value = text(id, 6, { required: true }); if (!ids.has(value)) throw new TypeError('Unknown point.'); return value }
    // Points may use any units (for example real lengths); they are fitted into the sketch box.
    const xs = raw.map(point => point.x); const ys = raw.map(point => point.y)
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    if (!(span > 0)) throw new TypeError('All points coincide.')
    // Always fitted and centred in 10-90, so every sketch has the same size whatever units were used.
    const scale = 80 / span
    const left = Math.min(...xs); const top = Math.min(...ys)
    const offsetX = 10 + (80 - (Math.max(...xs) - left) * scale) / 2
    const offsetY = 10 + (80 - (Math.max(...ys) - top) * scale) / 2
    const round = value => Math.round(value * 10) / 10
    const points = raw.map(point => ({ ...point, x: round(offsetX + (point.x - left) * scale), y: round(offsetY + (point.y - top) * scale) }))
    return {
      type: 'geometry', points,
      segments: list(spec.segments ?? [], 0, 15).map(segment => ({ from: known(segment.from), to: known(segment.to), ...(label(segment.label) ? { label: label(segment.label) } : {}), ...(segment.dashed ? { dashed: true } : {}) })),
      circles: list(spec.circles ?? [], 0, 3).map(circle => { const radius = round(number(circle.radius) * scale); if (radius <= 0) throw new TypeError('Invalid radius.'); return { center: known(circle.center), radius: Math.min(radius, 60), ...(label(circle.label) ? { label: label(circle.label) } : {}) } }),
    }
  },
}

/** Validates one visual for this question; returns { visual } or { reason } (a short code, never content). */
export function checkVisual(spec, question) {
  try {
    if (!plain(spec)) return { reason: 'not_object' }
    if (!VISUAL_TYPES.includes(spec.type)) return { reason: 'unknown_type' }
    const visual = NORMALIZERS[spec.type](spec, question)
    const title = caption(spec.caption)
    return { visual: title && spec.type !== 'highlight' ? { ...visual, caption: title } : visual }
  } catch (error) { return { reason: String(error?.message || 'invalid').slice(0, 60) } }
}

/** Validates one visual for this question; returns the normalized visual or null. */
export function normalizeVisual(spec, question) {
  return checkVisual(spec, question).visual ?? null
}

/** One log line per decision: type and reason only, never the learner's or model's text. */
export function logVisual(surface, outcome, { type, reason } = {}) {
  try { console.log(JSON.stringify({ event: 'cly_visual', surface, outcome, ...(VISUAL_TYPES.includes(type) ? { type } : {}), ...(reason ? { reason } : {}) })) } catch {}
}

export function visualFence(visual) {
  return '```' + VISUAL_FENCE + '\n' + JSON.stringify(visual) + '\n```'
}

/**
 * Replaces every cly-visual block in a reply with its validated form and drops invalid ones,
 * keeping at most VISUAL_LIMITS.perReply. Without a question (homepage replies) all are dropped.
 */
export function sanitizeVisuals(answer, question) {
  if (typeof answer !== 'string' || !answer.includes('```' + VISUAL_FENCE)) {
    if (question && typeof answer === 'string') logVisual('text', 'none')
    return answer
  }
  let kept = 0
  const result = answer.replace(/```cly-visual[^\n]*\n([\s\S]*?)(?:\n```|$)/g, (_, body) => {
    let spec = null
    try { spec = JSON.parse(body) } catch { spec = null }
    const checked = !question ? { reason: 'no_question' } : kept >= VISUAL_LIMITS.perReply ? { reason: 'too_many' } : spec ? checkVisual(spec, question) : { reason: 'bad_json' }
    if (!checked.visual) { logVisual('text', 'dropped', { type: spec?.type, reason: checked.reason }); return '' }
    kept += 1
    logVisual('text', 'shown', { type: checked.visual.type })
    return visualFence(checked.visual)
  })
  return result.replace(/\n{3,}/g, '\n\n').trim()
}

const SHAPES = `Shapes (JSON, double quotes, numbers as numbers):
- highlight: {"type":"highlight","target":"question|passage|option","option":"B (only for option)","quote":"exact words copied from that text, 3 to 300 characters","note":"optional short reason"}
- steps: {"type":"steps","steps":[{"title":"Given: a - 6d = 4","detail":"optional"}, ... 2 to 6 steps],"caption":"optional"}
- number_line: {"type":"number_line","min":-5,"max":10,"points":[{"value":2,"label":"x = 2","open":false}],"ranges":[{"from":2,"to":7,"label":"solution"}]}
- venn: {"type":"venn","sets":["Cricket","Football"],"regions":[{"sets":["Cricket"],"value":"12"},{"sets":["Cricket","Football"],"value":"5"}],"outside":"3"}
- bar_chart: {"type":"bar_chart","bars":[{"label":"2023","value":40}],"unit":"%"}
- geometry: {"type":"geometry","points":[{"id":"A","x":10,"y":80},{"id":"B","x":90,"y":80},{"id":"C","x":50,"y":15}],"segments":[{"from":"A","to":"B","label":"8 cm"}],"circles":[{"center":"C","radius":20}]} (any units, such as the real lengths; y grows downward; the sketch is fitted automatically)`

const WHEN = `Learners understand faster when they can see what you mean, so in explanation mode use visuals as follows (at most two per reply):
- Full or step-by-step solution: include one steps visual with the 2 to 6 main steps.
- Geometry or mensuration (triangle, circle, polygon, quadrilateral, coordinates): start with a geometry sketch of the figure, with the given lengths or angles as labels.
- Sets or overlapping groups: venn. Inequalities, ranges, modulus or positions on a line: number_line. A few quantities from data to compare: bar_chart.
- When the point depends on particular words of the question, passage or an option (a condition in the stem, an RC line, a DILR clue, why an option fails): highlight those exact words, copied character for character.
- Whenever the learner asks for a visual, figure, diagram or sketch, give one.
Skip visuals only for a short reply that does not need one, such as a one-line clarification. Do not describe the visual's data in words; explain what it shows. In hint mode, a visual may point to where to look but must not show the answer or later steps.`

/** Prompt rules for visuals; text replies embed blocks, voice calls show_visual. */
export function visualInstruction({ voice = false } = {}) {
  return voice
    ? `VISUALS:\n${WHEN}\nTo show one, call show_visual as a real function call with "type" and that type's fields. Call it before you speak the part it illustrates. Never speak or write the function name, its arguments or JSON. Keep talking naturally while it is shown; if it reports an error, carry on without it.\n${VOICE_FIELDS}`
    : `VISUALS:\n${WHEN}\nTo add one, put a fenced block in the answer string on its own lines: three backticks followed by ${VISUAL_FENCE}, a newline, one JSON object, a newline and three closing backticks. Escape it correctly inside the JSON answer.\n${SHAPES}`
}

const VOICE_FIELDS = `show_visual fields by type:
- highlight: target ("question", "passage" or "option"), option (letter, only for an option), quote (exact words from that text), note (optional).
- steps: steps (2 to 6 short strings).
- number_line: points (each value and label), ranges (each from, to, label), optional min and max.
- venn: sets (2 or 3 names), regions (each sets: the names it belongs to, and value), outside (optional).
- bar_chart: bars (each label and value), unit (optional).
- geometry: points (each id, x, y; real lengths are fine, the sketch is fitted automatically; y grows downward), segments (each from, to, label), circles (each center, radius, label).
Every type may have a short caption.`

const STRING = { type: 'STRING' }
const NUMBER = { type: 'NUMBER' }
const array = items => ({ type: 'ARRAY', items })
const object = properties => ({ type: 'OBJECT', properties })

export const SHOW_VISUAL_DECLARATION = Object.freeze({
  name: 'show_visual',
  description: 'Display a simple visual in the Cly conversation while you explain: a highlight of the exact words in the question, passage or an option, a step flow, a number line, a Venn diagram, a small bar chart or a geometry sketch. Invoke as a real function call; never say its arguments or the tool name aloud.',
  behavior: 'BLOCKING',
  parameters: {
    type: 'OBJECT',
    properties: {
      type: { type: 'STRING', enum: [...VISUAL_TYPES] },
      caption: STRING,
      target: { type: 'STRING', enum: ['question', 'passage', 'option'] },
      option: STRING, quote: STRING, note: STRING,
      steps: array(STRING),
      min: NUMBER, max: NUMBER,
      points: array(object({ id: STRING, label: STRING, value: NUMBER, x: NUMBER, y: NUMBER })),
      ranges: array(object({ from: NUMBER, to: NUMBER, label: STRING })),
      sets: array(STRING),
      regions: array(object({ sets: array(STRING), value: STRING })),
      outside: STRING,
      bars: array(object({ label: STRING, value: NUMBER })),
      unit: STRING,
      segments: array(object({ from: STRING, to: STRING, label: STRING })),
      circles: array(object({ center: STRING, radius: NUMBER, label: STRING })),
    },
    required: ['type'],
  },
})

/** Keys show_visual accepts: the typed fields, or the 1.9.0 single JSON string. */
export const SHOW_VISUAL_KEYS = Object.freeze([...Object.keys(SHOW_VISUAL_DECLARATION.parameters.properties), 'visual'])
