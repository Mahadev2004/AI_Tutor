'use client'

/**
 * Copied from the client's QA Revision (clymber-web, 14 Dec 2026 package) for the testing site's
 * Break-the-question page; only the `revealed` prop is new. Keep it in step with theirs.
 *
 * QA Revision drawings (owner, 18 Oct 2026; docs/QA_REVISION_DRAWINGS.md):
 * one drawing for a whole algebra or geometry question, drawn from its file
 * (`QuestionDrawing`). It takes the same inputs as `PartSceneView`, so it can
 * stand where a part picture stands: with a part active, that part's pieces
 * are drawn in and every other part's pieces stay on, faded; the goal, what
 * the question asks, is the one yellow thing and never fades.
 *
 * The lines are an SVG in a 760-wide box; the words sit over it as HTML, so
 * their maths is set by KaTeX exactly as in the notes. Both grow and shrink
 * with the box (the words by container width), so they always line up.
 *
 * Colours: a fact one part states wears that part's card colour; shapes and
 * points keep one colour across the parts; lines the working adds are dashed
 * indigo. No mint (green means right after the check) and no yellow but the goal.
 *
 * The lines the working adds (the median, a radius to a touching point, a
 * height) show only once the student has answered (owner, 18 Oct 2026): before
 * that they would give the method away.
 */

// AI_Tutor loads KaTeX lazily (its stylesheet is in main.tsx), so the engine comes from the loader.
import { useKatexEngine, useLoadKatex } from '@/components/ai-companion/katex-loader'
import { useId, useMemo, type CSSProperties, type ReactNode, type SVGProps } from 'react'

import type { DrawingPiece, QuestionDrawing } from '@/lib/qa-break/drawing-types'
import {
    DRAWING_ASKED_SCALE,
    DRAWING_WIDTH,
    LINE_HEIGHT,
    PILL_PAD_X,
    PILL_PAD_Y,
    drawingAskedMarks,
    layDrawing,
    pieceOpacity,
    wordLineHeight,
    type FillKind,
    type Shape,
    type StrokeKind,
    type WordBox,
} from '@/lib/qa-break/drawing-layout'
import { AskedMarkerSvg } from './AskedMarkerSvg'

const STROKES: Record<StrokeKind, SVGProps<SVGPathElement>> = {
    main: { stroke: 'var(--ink)', strokeWidth: 2.4 },
    thin: { stroke: 'var(--ink-2)', strokeWidth: 1.6 },
    added: { stroke: 'var(--indigo)', strokeWidth: 2, strokeDasharray: '7 6' },
    'added-mark': { stroke: 'var(--indigo)', strokeWidth: 1.6 },
    hidden: { stroke: 'var(--ink-2)', strokeWidth: 1.4, strokeDasharray: '5 5' },
    axis: { stroke: 'var(--ink-2)', strokeWidth: 1.6 },
    grid: { stroke: 'var(--line-2)', strokeWidth: 1 },
    pointer: { stroke: 'var(--ink-2)', strokeWidth: 1.2 },
    guide: { stroke: 'var(--ink-2)', strokeWidth: 1.2, strokeDasharray: '3 4' },
    range: { stroke: 'var(--indigo)', strokeWidth: 6 },
    'goal-band': { stroke: 'var(--butter)', strokeWidth: 10 },
    'goal-line': { stroke: 'var(--ink)', strokeWidth: 2 },
}

/** A light indigo, for a region a part names. */
const SHADE = 'color-mix(in srgb, var(--indigo) 13%, var(--paper))'

function fillOf(fill: FillKind | null, ids: { hatch: string }): string {
    switch (fill) {
        case null:
            return 'none'
        case 'shade':
            return SHADE
        case 'hatch':
            return `url(#${ids.hatch})`
        case 'paper':
            return 'var(--paper)'
        case 'solid':
            return 'color-mix(in srgb, var(--indigo) 7%, var(--paper))'
        case 'solid-top':
            return 'color-mix(in srgb, var(--indigo) 4%, var(--paper))'
        case 'solid-side':
            return 'color-mix(in srgb, var(--indigo) 12%, var(--paper))'
        case 'glass':
            return 'color-mix(in srgb, var(--paper-2) 55%, transparent)'
        case 'inside':
            return 'color-mix(in srgb, var(--indigo) 11%, var(--paper))'
        case 'goal':
            return 'var(--butter)'
    }
}

const ARROW_TONE = { ink: 'var(--ink)', axis: 'var(--ink-2)', added: 'var(--indigo)', range: 'var(--indigo)' } as const

