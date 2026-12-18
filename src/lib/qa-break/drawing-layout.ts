/**
 * Lays out a QA Revision drawing (`QuestionDrawing`, drawing-types.ts): turns
 * each piece, written in the question's units with y up, into simple shapes
 * in the 760-wide box and word boxes placed over them. The renderer draws
 * exactly this, and the checker measures exactly this, so what the checker
 * passes is what the student sees.
 *
 * Pure: no React, no DOM.
 */

import type { At, Compass, DrawingFill, DrawingPiece, Num, PathStep, QuestionDrawing } from '@/lib/qa-break/drawing-types'
import { askedPlace, type AskedPlace, type Rect, type Segment } from './asked-marker'
import { compileExpr, num } from './drawing-expr'

export const DRAWING_WIDTH = 760
/** How far another part's pieces fade: there to see, not to read first. */
export const FADED = 0.18

export type Vec = [number, number]

/** Seen from a little above: the round faces of solids are ellipses `tilt` times as tall as wide. */
export const DEFAULT_TILT = 0.26
/** A cuboid's depth runs back at this angle, drawn at this share of its length (a cabinet view). */
export const DEPTH_ANGLE = (35 * Math.PI) / 180
export const DEPTH_SHARE = 0.55

// ---------------------------------------------------------------------------
// The box
// ---------------------------------------------------------------------------

export interface Mapper {
    width: number
    height: number
    /** Box pixels per unit of the question (the smaller of the two ways when the scale is free). */
    scale: number
    scaleX: number
    scaleY: number
    frame: { x0: number; x1: number; y0: number; y1: number }
    /** A place in the question's units to the box, y down. */
    px: (p: Vec) => Vec
    /** A place, by name or as [x, y], in the question's units. */
    at: (place: At) => Vec
    /** Every named point, the drawing's own and its solids' corners. */
    points: Map<string, Vec>
}

/** The corners a named solid gives the drawing (`<name>.bl` and so on; see drawing-types.ts). */
export function solidPoints(piece: DrawingPiece, at: (place: At) => Vec): Array<[string, Vec]> {
    if (!('name' in piece) || !piece.name) return []
    const n = piece.name
    if (piece.kind === 'cylinder' || piece.kind === 'cone') {
        const [bx, by] = at(piece.base)
        const r = num(piece.radius)
        const h = num(piece.height)
        const out: Array<[string, Vec]> = [
            [`${n}.b`, [bx, by]],
            [`${n}.bl`, [bx - r, by]],
            [`${n}.br`, [bx + r, by]],
        ]
        if (piece.kind === 'cone') return [...out, [`${n}.apex`, [bx, by + h]]]
        return [...out, [`${n}.t`, [bx, by + h]], [`${n}.tl`, [bx - r, by + h]], [`${n}.tr`, [bx + r, by + h]]]
    }
    if (piece.kind === 'cuboid') {
        const [cx, cy] = at(piece.corner)
        const w = num(piece.width)
        const h = num(piece.height)
        const d = num(piece.depth) * DEPTH_SHARE
        const back: Vec = [d * Math.cos(DEPTH_ANGLE), d * Math.sin(DEPTH_ANGLE)]
        const front: Array<[string, Vec]> = [
            ['A', [cx, cy]],
            ['B', [cx + w, cy]],
            ['C', [cx + w, cy + h]],
            ['D', [cx, cy + h]],
        ]
        return [
            ...front.map(([k, p]): [string, Vec] => [`${n}.${k}`, p]),
            ...front.map(([k, p]): [string, Vec] => [`${n}.${k}2`, [p[0] + back[0], p[1] + back[1]]]),
        ]
    }
    return []
}

export function mapperFor(drawing: QuestionDrawing): Mapper {
    const x0 = num(drawing.frame.x[0])
    const x1 = num(drawing.frame.x[1])
    const y0 = num(drawing.frame.y[0])
    const y1 = num(drawing.frame.y[1])
    const width = DRAWING_WIDTH
    const height = drawing.height
    const free = drawing.scale === 'free'
    const scale = Math.min(width / (x1 - x0), height / (y1 - y0))
    // One scale both ways, the frame centred in the box; or, free, each way filling it.
    const scaleX = free ? width / (x1 - x0) : scale
    const scaleY = free ? height / (y1 - y0) : scale
    const left = (width - scaleX * (x1 - x0)) / 2
    const top = (height - scaleY * (y1 - y0)) / 2
    const points = new Map<string, Vec>()
    for (const [name, [x, y]] of Object.entries(drawing.points)) points.set(name, [num(x), num(y)])
    const at = (place: At): Vec => {
        if (typeof place === 'string') {
            const found = points.get(place)
            if (!found) throw new Error(`no point named "${place}"`)
            return found
        }
        return [num(place[0]), num(place[1])]
    }
    for (const piece of drawing.pieces) {
        for (const [name, p] of solidPoints(piece, at)) {
            if (points.has(name)) throw new Error(`the point "${name}" is named twice`)
            points.set(name, p)
        }
    }
    return {
        width,
        height,
        scale,
        scaleX,
        scaleY,
        frame: { x0, x1, y0, y1 },
        px: ([x, y]) => [left + (x - x0) * scaleX, top + (y1 - y) * scaleY],
        at,
        points,
    }
}

// ---------------------------------------------------------------------------
// What a piece becomes
// ---------------------------------------------------------------------------

/**
 * How a line is drawn. `added` is the working's dashed line; `added-mark` the
 * working's right-angle squares and angle arcs, solid because dashes would
 * break so short a mark apart. `goal-band` is the yellow under a line the
 * question asks about.
 */
export type StrokeKind =
    | 'main'
    | 'thin'
    | 'added'
    | 'added-mark'
    | 'hidden'
    | 'axis'
    | 'grid'
    | 'pointer'
    | 'guide'
    | 'range'
    | 'goal-band'
    | 'goal-line'
export type FillKind = Exclude<DrawingFill, 'none'> | 'solid-top' | 'solid-side' | 'inside' | 'goal'

/** `after`: shown only once the student has answered (a numbered grid, say). */
export type Shape =
    | { t: 'path'; d: string; stroke: StrokeKind | null; fill: FillKind | null; after?: boolean }
    | { t: 'dot'; c: Vec; r: number; hollow?: boolean; tone?: 'ink' | 'range' }
    | { t: 'arrow'; tip: Vec; angle: number; size: number; tone: 'ink' | 'axis' | 'added' | 'range' }
    | { t: 'sphere'; c: Vec; r: number }
    /** Axis numbers and letters: plain SVG text with a paper halo, `at` its baseline. */
    | { t: 'text'; at: Vec; text: string; anchor: 'start' | 'middle' | 'end'; size: number; bold?: boolean; after?: boolean }

