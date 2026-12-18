/**
 * QA Revision drawings (owner, 18 Oct 2026; docs/QA_REVISION_DRAWINGS.md):
 * one drawing per algebra or geometry question, built like the arithmetic
 * part pictures (`PartScene` in `types.ts`). Each piece names the parts of
 * the question that give it; pointing at a part draws its pieces in and fades
 * the rest, and what the question asks is the goal, the one yellow thing,
 * never faded and owned by no part.
 *
 * A drawing is written in the question's own units with y pointing up, so a
 * side of 40 ft is 40 long and a point at (2, 4) sits at (2, 4). `frame` is
 * the patch of the plane the drawing shows; it is fitted into a box 760 wide
 * and `height` tall at one scale both ways, so circles stay round and angles
 * stay true. Sizes that are not lengths in the question (gaps, mark sizes,
 * text) are in the box's pixels.
 *
 * Files: src/data/qa-revision/drawings/<area>/<paper>-<n>.json, checked by
 * `src/lib/qa-revision/drawing-checks.ts`, drawn by
 * `src/components/qa-revision/drawings/QuestionDrawingView.tsx`.
 */

/** A number, or a short sum that gives one: `"sqrt(3)"`, `"40/3"`, `"(0 + 40 + 12.5) / 3"`. */
export type Num = number | string

/** How many ticks (or arrowheads) a mark has: stretches with the same count are equal (or parallel). */
export type TickCount = 1 | 2 | 3 | 4 | 5 | 6

/** A place in the plane: the name of a point in `points`, or `[x, y]`. */
export type At = string | [Num, Num]

/** Where a label sits from its anchor: `n` above, `se` below right, `c` on it. */
export const COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'c'] as const
export type Compass = (typeof COMPASS)[number]

/**
 * How a closed shape is painted. `shade` a light indigo, for a region a part
 * names; `hatch` thin slanted lines, for a piece cut off or taken away;
 * `paper` plain white over what lies behind; `solid` the face of a solid;
 * `glass` a see-through wall, so what is inside still shows. The goal's
 * yellow is never chosen here: `goal: true` paints it.
 */
export const DRAWING_FILLS = ['none', 'shade', 'hatch', 'paper', 'solid', 'glass'] as const
export type DrawingFill = (typeof DRAWING_FILLS)[number]

interface PieceBase {
    /** The parts of the question that give this piece, by part id. A piece belongs
     *  to every part that talks about it, so it lights up with each. Every piece
     *  but the goal has at least one. */
    parts?: string[]
    /** What the question asks: drawn in yellow, never faded, owned by no part. */
    goal?: boolean
    /** A line the working adds (a radius to a touching point, a height), not one
     *  the question gives. Drawn dashed indigo, and shown only once the student
     *  has answered (owner, 18 Oct 2026): before that it would give the method away. */
    added?: boolean
}

/** One step of a region's edge, from where the last step ended. */
export type PathStep =
    | { line: At }
    /** Round a circle centred at `centre` to `arc`, turning `ccw` (the default) or `cw`. */
    | { arc: At; centre: At; turn?: 'ccw' | 'cw' }
    /** Round a level ellipse (a circle seen at a slant) to `ellipse`. */
    | { ellipse: At; centre: At; rx: Num; ry: Num; turn?: 'ccw' | 'cw' }