function ShapeView({ shape, ids }: { shape: Shape; ids: { hatch: string; sphere: string } }): ReactNode {
    switch (shape.t) {
        case 'path':
            return (
                <path
                    d={shape.d}
                    fill={fillOf(shape.fill, ids)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    {...(shape.stroke ? STROKES[shape.stroke] : { stroke: 'none' })}
                />
            )
        case 'dot': {
            const color = shape.tone === 'range' ? 'var(--indigo)' : 'var(--ink)'
            return shape.hollow ? (
                <circle cx={shape.c[0]} cy={shape.c[1]} r={shape.r} fill="var(--paper)" stroke={color} strokeWidth={2.2} />
            ) : (
                <circle cx={shape.c[0]} cy={shape.c[1]} r={shape.r} fill={color} />
            )
        }
        case 'arrow':
            return (
                <path
                    d={`M0 0 L${-shape.size} ${-shape.size * 0.5} L${-shape.size} ${shape.size * 0.5} Z`}
                    fill={ARROW_TONE[shape.tone]}
                    transform={`translate(${shape.tip[0]} ${shape.tip[1]}) rotate(${(shape.angle * 180) / Math.PI})`}
                />
            )
        case 'sphere':
            return <circle cx={shape.c[0]} cy={shape.c[1]} r={shape.r} fill={`url(#${ids.sphere})`} />
        case 'text':
            // A paper halo, so grid lines never run through a number.
            return (
                <text
                    x={shape.at[0]}
                    y={shape.at[1]}
                    textAnchor={shape.anchor}
                    fontSize={shape.size}
                    fontWeight={shape.bold ? 700 : 600}
                    fill={shape.bold ? 'var(--ink-2)' : 'var(--muted)'}
                    stroke="var(--paper)"
                    strokeWidth={3}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                >
                    {shape.text}
                </text>
            )
    }
}

/** Words with inline `$...$` maths, set like the notes. */
function DrawingWords({ text }: { text: string }) {
    const parts = text.split('$')
    const katex = useKatexEngine()
    useLoadKatex(parts.length > 1)
    return (
        <>
            {parts.map((part, i) =>
                i % 2 === 1 ? (
                    katex ? (
                        <span
                            key={i}
                            className="qa-revision-math"
                            dangerouslySetInnerHTML={{ __html: katex.renderToString(part, { throwOnError: false, strict: 'ignore' }) }}
                        />
                    ) : (
                        <span key={i}>{part}</span>
                    )
                ) : (
                    part
                ),
            )}
        </>
    )
}

/** Words grow with the box: 760 box pixels wide is the drawing at full size. */
const WORDS_CSS = `
.qa-drawing-words { position: absolute; white-space: nowrap; line-height: ${LINE_HEIGHT}; pointer-events: none;
  font-size: calc(var(--qd-size) * 1px); font-size: calc(var(--qd-size) * 100cqw / ${DRAWING_WIDTH}); }
.qa-drawing-words.halo { text-shadow: 0 0 3px var(--paper), 0 0 3px var(--paper), 0 0 2px var(--paper), 0 0 1px var(--paper); }
/* Maths in a label keeps the label's weight, so "40 ft" reads as one thing. Montserrat has
   no bar for |x - 2|, so KaTeX's own font sets it at full height rather than a system stub. */
.qa-drawing-words .katex { white-space: nowrap; font-weight: inherit; }
.qa-drawing-words .qa-revision-math .katex { font-family: 'Montserrat', 'KaTeX_Main', sans-serif; }
/* A crossed-out sign (\\neq) lays KaTeX's slash over its own "=": draw that "=" in KaTeX's font too. */
.qa-drawing-words .katex .mrel:has(.rlap) > .mrel { font-family: 'KaTeX_Main', serif; }
`

function wordStyle(word: WordBox, tints: Record<string, string>, fontScale: number, height: number, opacity: number): CSSProperties {
    const d = word.place.length === 2 ? word.gap * Math.SQRT1_2 : word.gap
    const east = word.place.includes('e')
    const west = word.place.includes('w')
    const south = word.place.includes('s')
    const north = word.place.startsWith('n')
    const x = word.anchor[0] + (east ? d : west ? -d : 0)
    const y = word.anchor[1] + (south ? d : north ? -d : 0)
    const base: CSSProperties = {
        left: `${(x / DRAWING_WIDTH) * 100}%`,
        top: `${(y / height) * 100}%`,
        transform: `translate(${east ? '0' : west ? '-100%' : '-50%'}, ${south ? '0' : north ? '-100%' : '-50%'})`,
        opacity,
        transition: 'opacity 220ms ease',
        lineHeight: wordLineHeight(word.text),
        ['--qd-size' as string]: word.size * fontScale,
    }
    const pill: CSSProperties = { padding: `${PILL_PAD_Y}em ${PILL_PAD_X}em`, borderRadius: 999 }
    switch (word.style) {
        case 'point':
            return { ...base, fontWeight: 700, color: 'var(--ink)' }
        case 'name':
            return { ...base, fontWeight: 600, color: 'var(--muted)' }
        case 'tick':
            return { ...base, fontWeight: 600, color: 'var(--ink-2)' }
        case 'goal':
            return { ...base, ...pill, fontWeight: 700, color: 'var(--ink)', background: 'var(--butter)', border: '1.5px solid var(--ink-2)' }
        case 'fact': {
            // What the working finds reads as working: dashed indigo, no part colour.
            if (word.added) return { ...base, ...pill, fontWeight: 600, color: 'var(--indigo-ink)', background: 'var(--paper)', border: '1px dashed var(--indigo)' }
            const own = word.parts.length === 1 ? tints[word.parts[0]] : undefined
            return { ...base, ...pill, fontWeight: 600, color: 'var(--ink)', background: own ?? 'var(--paper)', border: '1px solid var(--line-3)' }
        }
    }
}

export function QuestionDrawingView({
    drawing,
    active,
    showAll = false,
    activeLabel,
    fontScale = 1,
    partTints = {},
    answered = false,
    revealed,
}: {
    drawing: QuestionDrawing
    /** The part being looked at; null shows every part faded. */
    active: string | null
    /** After the check: the whole drawing, every part drawn in. */
    showAll?: boolean
    /** "Part B", for screen readers. */
    activeLabel?: string
    /** Larger words for a narrow column, where the drawing is shown smaller. */
    fontScale?: number
    /** Each part's card colour, by part id, for the labels of its facts. */
    partTints?: Record<string, string>
    /** The student has answered (after the check, and in the note's "Where to look"):
     *  the lines the working adds show too. Before that they would give the method away
     *  (owner, 18 Oct 2026), so the drawing shows only what the question gives. */
    answered?: boolean
    /** AI_Tutor (18 Dec 2026): while a part is narrated, its pieces appear one by one as the voice
     *  reaches them. A piece this returns false for is hidden; without it, every piece shows. */
    revealed?: (piece: DrawingPiece) => boolean
}) {
    const opacity = (piece: DrawingPiece) => (revealed && !revealed(piece) ? 0 : pieceOpacity(piece, active, showAll))
    const laid = useMemo(() => layDrawing(drawing), [drawing])
    const raw = useId().replace(/[^a-zA-Z0-9]/g, '')
    const ids = { hatch: `qd-hatch-${raw}`, sphere: `qd-sphere-${raw}` }
    const { height } = laid.mapper
    const asked = useMemo(() => drawingAskedMarks(laid), [laid])
    const pieces = laid.pieces.filter((entry) => answered || !entry.piece.added)
    // Before the answer, the words say only what the question gives (owner, 18 Oct 2026).
    const said = answered ? (drawing.answeredLabel ?? drawing.label) : drawing.label
    const label = showAll || !active ? said : `${said} ${activeLabel ?? 'One part'} is drawn in; the others are faded.`

    return (
        <div className="relative mx-auto w-full" style={{ maxWidth: DRAWING_WIDTH, containerType: 'inline-size' }} role="img" aria-label={label}>
            <style href="qa-drawing-words" precedence="default">
                {WORDS_CSS}
            </style>
            <svg viewBox={`0 0 ${DRAWING_WIDTH} ${height}`} className="block h-auto w-full" style={{ fontFamily: 'inherit' }} aria-hidden>
                <defs>
                    <pattern id={ids.hatch} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <rect width={8} height={8} fill="color-mix(in srgb, var(--indigo) 6%, var(--paper))" />
                        <line x1={0} y1={0} x2={0} y2={8} stroke="var(--ink-2)" strokeWidth={1.3} opacity={0.45} />
                    </pattern>
                    <radialGradient id={ids.sphere} cx="0.36" cy="0.32" r="0.75">
                        <stop offset="0" stopColor="var(--paper)" />
                        <stop offset="1" stopColor="color-mix(in srgb, var(--indigo) 22%, var(--paper))" />
                    </radialGradient>
                </defs>
                {/* Lines first, then every axis number and letter on top, so no curve runs through one. */}
                {(['lines', 'numbers'] as const).map((layer) =>
                    pieces.map((entry, i) => (
                        <g key={`${layer}-${i}`} style={{ opacity: opacity(entry.piece), transition: 'opacity 450ms ease' }}>
                            {entry.shapes.map((shape, j) =>
                                (shape.t === 'text') !== (layer === 'numbers') ||
                                // A numbered grid shows only once the student has answered.
                                ('after' in shape && shape.after && !answered) ? null : (
                                    <ShapeView key={j} shape={shape} ids={ids} />
                                ),
                            )}
                        </g>
                    )),
                )}
                {/* "Asked" and an arrow at the goal (owner, 19 Oct 2026): last, so no shape covers it; never faded. */}
                {asked.map((mark, i) => (
                    <AskedMarkerSvg key={`asked-${i}`} goal={mark.goal} place={mark.place ?? { side: 'left', at: (mark.goal[1] + mark.goal[3]) / 2 }} scale={DRAWING_ASKED_SCALE} halo="var(--paper)" />
                ))}
            </svg>
            {pieces.flatMap((entry, i) =>
                entry.words.map((word, j) => (
                    <span
                        key={`${i}-${j}`}
                        className={`qa-drawing-words${word.style === 'point' || word.style === 'name' || word.style === 'tick' ? ' halo' : ''}`}
                        style={wordStyle(word, partTints, fontScale, height, opacity(entry.piece))}
                    >
                        <DrawingWords text={word.text} />
                    </span>
                )),
            )}
        </div>
    )
}