export type WordStyle = 'point' | 'fact' | 'name' | 'goal' | 'tick'

/** Words over the drawing, placed from an anchor in the box by a compass direction. */
export interface WordBox {
    text: string
    style: WordStyle
    anchor: Vec
    place: Compass
    gap: number
    /** The parts of the piece the words belong to, for the card colour. */
    parts: string[]
    added: boolean
    /** Estimated size and place, in box pixels (the checker's view of it). */
    size: number
    w: number
    h: number
    left: number
    top: number
}

export interface LaidPiece {
    piece: DrawingPiece
    shapes: Shape[]
    words: WordBox[]
    /** The box pixels the shapes reach, for the checker. Empty when the piece is meant to run off the edge. */
    reach: Vec[]
}

// ---------------------------------------------------------------------------
// Words: sizes, the same on the page and in the checker
// ---------------------------------------------------------------------------

/** Font sizes in box pixels. */
export const WORD_SIZE: Record<WordStyle, number> = { point: 17, fact: 14, name: 13.5, goal: 14.5, tick: 13 }
/** Pills: padding in em, so it grows with the words. */
export const PILL_PAD_X = 0.62
export const PILL_PAD_Y = 0.2
export const LINE_HEIGHT = 1.25
/** `.qa-revision-math .katex` sets maths 6% larger than the words round it. */
const MATHS_SCALE = 1.06

/** Glyph widths in em, Montserrat at weight 600 (measured in the browser, rounded up). */
function glyphEm(ch: string): number {
    if (ch === ' ') return 0.28
    if (/[il1|.,:;'!]/.test(ch)) return 0.34
    if (/[()[\]]/.test(ch)) return 0.4
    if (/[mwMW]/.test(ch)) return 0.95
    if (/[A-Z]/.test(ch)) return 0.76
    if (/[0-9]/.test(ch)) return 0.66
    if (/[=+<>−×≤≥]/.test(ch)) return 0.66
    if (ch === '?') return 0.6
    return 0.62
}

/**
 * How many em wide some words are once their maths is set: `\sqrt{3}` is a
 * root sign and a 3, `\frac{500}{3}` is as wide as its longer line.
 */
export function visibleWidthEm(text: string): number {
    let width = 0
    const plain = (s: string) => {
        for (const ch of s) width += glyphEm(ch)
    }
    const maths = (tex: string): number => {
        let w = 0
        let rest = tex
        rest = rest.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_m, a: string, b: string) => {
            w += Math.max(maths(a), maths(b)) * 0.75 + 0.25
            return ''
        })
        rest = rest.replace(/\\sqrt\{([^{}]*)\}|\\sqrt(\w)/g, (_m, a?: string, b?: string) => {
            w += 0.85 + maths(a ?? b ?? '')
            return ''
        })
        rest = rest.replace(/\\text\{([^{}]*)\}/g, (_m, a: string) => {
            for (const ch of a) w += glyphEm(ch)
            return ''
        })
        rest = rest.replace(/\^\{([^{}]*)\}|\^(\\?\w+)/g, (_m, a?: string, b?: string) => {
            w += b === '\\circ' ? 0.4 : maths(a ?? b ?? '') * 0.7
            return ''
        })
        rest = rest.replace(/\\(left|right|,|;|!|quad)/g, '')
        // A named function is its letters, set upright, then a thin space.
        rest = rest.replace(/\\(sin|cos|tan|cot|sec|csc|log|ln|exp|max|min|gcd|lcm)\b/g, (_m, name: string) => {
            for (const ch of name) w += glyphEm(ch)
            w += 0.17
            return ''
        })
        rest = rest.replace(/\\(pi|alpha|beta|theta|angle|triangle|times|cdot|le|ge|neq|circ)\b/g, '#')
        rest = rest.replace(/\\[a-zA-Z]+/g, '#')
        rest = rest.replace(/[{}]/g, '')
        // TeX drops spaces in maths but sets relations and operators with room round them.
        rest = rest.replace(/\s+/g, '')
        for (const ch of rest) {
            if (/[=<>]/.test(ch)) w += 0.66 + 0.56
            // A ratio's colon is a relation too: room on both sides (EB : CG).
            else if (ch === ':') w += 0.34 + 0.56
            else if (/[+\-]/.test(ch)) w += 0.66 + 0.44
            else if (ch === '|') w += 0.3
            else if (ch === ',') w += 0.45
            else w += ch === '#' ? 0.7 : glyphEm(ch)
        }
        return w
    }
    const pieces = text.split('$')
    pieces.forEach((piece, i) => {
        if (i % 2 === 1) width += maths(piece) * MATHS_SCALE
        else plain(piece)
    })
    return width
}

function hasFraction(text: string): boolean {
    return /\\[dt]?frac/.test(text)
}

export function wordSize(text: string, style: WordStyle): { size: number; w: number; h: number } {
    const size = WORD_SIZE[style]
    // A stacked fraction makes the line about twice as tall.
    const lines = hasFraction(text) ? (/\\dfrac/.test(text) ? 2.5 : 2.05) : wordLineHeight(text)
    const pill = style === 'fact' || style === 'goal'
    const border = style === 'goal' ? 3 : pill ? 2 : 0
    const w = (visibleWidthEm(text) + (pill ? PILL_PAD_X * 2 : 0.1)) * size + border
    const h = (lines + (pill ? PILL_PAD_Y * 2 : 0)) * size + border
    return { size, w, h }
}

/** A root's bar or a power rises above the letters: such words get a taller line, so the bar
 *  stays inside its pill. The page sets the same line height. */
export function wordLineHeight(text: string): number {
    return !hasFraction(text) && /\\sqrt|\^/.test(text) ? 1.55 : LINE_HEIGHT
}

/** Where a box of size w x h sits from its anchor: the same sums as the page's CSS. */
export function placeBox(anchor: Vec, place: Compass, gap: number, w: number, h: number): { left: number; top: number } {
    const [x, y] = anchor
    const d = place.length === 2 ? gap * Math.SQRT1_2 : gap
    const dx = place.includes('e') ? d : place.includes('w') ? -d : 0
    const dy = place.includes('s') ? d : place.startsWith('n') ? -d : 0
    const left = place.includes('e') ? x + dx : place.includes('w') ? x + dx - w : x - w / 2
    const top = place.includes('s') ? y + dy : place.startsWith('n') ? y + dy - h : y - h / 2
    return { left, top }
}