export type DrawingPiece = PieceBase &
    (
        // ---- Points and lines -------------------------------------------------
        /** A named point: a dot and its letter. `label` replaces the letter ("" for none); a
         *  label longer than a letter, such as "$(2, 4)$", is set as a fact. `gap` moves the
         *  label further from the dot (box pixels). */
        | { kind: 'point'; name: string; label?: string; place?: Compass; gap?: number; dot?: boolean }
        /** A straight piece between two places; `ticks` marks equal lengths, `arrow` a direction.
         *  `guide` is a faint dashed line that carries a level across to a measuring bar;
         *  `hidden` a dashed edge of a solid seen through it. */
        | { kind: 'segment'; from: At; to: At; ticks?: TickCount; arrow?: 'end' | 'both'; thin?: boolean; guide?: boolean; hidden?: boolean }
        /** Marks across the middle of the stretch from `from` to `to`, with no line of their own
         *  (the line is another piece). `ticks` (the default): stretches with the same count are
         *  equal. `arrows`: small arrowheads pointing from `from` to `to`; stretches with the same
         *  count are parallel. */
        | { kind: 'ticks'; from: At; to: At; count: TickCount; style?: 'ticks' | 'arrows' }
        /** A whole straight line through two places, running to the edges of the frame. */
        | { kind: 'line'; through: [At, At] }
        /** Straight pieces joined end to end. */
        | { kind: 'polyline'; through: At[] }
        // ---- Shapes ----------------------------------------------------------
        | { kind: 'polygon'; corners: At[]; fill?: DrawingFill }
        | { kind: 'circle'; centre: At; radius: Num; fill?: DrawingFill }
        /** Part of a circle, from angle `from` to angle `to` in degrees, turning anticlockwise. */
        | { kind: 'arc'; centre: At; radius: Num; from: Num; to: Num }
        /** A level ellipse: a circle seen at a slant, as on a solid. `half: 'front'`
         *  draws the near (lower) half, `back` the far half, dashed when hidden. */
        | { kind: 'ellipse'; centre: At; rx: Num; ry: Num; half?: 'whole' | 'front' | 'back'; hidden?: boolean; fill?: DrawingFill }
        /** Any closed area, its edge made of straight and round steps. */
        | { kind: 'region'; from: At; path: PathStep[]; fill?: DrawingFill }
        // ---- Marks -----------------------------------------------------------
        /** The angle at `at` between the rays to `from` and to `to` (the smaller one).
         *  `right` draws the small square; `marks` 1 to 3 arcs show equal angles. */
        | { kind: 'angle'; at: At; from: At; to: At; right?: boolean; marks?: 1 | 2 | 3; size?: number; text?: string; value?: Num }
        // ---- Solids, drawn side on with their round faces as ellipses --------
        // A solid with a `name` gives the drawing its corners as points, so lengths
        // and labels sit on the solid itself: `<name>.b` the base's centre, `.t` the
        // top's centre, `.bl` `.br` `.tl` `.tr` the ends of the base and top seen
        // side on (a cone has `.b`, `.bl`, `.br` and `.apex`; a cuboid `.A` `.B` `.C`
        // `.D` round its front face from the bottom left, and `.A2` to `.D2` behind).
        /** `draw: 'back'` and `'front'` split it, so a ball can sit inside. `open` leaves the top off. */
        | {
              kind: 'cylinder'
              name?: string
              base: At
              radius: Num
              height: Num
              tilt?: number
              open?: boolean
              draw?: 'all' | 'back' | 'front'
              fill?: DrawingFill
          }
        | { kind: 'cone'; name?: string; base: At; radius: Num; height: Num; tilt?: number; fill?: DrawingFill }
        | { kind: 'sphere'; centre: At; radius: Num; equator?: boolean }
        /** A box: `corner` is the front bottom left; the depth runs back and up to the right. */
        | { kind: 'cuboid'; name?: string; corner: At; width: Num; height: Num; depth: Num; fill?: DrawingFill }
        // ---- Grids and graphs ------------------------------------------------
        /** The x and y axes with ticks every `step` (`stepY` for y, when it differs); `grid`
         *  adds faint grid lines, `numbers` the tick numbers. `'after'` shows the grid or the
         *  numbers only once the student has answered, so an answer cannot be read off a
         *  numbered grid before then. */
        | {
              kind: 'axes'
              x: [Num, Num]
              y: [Num, Num]
              step?: number
              stepY?: number
              grid?: boolean | 'after'
              numbers?: boolean | 'after'
          }
        /** The graph of y = `expr` (in x: `abs(x - 2) + 4`), over `x` or the whole frame. */
        | { kind: 'graph'; expr: string; x?: [Num, Num] }
        /** A number line along y = `y` (default 0), ticks every `step`, numbered at `numbers`:
         *  a plain number, or `{ at, text }` to write it as the note does ("$\frac{2}{3}$"). */
        | { kind: 'number-line'; from: Num; to: Num; y?: Num; step: number; numbers?: Array<Num | { at: Num; text: string }> }
        /** A point marked on a number line at x = `at`: a dot, `open` a ring (a value left out),
         *  and its number written under it (`text`, or the number itself). */
        | { kind: 'mark'; at: Num; y?: Num; open?: boolean; text?: string }
        /** A stretch of a number line, ends `open` (a ring) or closed (a dot); `inf` runs off the edge. */
        | { kind: 'range'; from: Num | '-inf'; to: Num | 'inf'; y?: Num; openFrom?: boolean; openTo?: boolean }
        // ---- Words -----------------------------------------------------------
        /**
         * Words at a place. `fact` (the default): a pill, in its part's card
         * colour when one part states it; `name`: plain muted words that name a
         * thing ("cut off", "base"). `pointer` draws a thin line from the words
         * to a place, for a label that cannot sit on its thing.
         */
        | { kind: 'label'; at: At; text: string; place?: Compass; gap?: number; style?: 'fact' | 'name'; pointer?: At }
        /**
         * A length, labelled beside the stretch from `from` to `to`. `side` is
         * which side of the walk from `from` to `to` the words go (`left` means
         * up for a walk to the right), or `place` sets them by compass. `bar` draws a measuring bar with end stops,
         * `gap` pixels off the stretch. `at` sets the words somewhere clear instead,
         * with a thin pointer to the middle of the stretch. `value` is the length in
         * the question's units, needed when the words are not one plain number
         * ("$4 + r$" with r = 1 is 5); the checker holds the drawing to it. `depth`
         * marks a cuboid's depth edge, drawn shorter than it is.
         */
        | {
              kind: 'length'
              from: At
              to: At
              text: string
              side?: 'left' | 'right'
              /** Where the words sit from the middle of the stretch, in place of `side`: `c` sets them on the line. */
              place?: Compass
              gap?: number
              bar?: boolean
              at?: At
              value?: Num
              depth?: boolean
          }
    )

