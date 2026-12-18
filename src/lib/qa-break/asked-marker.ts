/**
 * "Asked" and a short arrow at a picture's yellow goal (owner, 19 Oct 2026), so the
 * student need not guess what the yellow pill is. Story pictures (`PartSceneView`)
 * and drawings (`QuestionDrawingView`) place it the same way: beside the pill where
 * nothing else is drawn, trying the middle of each side (left, right, above,
 * below), then further along the pill's edges. Nothing may cross it: no word, dot
 * or piece, and no drawn line either (a goal's own pointer, an axis, a frame's
 * edge), so it always sits clean (owner, 19 Oct 2026). Only a drawing's faint
 * background grid may run behind it, stopped at the word by a paper halo. The
 * checkers use the same sums, so a picture with no room is caught before a
 * student sees it. Boxes are [left, top, right, bottom] in the picture's own
 * pixels (760 wide); a segment is [x1, y1, x2, y2].
 */

export type Rect = [number, number, number, number]
export type Segment = [number, number, number, number]
export type AskedSide = 'left' | 'right' | 'above' | 'below'

/** "Asked" at 12.5 px, bold, is about this wide; the arrow and the gap before it. */
export const ASKED_WORD = 46
export const ASKED_ARROW = 22
export const ASKED_GAP = 5
const SIDES: AskedSide[] = ['left', 'right', 'above', 'below']

/**
 * Where the marker goes: a side of the goal, and `at`, the point on that side its
 * arrow touches (a y for left and right, an x for above and below).
 */
export interface AskedPlace {
    side: AskedSide
    at: number
}

/** Where the marker would sit. */
export function askedBox(goal: Rect, { side, at }: AskedPlace, scale = 1): Rect {
    const [l, t, r, b] = goal
    const word = ASKED_WORD * scale
    switch (side) {
        case 'left':
            return [l - 3 - ASKED_ARROW - ASKED_GAP - word, at - 10, l - 2, at + 10]
        case 'right':
            return [r + 2, at - 10, r + 3 + ASKED_ARROW + ASKED_GAP + word, at + 10]
        case 'above':
            return [at - word / 2, t - 3 - ASKED_ARROW - 20, at + word / 2, t - 2]
        case 'below':
            return [at - word / 2, b + 2, at + word / 2, b + 3 + ASKED_ARROW + 20]
    }
}

/** How far apart the places tried along an edge are, and how far inside the pill's ends the arrow stays. */
const SLIDE_STEP = 8
const SLIDE_INSET = { across: 6, along: 10 }

/**
 * The places to try, best first: the middle of each side (left, right, above,
 * below), then sliding out along the pill's edges, nearest the middle first, so
 * a line or a word next to the middle never leaves the goal without a marker.
 */
export function askedPlaces(goal: Rect): AskedPlace[] {
    const [l, t, r, b] = goal
    const mid = { y: (t + b) / 2, x: (l + r) / 2 }
    const reach = { y: Math.max(0, (b - t) / 2 - SLIDE_INSET.across), x: Math.max(0, (r - l) / 2 - SLIDE_INSET.along) }
    const places: AskedPlace[] = SIDES.map((side) => ({ side, at: side === 'left' || side === 'right' ? mid.y : mid.x }))
    for (let d = SLIDE_STEP; d <= Math.max(reach.x, reach.y); d += SLIDE_STEP) {
        for (const side of SIDES) {
            const axis = side === 'left' || side === 'right' ? 'y' : 'x'
            if (d > reach[axis]) continue
            places.push({ side, at: mid[axis] + d }, { side, at: mid[axis] - d })
        }
    }
    return places
}

/** Whether a straight line from (x1, y1) to (x2, y2) passes through a box. */
export function segmentCrosses([x1, y1, x2, y2]: Segment, [l, t, r, b]: Rect): boolean {
    // Clip the line to the box one side at a time (Liang-Barsky): it crosses if any of it is left.
    let from = 0
    let to = 1
    const dx = x2 - x1
    const dy = y2 - y1
    for (const [p, q] of [
        [-dx, x1 - l],
        [dx, r - x1],
        [-dy, y1 - t],
        [dy, b - y1],
    ]) {
        if (p === 0) {
            if (q < 0) return false
            continue
        }
        const at = q / p
        if (p < 0) from = Math.max(from, at)
        else to = Math.min(to, at)
        if (from > to) return false
    }
    return true
}

/** The first place with room inside the picture and clear of every other piece and line; null if none. */
export function askedPlace(goal: Rect, others: Rect[], width: number, height: number, scale = 1, lines: Segment[] = []): AskedPlace | null {
    for (const place of askedPlaces(goal)) {
        const box = askedBox(goal, place, scale)
        const [l, t, r, b] = box
        if (l < 0 || t < 0 || r > width || b > height) continue
        if (!others.every(([ol, ot, or, ob]) => r <= ol || l >= or || b <= ot || t >= ob)) continue
        if (lines.some((line) => segmentCrosses(line, box))) continue
        return place
    }
    return null
}