/** The compass point nearest a direction in the box (y down). */
export function compassOf(direction: Vec): Compass {
    const angle = Math.atan2(direction[1], direction[0])
    const order: Compass[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne']
    const index = Math.round(angle / (Math.PI / 4))
    return order[((index % 8) + 8) % 8]
}

/** The box an SVG text shape (axis numbers, axis letters) covers, from its baseline. */
export function textBoxOf(shape: Extract<Shape, { t: 'text' }>): { left: number; top: number; w: number; h: number } {
    let w = 0
    for (const ch of shape.text) w += glyphEm(ch) * shape.size
    const left = shape.anchor === 'start' ? shape.at[0] : shape.anchor === 'end' ? shape.at[0] - w : shape.at[0] - w / 2
    return { left, top: shape.at[1] - shape.size * 0.8, w, h: shape.size }
}

function words(text: string, style: WordStyle, anchor: Vec, place: Compass, gap: number, piece: DrawingPiece): WordBox {
    const { size, w, h } = wordSize(text, style)
    const { left, top } = placeBox(anchor, place, gap, w, h)
    return { text, style, anchor, place, gap, parts: piece.parts ?? [], added: Boolean(piece.added), size, w, h, left, top }
}

function labelStyle(piece: DrawingPiece, fallback: WordStyle): WordStyle {
    return piece.goal ? 'goal' : fallback
}

// ---------------------------------------------------------------------------
// Geometry helpers, in box pixels
// ---------------------------------------------------------------------------

const f = (v: number) => (Math.round(v * 100) / 100).toString()
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]]
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k]
const len = (a: Vec) => Math.hypot(a[0], a[1])
const unit = (a: Vec): Vec => {
    const l = len(a) || 1
    return [a[0] / l, a[1] / l]
}