export type DrawingPieceKind = DrawingPiece['kind']

/** A circle by its centre and radius, as a relation names it. */
export interface CircleRef {
    centre: At
    radius: Num
}

/**
 * What must be true of the drawing, beyond its labels: the checker holds the
 * drawing to each (a centroid really a third of the way up, circles that touch
 * really touching). Write one for every fact the question fixes.
 */
export type DrawingRelation =
    | { kind: 'centroid'; point: At; of: [At, At, At] }
    | { kind: 'midpoint'; point: At; of: [At, At] }
    | { kind: 'distance'; between: [At, At]; value: Num }
    | { kind: 'on-circle'; point: At; circle: CircleRef }
    /** Two circles touching from outside (or one inside the other, `inside`). */
    | { kind: 'touch'; circles: [CircleRef, CircleRef]; inside?: boolean }
    /** A circle touching the line through two places. */
    | { kind: 'tangent'; circle: CircleRef; line: [At, At] }
    | { kind: 'on-line'; point: At; line: [At, At] }
    | { kind: 'parallel'; lines: [[At, At], [At, At]] }
    | { kind: 'perpendicular'; lines: [[At, At], [At, At]] }

export interface QuestionDrawing {
    /** The question, e.g. "cat-2017-slot1#50". */
    id: string
    area: 'algebra' | 'geometry' | 'number-system-modern-maths'
    /** What the drawing shows before the answer, in words, for screen readers: only
     *  what the question gives, never the working's lines or points. */
    label: string
    /** The same once the student has answered, with the working's lines. Optional:
     *  without it, `label` is read after the answer too. */
    answeredLabel?: string
    /** The box's height; its width is always 760. */
    height: number
    /** The patch of the plane shown, in the question's units, y up. */
    frame: { x: [Num, Num]; y: [Num, Num] }
    /** `equal` (the default): one scale both ways, so circles stay round and angles true.
     *  `free`: each way fills the box, for a graph whose y runs far beyond its x
     *  (algebra); angles then are not true, so it carries no angle marks. */
    scale?: 'equal' | 'free'
    /** The named points, in the question's units. */
    points: Record<string, [Num, Num]>
    /** Drawn in this order, later pieces on top; words always sit above the lines. */
    pieces: DrawingPiece[]
    /** Facts the drawing must keep true; see `DrawingRelation`. */
    relations?: DrawingRelation[]
}