function pathOf(points: Vec[], closed = false): string {
    return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p[0])} ${f(p[1])}`).join(' ') + (closed ? ' Z' : '')
}

/** Points round a level ellipse in the question's units, from angle a to b (radians, anticlockwise when b > a). */
function ellipsePoints(c: Vec, rx: number, ry: number, a: number, b: number, steps = 48): Vec[] {
    const out: Vec[] = []
    for (let i = 0; i <= steps; i++) {
        const t = a + ((b - a) * i) / steps
        out.push([c[0] + rx * Math.cos(t), c[1] + ry * Math.sin(t)])
    }
    return out
}

/** Clips the whole line through p and q to the frame, in the question's units. */
function clipLine(p: Vec, q: Vec, m: Mapper): [Vec, Vec] | null {
    const { x0, x1, y0, y1 } = m.frame
    const d = sub(q, p)
    let t0 = -Infinity
    let t1 = Infinity
    const edges: Array<[number, number, number, number]> = [
        [d[0], p[0], x0, x1],
        [d[1], p[1], y0, y1],
    ]
    for (const [dv, pv, lo, hi] of edges) {
        if (Math.abs(dv) < 1e-12) {
            if (pv < lo || pv > hi) return null
            continue
        }
        const a = (lo - pv) / dv
        const b = (hi - pv) / dv
        t0 = Math.max(t0, Math.min(a, b))
        t1 = Math.min(t1, Math.max(a, b))
    }
    if (t0 > t1) return null
    return [add(p, mul(d, t0)), add(p, mul(d, t1))]
}

/** Where the line from inside a box out to `target` leaves the box, then `extra` px further. */
function leaveBox(box: { left: number; top: number; w: number; h: number }, target: Vec, extra = 3): Vec {
    const c: Vec = [box.left + box.w / 2, box.top + box.h / 2]
    const d = sub(target, c)
    const tx = Math.abs(d[0]) < 1e-9 ? Infinity : box.w / 2 / Math.abs(d[0])
    const ty = Math.abs(d[1]) < 1e-9 ? Infinity : box.h / 2 / Math.abs(d[1])
    const t = Math.min(tx, ty)
    const edge = add(c, mul(d, t))
    return add(edge, mul(unit(d), extra))
}

function strokeFor(piece: DrawingPiece, plain: StrokeKind = 'main'): StrokeKind {
    return piece.added ? 'added' : plain
}

function fillFor(piece: DrawingPiece, fill: DrawingFill | undefined, fallback: DrawingFill): FillKind | null {
    if (piece.goal) return 'goal'
    const chosen = fill ?? fallback
    return chosen === 'none' ? null : chosen
}

/** The yellow band under a line the question asks about, then the line itself. */
function goalLine(d: string, band = d): Shape[] {
    return [
        { t: 'path', d: band, stroke: 'goal-band', fill: null },
        { t: 'path', d, stroke: 'goal-line', fill: null },
    ]
}

/** Parallel marks: small open arrowheads at the middle of a stretch, pointing along it. */
function arrowsAt(a: Vec, b: Vec, count: number): Shape[] {
    const mid = mul(add(a, b), 0.5)
    const along = unit(sub(b, a))
    const across: Vec = [-along[1], along[0]]
    const shapes: Shape[] = []
    for (let i = 0; i < count; i++) {
        const tip = add(mid, mul(along, (i - (count - 1) / 2) * 7 + 4))
        const back = add(tip, mul(along, -7))
        shapes.push({ t: 'path', d: pathOf([add(back, mul(across, 5)), tip, add(back, mul(across, -5))]), stroke: 'thin', fill: null })
    }
    return shapes
}

function ticksAt(a: Vec, b: Vec, count: number): Shape[] {
    const mid = mul(add(a, b), 0.5)
    const along = unit(sub(b, a))
    const across: Vec = [-along[1], along[0]]
    const shapes: Shape[] = []
    for (let i = 0; i < count; i++) {
        const shift = (i - (count - 1) / 2) * 5
        const c = add(mid, mul(along, shift))
        shapes.push({ t: 'path', d: pathOf([add(c, mul(across, 6)), add(c, mul(across, -6))]), stroke: 'thin', fill: null })
    }
    return shapes
}

function tickText(v: number): string {
    const rounded = Math.round(v * 1000) / 1000
    return rounded < 0 ? `−${Math.abs(rounded)}` : String(rounded)
}

/** The multiples of `step` from lo to hi, counted whole so no step's rounding is lost. */
function multiplesOf(step: number, lo: number, hi: number): number[] {
    const out: number[] = []
    for (let k = Math.ceil(lo / step - 1e-9); k <= Math.floor(hi / step + 1e-9); k++) out.push(Math.round(k * step * 1e9) / 1e9)
    return out
}

// ---------------------------------------------------------------------------
// Each piece
// ---------------------------------------------------------------------------

/** Pixels a point letter sits from its dot, and a fact from what it labels. */
const POINT_GAP = 9
const LABEL_GAP = 8
/** A dot's radius in box pixels. */
export const DOT_R = 4.5

export interface LayContext {
    /** Where the drawing's point dots sit, in box pixels: a goal's yellow band stops short of them. */
    dots: Vec[]
    /** The ends of the drawing's number line, where a stretch running on forever stops. */
    lineEnds?: [number, number]
}

export function layPiece(piece: DrawingPiece, m: Mapper, context: LayContext = { dots: [] }): LaidPiece {
    const shapes: Shape[] = []
    const out: WordBox[] = []
    const reach: Vec[] = []
    const P = (place: At) => m.px(m.at(place))
    const R = (v: Num) => num(v) * m.scale

    switch (piece.kind) {
        case 'point': {
            const c = P(piece.name)
            if (piece.dot !== false) shapes.push({ t: 'dot', c, r: DOT_R })
            reach.push(c)
            const text = piece.label ?? piece.name
            // A letter or two is the point's name; anything longer ("(2, 4)") states a fact.
            const style: WordStyle = text.replace(/\$/g, '').length > 3 ? 'fact' : 'point'
            if (text) out.push(words(text, labelStyle(piece, style), c, piece.place ?? 'n', piece.gap ?? POINT_GAP, piece))
            break
        }
        case 'segment': {
            const a = P(piece.from)
            const b = P(piece.to)
            const d = pathOf([a, b])
            if (piece.guide) shapes.push({ t: 'path', d, stroke: 'guide', fill: null })
            else if (piece.hidden && !piece.goal) shapes.push({ t: 'path', d, stroke: 'hidden', fill: null })
            else if (piece.goal) {
                // The yellow stops short of a point's dot, so a faded dot never sits on yellow.
                const along = unit(sub(b, a))
                const near = (p: Vec) => context.dots.some((dot) => len(sub(dot, p)) < 1)
                const inset = DOT_R + 2
                const bandA = near(a) ? add(a, mul(along, inset)) : a
                const bandB = near(b) ? add(b, mul(along, -inset)) : b
                shapes.push(...goalLine(d, pathOf([bandA, bandB])))
            } else shapes.push({ t: 'path', d, stroke: strokeFor(piece, piece.thin ? 'thin' : 'main'), fill: null })
            if (piece.ticks) shapes.push(...ticksAt(a, b, piece.ticks))
            const tone = piece.added ? 'added' : 'ink'
            if (piece.arrow) shapes.push({ t: 'arrow', tip: b, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), size: 11, tone })
            if (piece.arrow === 'both') shapes.push({ t: 'arrow', tip: a, angle: Math.atan2(a[1] - b[1], a[0] - b[0]), size: 11, tone })
            reach.push(a, b)
            break
        }
        case 'ticks': {
            const a = P(piece.from)
            const b = P(piece.to)
            shapes.push(...(piece.style === 'arrows' ? arrowsAt(a, b, piece.count) : ticksAt(a, b, piece.count)))
            reach.push(a, b)
            break
        }
        case 'line': {
            const ends = clipLine(m.at(piece.through[0]), m.at(piece.through[1]), m)
            if (ends) {
                const d = pathOf(ends.map(m.px))
                if (piece.goal) shapes.push(...goalLine(d))
                else shapes.push({ t: 'path', d, stroke: strokeFor(piece), fill: null })
            }
            break
        }
        case 'polyline': {
            const points = piece.through.map(P)
            const d = pathOf(points)
            if (piece.goal) shapes.push(...goalLine(d))
            else shapes.push({ t: 'path', d, stroke: strokeFor(piece), fill: null })
            reach.push(...points)
            break
        }
        case 'polygon': {
            const points = piece.corners.map(P)
            // The goal's yellow is an area; its edges belong to the parts that draw them.
            shapes.push({ t: 'path', d: pathOf(points, true), stroke: piece.goal ? null : strokeFor(piece), fill: fillFor(piece, piece.fill, 'none') })
            reach.push(...points)
            break
        }
        case 'circle': {
            const c = P(piece.centre)
            // On a free scale a circle is stretched like everything else.
            const rx = num(piece.radius) * m.scaleX
            const ry = num(piece.radius) * m.scaleY
            const d = pathOf(ellipsePoints(c, rx, ry, 0, 2 * Math.PI, 120), true)
            shapes.push({ t: 'path', d, stroke: piece.goal ? 'goal-line' : strokeFor(piece), fill: fillFor(piece, piece.fill, 'none') })
            reach.push([c[0] - rx, c[1] - ry], [c[0] + rx, c[1] + ry])
            break
        }
        case 'arc': {
            const c = m.at(piece.centre)
            const r = num(piece.radius)
            const from = (num(piece.from) * Math.PI) / 180
            let to = (num(piece.to) * Math.PI) / 180
            while (to <= from) to += 2 * Math.PI
            const points = ellipsePoints(c, r, r, from, to, 64).map(m.px)
            const d = pathOf(points)
            if (piece.goal) shapes.push(...goalLine(d))
            else shapes.push({ t: 'path', d, stroke: strokeFor(piece), fill: null })
            reach.push(...points)
            break
        }
        case 'ellipse': {
            const c = m.at(piece.centre)
            const rx = num(piece.rx)
            const ry = num(piece.ry)
            const half = piece.half ?? 'whole'
            const [a, b] = half === 'front' ? [Math.PI, 2 * Math.PI] : half === 'back' ? [0, Math.PI] : [0, 2 * Math.PI]
            const points = ellipsePoints(c, rx, ry, a, b, 64).map(m.px)
            const d = pathOf(points, half === 'whole')
            if (half === 'whole') shapes.push({ t: 'path', d, stroke: piece.goal ? 'goal-line' : piece.hidden ? 'hidden' : strokeFor(piece), fill: fillFor(piece, piece.fill, 'none') })
            else if (piece.goal) shapes.push(...goalLine(d))
            else shapes.push({ t: 'path', d, stroke: piece.hidden ? 'hidden' : strokeFor(piece), fill: null })
            reach.push(...points)
            break
        }
        case 'region': {
            const points = regionPoints(piece.from, piece.path, m)
            shapes.push({ t: 'path', d: pathOf(points.map(m.px), true), stroke: null, fill: fillFor(piece, piece.fill, 'shade') })
            reach.push(...points.map(m.px))
            break
        }
        case 'angle': {
            const v = P(piece.at)
            const u1 = unit(sub(P(piece.from), v))
            const u2 = unit(sub(P(piece.to), v))
            const size = piece.size ?? (piece.right ? 13 : 26)
            const markStroke: StrokeKind = piece.added ? 'added-mark' : 'thin'
            let bisector = add(u1, u2)
            // A straight angle has no bisector: the words go square to the line.
            bisector = len(bisector) < 1e-6 ? [u1[1], -u1[0]] : unit(bisector)
            if (piece.right) {
                const corner = [add(v, mul(u1, size)), add(add(v, mul(u1, size)), mul(u2, size)), add(v, mul(u2, size))]
                if (piece.goal) shapes.push({ t: 'path', d: pathOf([v, ...corner], true), stroke: null, fill: 'goal' })
                shapes.push({ t: 'path', d: pathOf(corner), stroke: markStroke, fill: null })
                reach.push(...corner)
            } else {
                // Sweep the smaller way round, from ray 1 to ray 2.
                const a1 = Math.atan2(u1[1], u1[0])
                let sweep = Math.atan2(u2[1], u2[0]) - a1
                while (sweep > Math.PI) sweep -= 2 * Math.PI
                while (sweep < -Math.PI) sweep += 2 * Math.PI
                const arcAt = (r: number) => {
                    const points: Vec[] = []
                    for (let i = 0; i <= 32; i++) {
                        const t = a1 + (sweep * i) / 32
                        points.push([v[0] + r * Math.cos(t), v[1] + r * Math.sin(t)])
                    }
                    return points
                }
                if (piece.goal) shapes.push({ t: 'path', d: pathOf([v, ...arcAt(size)], true), stroke: null, fill: 'goal' })
                const marks = piece.marks ?? 1
                for (let i = 0; i < marks; i++) {
                    const points = arcAt(size - i * 4)
                    shapes.push({ t: 'path', d: pathOf(points), stroke: markStroke, fill: null })
                    reach.push(...points)
                }
            }
            if (piece.text) {
                const anchor = add(v, mul(bisector, size + 4))
                out.push(words(piece.text, labelStyle(piece, 'fact'), anchor, compassOf(bisector), 3, piece))
            }
            break
        }
        case 'cylinder':
            layCylinder(piece, m, shapes, reach)
            break
        case 'cone':
            layCone(piece, m, shapes, reach)
            break
        case 'sphere': {
            const c = P(piece.centre)
            const r = R(piece.radius)
            const outline = pathOf(ellipsePoints(c, r, r, 0, 2 * Math.PI, 120), true)
            // The goal's sphere is plain yellow; any other is shaded round.
            if (piece.goal) shapes.push({ t: 'path', d: outline, stroke: 'goal-line', fill: 'goal' })
            else {
                shapes.push({ t: 'sphere', c, r })
                shapes.push({ t: 'path', d: outline, stroke: strokeFor(piece), fill: null })
            }
            if (piece.equator) {
                const centre = m.at(piece.centre)
                const rr = num(piece.radius)
                shapes.push({ t: 'path', d: pathOf(ellipsePoints(centre, rr, rr * 0.22, Math.PI, 2 * Math.PI).map(m.px)), stroke: 'thin', fill: null })
                shapes.push({ t: 'path', d: pathOf(ellipsePoints(centre, rr, rr * 0.22, 0, Math.PI).map(m.px)), stroke: 'hidden', fill: null })
            }
            reach.push([c[0] - r, c[1] - r], [c[0] + r, c[1] + r])
            break
        }
        case 'cuboid':
            layCuboid(piece, m, shapes, reach)
            break
        case 'axes':
            layAxes(piece, m, shapes, reach)
            break
        case 'graph':
            for (const run of graphRuns(piece.expr, piece.x ? num(piece.x[0]) : m.frame.x0, piece.x ? num(piece.x[1]) : m.frame.x1, m)) {
                const d = pathOf(run.map(m.px))
                if (piece.goal) shapes.push(...goalLine(d))
                else shapes.push({ t: 'path', d, stroke: strokeFor(piece), fill: null })
            }
            // A graph is clipped by the box's edge on purpose: nothing to reach.
            break
        case 'number-line': {
            const y = num(piece.y ?? 0)
            const a = m.px([num(piece.from), y])
            const b = m.px([num(piece.to), y])
            shapes.push({ t: 'path', d: pathOf([a, b]), stroke: 'axis', fill: null })
            shapes.push({ t: 'arrow', tip: [b[0] + 2, b[1]], angle: 0, size: 10, tone: 'axis' })
            shapes.push({ t: 'arrow', tip: [a[0] - 2, a[1]], angle: Math.PI, size: 10, tone: 'axis' })
            for (const v of multiplesOf(piece.step, num(piece.from), num(piece.to))) {
                const p = m.px([v, y])
                shapes.push({ t: 'path', d: pathOf([[p[0], p[1] - 6], [p[0], p[1] + 6]]), stroke: 'axis', fill: null })
            }
            // Numbers are words, so a fraction is set as the note sets it.
            for (const n of piece.numbers ?? []) {
                const value = typeof n === 'object' ? num(n.at) : num(n)
                const text = typeof n === 'object' ? n.text : `$${String(Math.round(value * 1000) / 1000)}$`
                out.push(words(text, 'tick', m.px([value, y]), 's', 11, piece))
            }
            reach.push(a, b)
            break
        }
        case 'mark': {
            const c = m.px([num(piece.at), num(piece.y ?? 0)])
            shapes.push({ t: 'dot', c, r: 6, hollow: Boolean(piece.open), tone: piece.added ? 'range' : 'ink' })
            const text = piece.text ?? `$${String(Math.round(num(piece.at) * 1000) / 1000)}$`
            out.push(words(text, labelStyle(piece, 'tick'), c, 's', 11, piece))
            reach.push(c)
            break
        }
        case 'range': {
            const y = num(piece.y ?? 0)
            const lo = piece.from === '-inf' ? (context.lineEnds?.[0] ?? m.frame.x0) : num(piece.from)
            const hi = piece.to === 'inf' ? (context.lineEnds?.[1] ?? m.frame.x1) : num(piece.to)
            const a = m.px([lo, y])
            const b = m.px([hi, y])
            shapes.push({ t: 'path', d: pathOf([a, b]), stroke: piece.goal ? 'goal-band' : 'range', fill: null })
            const tone = piece.goal ? 'ink' : 'range'
            if (piece.from === '-inf') shapes.push({ t: 'arrow', tip: a, angle: Math.PI, size: 13, tone: 'range' })
            else shapes.push({ t: 'dot', c: a, r: 6, hollow: Boolean(piece.openFrom), tone })
            if (piece.to === 'inf') shapes.push({ t: 'arrow', tip: b, angle: 0, size: 13, tone: 'range' })
            else shapes.push({ t: 'dot', c: b, r: 6, hollow: Boolean(piece.openTo), tone })
            reach.push(a, b)
            break
        }
        case 'label': {
            const anchor = P(piece.at)
            const style = labelStyle(piece, piece.style ?? 'fact')
            const place = piece.place ?? 'c'
            const box = words(piece.text, style, anchor, place, piece.gap ?? (place === 'c' ? 0 : LABEL_GAP), piece)
            out.push(box)
            if (piece.pointer) pointTo(box, P(piece.pointer), shapes, reach)
            break
        }
        case 'length': {
            const a = P(piece.from)
            const b = P(piece.to)
            // `left` of the walk from `from` to `to`, in the question's units (y up).
            const qa = m.at(piece.from)
            const qb = m.at(piece.to)
            const leftUp: Vec = unit([-(qb[1] - qa[1]), qb[0] - qa[0]])
            // The box runs y down, so the same direction flips its y.
            const normal: Vec = piece.side === 'right' ? [-leftUp[0], leftUp[1]] : [leftUp[0], -leftUp[1]]
            const style = labelStyle(piece, 'fact')
            if (piece.at) {
                // Words somewhere clear, pointing at the middle of the stretch.
                const box = words(piece.text, style, P(piece.at), piece.place ?? 'c', piece.gap ?? 0, piece)
                out.push(box)
                pointTo(box, mul(add(a, b), 0.5), shapes, reach)
            } else if (piece.bar) {
                const gap = piece.gap ?? 22
                const a2 = add(a, mul(normal, gap))
                const b2 = add(b, mul(normal, gap))
                const along = unit(sub(b2, a2))
                const across: Vec = [-along[1], along[0]]
                const bar = pathOf([a2, b2])
                if (piece.goal) shapes.push({ t: 'path', d: bar, stroke: 'goal-band', fill: null })
                shapes.push({ t: 'path', d: bar, stroke: piece.goal ? 'goal-line' : 'thin', fill: null })
                for (const end of [a2, b2]) shapes.push({ t: 'path', d: pathOf([add(end, mul(across, 7)), add(end, mul(across, -7))]), stroke: piece.goal ? 'goal-line' : 'thin', fill: null })
                // Faint lines out from the ends of the stretch to the bar.
                if (gap > 12) {
                    for (const [from, to] of [
                        [a, a2],
                        [b, b2],
                    ] as Array<[Vec, Vec]>)
                        shapes.push({ t: 'path', d: pathOf([add(from, mul(normal, 4)), add(to, mul(normal, 4))]), stroke: 'pointer', fill: null })
                }
                out.push(words(piece.text, style, mul(add(a2, b2), 0.5), 'c', 0, piece))
                reach.push(a2, b2)
            } else {
                const place = piece.place ?? compassOf(normal)
                const gap = piece.gap ?? (place === 'c' ? 0 : LABEL_GAP)
                const mid = mul(add(a, b), 0.5)
                out.push(words(piece.text, style, mid, place, gap, piece))
            }
            reach.push(a, b)
            break
        }
    }
    return { piece, shapes, words: out, reach }
}

/** A thin pointer from the edge of some words to a place, with a small dot there. */
function pointTo(box: WordBox, target: Vec, shapes: Shape[], reach: Vec[]) {
    shapes.push({ t: 'path', d: pathOf([leaveBox(box, target), target]), stroke: 'pointer', fill: null })
    shapes.push({ t: 'dot', c: target, r: 2.5 })
    reach.push(target)
}

/**
 * The curve y = expr over [lo, hi] as runs of points in the question's units.
 * A run breaks where the curve is undefined or leaps (an asymptote); where it
 * stops being defined, the end is found by halving, so the curve reaches its
 * true end.
 */
export function graphRuns(expr: string, lo: number, hi: number, m: Mapper): Vec[][] {
    const fn = compileExpr(expr)
    const span = m.frame.y1 - m.frame.y0
    const mid = (m.frame.y0 + m.frame.y1) / 2
    const ok = (y: number) => Number.isFinite(y) && Math.abs(y - mid) <= span * 4
    const edge = (inside: number, outside: number) => {
        for (let i = 0; i < 40; i++) {
            const x = (inside + outside) / 2
            if (ok(fn(x))) inside = x
            else outside = x
        }
        return inside
    }
    const runs: Vec[][] = [[]]
    const steps = 480
    let prevX: number | null = null
    let prevOk = false
    for (let i = 0; i <= steps; i++) {
        const x = lo + ((hi - lo) * i) / steps
        const y = fn(x)
        const run = runs[runs.length - 1]
        const last = run[run.length - 1]
        if (!ok(y)) {
            if (prevOk && prevX !== null) {
                const e = edge(prevX, x)
                run.push([e, fn(e)])
            }
            if (run.length) runs.push([])
            prevOk = false
            prevX = x
            continue
        }
        if (!prevOk && prevX !== null) {
            const e = edge(x, prevX)
            run.push([e, fn(e)])
        } else if (last && Math.abs(y - last[1]) > span) {
            // A leap across the frame: an asymptote, not a line to draw.
            runs.push([])
        }
        runs[runs.length - 1].push([x, y])
        prevOk = true
        prevX = x
    }
    return runs.filter((run) => run.length >= 2)
}

function regionPoints(from: At, path: PathStep[], m: Mapper): Vec[] {
    let current = m.at(from)
    const points: Vec[] = [current]
    for (const step of path) {
        if ('line' in step) {
            current = m.at(step.line)
            points.push(current)
        } else {
            const isArc = 'arc' in step
            const target = m.at(isArc ? step.arc : step.ellipse)
            const c = m.at(step.centre)
            const rx = isArc ? Math.hypot(current[0] - c[0], current[1] - c[1]) : num(step.rx)
            const ry = isArc ? rx : num(step.ry)
            const angle = (p: Vec) => Math.atan2((p[1] - c[1]) / ry, (p[0] - c[0]) / rx)
            const a = angle(current)
            let b = angle(target)
            if (step.turn === 'cw') {
                while (b >= a) b -= 2 * Math.PI
            } else {
                while (b <= a) b += 2 * Math.PI
            }
            points.push(...ellipsePoints(c, rx, ry, a, b, 64).slice(1))
            current = target
        }
    }
    return points
}

function layCylinder(piece: Extract<DrawingPiece, { kind: 'cylinder' }>, m: Mapper, shapes: Shape[], reach: Vec[]) {
    const base = m.at(piece.base)
    const r = num(piece.radius)
    const h = num(piece.height)
    const ry = r * (piece.tilt ?? DEFAULT_TILT)
    const top: Vec = [base[0], base[1] + h]
    const draw = piece.draw ?? 'all'
    const stroke = strokeFor(piece)
    const px = (points: Vec[]) => points.map(m.px)
    if (draw !== 'front') {
        // Behind: the hidden half of the bottom, and through an open top the inside and the far rim.
        shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(base, r, ry, 0, Math.PI))), stroke: 'hidden', fill: null })
        if (piece.open) {
            shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(top, r, ry, 0, 2 * Math.PI)), true), stroke: null, fill: 'inside' })
            shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(top, r, ry, 0, Math.PI))), stroke, fill: null })
        }
    }
    if (draw !== 'back') {
        // The near wall. An open cylinder's wall stops at the near rim, so the opening stays open;
        // a closed one's wall runs up to the far edge of its lid.
        const body = piece.open
            ? [...ellipsePoints(base, r, ry, Math.PI, 2 * Math.PI), ...ellipsePoints(top, r, ry, 2 * Math.PI, Math.PI)]
            : [...ellipsePoints(base, r, ry, Math.PI, 2 * Math.PI), ...ellipsePoints(top, r, ry, 0, Math.PI)]
        shapes.push({ t: 'path', d: pathOf(px(body), true), stroke: null, fill: fillFor(piece, piece.fill, 'solid') })
        shapes.push({ t: 'path', d: pathOf(px([[base[0] - r, base[1]], [top[0] - r, top[1]]])), stroke, fill: null })
        shapes.push({ t: 'path', d: pathOf(px([[base[0] + r, base[1]], [top[0] + r, top[1]]])), stroke, fill: null })
        shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(base, r, ry, Math.PI, 2 * Math.PI))), stroke, fill: null })
        if (piece.open) shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(top, r, ry, Math.PI, 2 * Math.PI))), stroke, fill: null })
        else shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(top, r, ry, 0, 2 * Math.PI)), true), stroke, fill: piece.goal ? 'goal' : 'solid-top' })
    }
    reach.push(m.px([base[0] - r, base[1] - ry]), m.px([top[0] + r, top[1] + ry]))
}

function layCone(piece: Extract<DrawingPiece, { kind: 'cone' }>, m: Mapper, shapes: Shape[], reach: Vec[]) {
    const base = m.at(piece.base)
    const r = num(piece.radius)
    const h = num(piece.height)
    const ry = r * (piece.tilt ?? DEFAULT_TILT)
    const apex: Vec = [base[0], base[1] + h]
    // The sides touch the base's ellipse a little behind its ends.
    const t = Math.asin(Math.min(1, ry / h))
    const right: Vec = [base[0] + r * Math.cos(t), base[1] + ry * Math.sin(t)]
    const left: Vec = [base[0] - r * Math.cos(t), base[1] + ry * Math.sin(t)]
    const stroke = strokeFor(piece)
    const px = (points: Vec[]) => points.map(m.px)
    shapes.push({ t: 'path', d: pathOf(px(ellipsePoints(base, r, ry, t, Math.PI - t))), stroke: 'hidden', fill: null })
    const front = ellipsePoints(base, r, ry, Math.PI - t, 2 * Math.PI + t)
    shapes.push({ t: 'path', d: pathOf(px([apex, ...front]), true), stroke: null, fill: fillFor(piece, piece.fill, 'solid') })
    shapes.push({ t: 'path', d: pathOf(px([left, apex, right])), stroke, fill: null })
    shapes.push({ t: 'path', d: pathOf(px(front)), stroke, fill: null })
    reach.push(m.px([base[0] - r, base[1] - ry]), m.px([base[0] + r, apex[1]]))
}

function layCuboid(piece: Extract<DrawingPiece, { kind: 'cuboid' }>, m: Mapper, shapes: Shape[], reach: Vec[]) {
    const c = m.at(piece.corner)
    const w = num(piece.width)
    const h = num(piece.height)
    const d = num(piece.depth) * DEPTH_SHARE
    const back: Vec = [d * Math.cos(DEPTH_ANGLE), d * Math.sin(DEPTH_ANGLE)]
    const A = c
    const B: Vec = [c[0] + w, c[1]]
    const C: Vec = [c[0] + w, c[1] + h]
    const D: Vec = [c[0], c[1] + h]
    const [A2, B2, C2, D2] = [A, B, C, D].map((p) => add(p, back))
    const px = (points: Vec[]) => points.map(m.px)
    const stroke = strokeFor(piece)
    const fill = fillFor(piece, piece.fill, 'solid')
    shapes.push({ t: 'path', d: pathOf(px([A2, B2])), stroke: 'hidden', fill: null })
    shapes.push({ t: 'path', d: pathOf(px([A2, D2])), stroke: 'hidden', fill: null })
    shapes.push({ t: 'path', d: pathOf(px([A2, A])), stroke: 'hidden', fill: null })
    shapes.push({ t: 'path', d: pathOf(px([A, B, C, D]), true), stroke, fill })
    shapes.push({ t: 'path', d: pathOf(px([D, C, C2, D2]), true), stroke, fill: fill === 'solid' ? 'solid-top' : fill })
    shapes.push({ t: 'path', d: pathOf(px([B, B2, C2, C]), true), stroke, fill: fill === 'solid' ? 'solid-side' : fill })
    reach.push(...px([A, B2, C2, D2]))
}

function layAxes(piece: Extract<DrawingPiece, { kind: 'axes' }>, m: Mapper, shapes: Shape[], reach: Vec[]) {
    const [x0, x1] = [num(piece.x[0]), num(piece.x[1])]
    const [y0, y1] = [num(piece.y[0]), num(piece.y[1])]
    const stepX = piece.step ?? 1
    const stepY = piece.stepY ?? stepX
    const gridAfter = piece.grid === 'after'
    const numbersAfter = piece.numbers === 'after'
    // The axes cross at the origin, or at the frame's edge when the origin is off it;
    // then the crossing is numbered and the axis carries a break mark, so it never
    // reads as zero.
    const ox = Math.min(Math.max(0, x0), x1)
    const oy = Math.min(Math.max(0, y0), y1)
    const originShown = ox === 0 && oy === 0
    if (piece.grid) {
        for (const x of multiplesOf(stepX, x0, x1)) shapes.push({ t: 'path', d: pathOf([m.px([x, y0]), m.px([x, y1])]), stroke: 'grid', fill: null, after: gridAfter })
        for (const y of multiplesOf(stepY, y0, y1)) shapes.push({ t: 'path', d: pathOf([m.px([x0, y]), m.px([x1, y])]), stroke: 'grid', fill: null, after: gridAfter })
    }
    const xa = m.px([x0, oy])
    const xb = m.px([x1, oy])
    const ya = m.px([ox, y0])
    const yb = m.px([ox, y1])
    shapes.push({ t: 'path', d: pathOf([xa, xb]), stroke: 'axis', fill: null })
    shapes.push({ t: 'path', d: pathOf([ya, yb]), stroke: 'axis', fill: null })
    shapes.push({ t: 'arrow', tip: [xb[0] + 3, xb[1]], angle: 0, size: 10, tone: 'axis' })
    shapes.push({ t: 'arrow', tip: [yb[0], yb[1] - 3], angle: -Math.PI / 2, size: 10, tone: 'axis' })
    // The letters sit past the arrow tips, clear of the numbers.
    shapes.push({ t: 'text', at: [xb[0] + 9, xb[1] + 5], text: 'x', anchor: 'start', size: 14, bold: true })
    shapes.push({ t: 'text', at: [yb[0], yb[1] - 10], text: 'y', anchor: 'middle', size: 14, bold: true })
    const breakMark = (p: Vec, along: 'x' | 'y') => {
        const zig: Vec[] = along === 'x' ? [[-4, 0], [-2, -5], [2, 5], [4, 0]] : [[0, 4], [-5, 2], [5, -2], [0, -4]]
        shapes.push({ t: 'path', d: pathOf(zig.map(([dx, dy]) => [p[0] + dx, p[1] + dy])), stroke: 'axis', fill: null })
    }
    if (ox !== 0) breakMark(add(xa, [10, 0]), 'x')
    if (oy !== 0) breakMark(add(ya, [0, -10]), 'y')
    for (const x of multiplesOf(stepX, x0, x1)) {
        const p = m.px([x, oy])
        if (originShown && Math.abs(x) < 1e-9) continue
        // No number under the arrow, where the axis letter sits.
        if (xb[0] - p[0] < 12) continue
        // Ticks count units, so they hide with the numbers.
        shapes.push({ t: 'path', d: pathOf([[p[0], p[1] - 4], [p[0], p[1] + 4]]), stroke: 'axis', fill: null, after: numbersAfter })
        if (piece.numbers) shapes.push({ t: 'text', at: [p[0], p[1] + 19], text: tickText(x), anchor: 'middle', size: 12, after: numbersAfter })
    }
    for (const y of multiplesOf(stepY, y0, y1)) {
        const p = m.px([ox, y])
        if (originShown && Math.abs(y) < 1e-9) continue
        if (p[1] - yb[1] < 12) continue
        shapes.push({ t: 'path', d: pathOf([[p[0] - 4, p[1]], [p[0] + 4, p[1]]]), stroke: 'axis', fill: null, after: numbersAfter })
        if (piece.numbers) shapes.push({ t: 'text', at: [p[0] - 9, p[1] + 4], text: tickText(y), anchor: 'end', size: 12, after: numbersAfter })
    }
    if (piece.numbers && originShown) {
        const o = m.px([0, 0])
        shapes.push({ t: 'text', at: [o[0] - 9, o[1] + 17], text: '0', anchor: 'end', size: 12, after: numbersAfter })
    }
    reach.push(xa, [xb[0] + 20, xb[1]], ya, [yb[0], yb[1] - 24])
}

/** Lays out the whole drawing, piece by piece, in its order. */
export function layDrawing(drawing: QuestionDrawing): { mapper: Mapper; pieces: LaidPiece[] } {
    const mapper = mapperFor(drawing)
    const dots = drawing.pieces.flatMap((piece) => (piece.kind === 'point' && piece.dot !== false && !piece.goal ? [mapper.px(mapper.at(piece.name))] : []))
    const line = drawing.pieces.find((piece) => piece.kind === 'number-line')
    const lineEnds: [number, number] | undefined = line?.kind === 'number-line' ? [num(line.from), num(line.to)] : undefined
    return { mapper, pieces: drawing.pieces.map((piece) => layPiece(piece, mapper, { dots, lineEnds })) }
}

/** How strongly a piece shows: drawn in for the active part, faded for the others; the goal always. */
export function pieceOpacity(piece: DrawingPiece, active: string | null, showAll: boolean): number {
    if (piece.goal || showAll || !piece.parts?.length) return 1
    if (!active) return FADED
    return piece.parts.includes(active) ? 1 : FADED
}

// ---------------------------------------------------------------------------
// "Asked" beside the goal (owner, 19 Oct 2026)
// ---------------------------------------------------------------------------

/**
 * Where "Asked" and its arrow go beside each goal word: clear of every other word,
 * point and axis number (lines may pass under it). The renderer and the checker
 * both read this, so a drawing with no room is caught by `checkDrawing`.
 */
/** A drawing's goal words are 14.5 px, a scene's 13: "Asked" grows to match. */
export const DRAWING_ASKED_SCALE = WORD_SIZE.goal / 13

/** The straight runs of a path the layout drew (`pathOf` writes only M, L and Z). */
function pathSegments(d: string): Segment[] {
    const out: Segment[] = []
    let start: Vec | null = null
    let at: Vec | null = null
    for (const [, cmd, x, y] of d.matchAll(/([MLZ])\s*(?:(-?[\d.]+)\s+(-?[\d.]+))?/g)) {
        if (cmd === 'Z') {
            if (at && start) out.push([at[0], at[1], start[0], start[1]])
            at = start
            continue
        }
        const p: Vec = [Number(x), Number(y)]
        if (cmd === 'M') start = p
        else if (at) out.push([at[0], at[1], p[0], p[1]])
        at = p
    }
    return out
}

export function drawingAskedMarks(laid: { mapper: Mapper; pieces: LaidPiece[] }): Array<{ goal: Rect; place: AskedPlace | null; text: string }> {
    const allWords = laid.pieces.flatMap((entry) => entry.words)
    const rect = (box: { left: number; top: number; w: number; h: number }): Rect => [box.left, box.top, box.left + box.w, box.top + box.h]
    const shapes = laid.pieces.flatMap((entry) => entry.shapes)
    const marks: Rect[] = shapes.flatMap((shape): Rect[] => {
        if (shape.t === 'dot') return [[shape.c[0] - shape.r - 2, shape.c[1] - shape.r - 2, shape.c[0] + shape.r + 2, shape.c[1] + shape.r + 2]]
        if (shape.t === 'text') return [rect(textBoxOf(shape))]
        if (shape.t === 'arrow') return [[shape.tip[0] - shape.size, shape.tip[1] - shape.size, shape.tip[0] + shape.size, shape.tip[1] + shape.size]]
        if (shape.t === 'sphere') return [[shape.c[0] - shape.r, shape.c[1] - shape.r, shape.c[0] + shape.r, shape.c[1] + shape.r]]
        return []
    })
    // Every drawn line, a goal's own pointer included: "Asked" never sits on one (owner, 19 Oct 2026).
    // Only the faint background grid may run behind it; the word's paper halo stops it at the letters.
    const lines = shapes.flatMap((shape) => (shape.t === 'path' && shape.stroke && shape.stroke !== 'grid' ? pathSegments(shape.d) : []))
    return allWords
        .filter((word) => word.style === 'goal')
        .map((goal) => {
            const others = [...allWords.filter((word) => word !== goal).map(rect), ...marks]
            return { goal: rect(goal), place: askedPlace(rect(goal), others, DRAWING_WIDTH, laid.mapper.height, DRAWING_ASKED_SCALE, lines), text: goal.text }
        })
}
