/**
 * "Asked" and a short arrow pointing at a picture's yellow goal (owner, 19 Oct
 * 2026), drawn inside the picture's SVG. Where it goes is decided by
 * `askedPlace` (`lib/qa-revision/asked-marker.ts`), the same sums the checkers use.
 */

import { ASKED_ARROW, ASKED_GAP, type AskedPlace, type Rect } from '@/lib/qa-break/asked-marker'

const INK = 'var(--ink-2)'

function Head({ x, y, dx, dy }: { x: number; y: number; dx: number; dy: number }) {
    return (
        <path
            d={`M${x - dx * 6 - dy * 4} ${y - dy * 6 - dx * 4} L${x} ${y} L${x - dx * 6 + dy * 4} ${y - dy * 6 + dx * 4}`}
            fill="none"
            stroke={INK}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    )
}

function Word({ x, y, anchor, scale, halo }: { x: number; y: number; anchor: 'start' | 'middle' | 'end'; scale: number; halo?: string }) {
    return (
        <text
            x={x}
            y={y}
            textAnchor={anchor}
            fontSize={12.5 * scale}
            fontWeight={700}
            fill={INK}
            letterSpacing="0.02em"
            {...(halo ? { stroke: halo, strokeWidth: 3.5, strokeLinejoin: 'round' as const, paintOrder: 'stroke' } : {})}
        >
            Asked
        </text>
    )
}

/** `halo`: the picture's paper colour, so a faint grid behind the word stops at its edges. */
export function AskedMarkerSvg({ goal, place, scale = 1, halo }: { goal: Rect; place: AskedPlace; scale?: number; halo?: string }) {
    const [l, t, r, b] = goal
    const { side, at } = place
    const line = (x1: number, y1: number, x2: number, y2: number) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={1.8} strokeLinecap="round" />
    if (side === 'left') {
        const tip = l - 3
        return (
            <g aria-hidden>
                <Word x={tip - ASKED_ARROW - ASKED_GAP} y={at + 4.5 * scale} anchor="end" scale={scale} halo={halo} />
                {line(tip - ASKED_ARROW, at, tip, at)}
                <Head x={tip} y={at} dx={1} dy={0} />
            </g>
        )
    }
    if (side === 'right') {
        const tip = r + 3
        return (
            <g aria-hidden>
                <Word x={tip + ASKED_ARROW + ASKED_GAP} y={at + 4.5 * scale} anchor="start" scale={scale} halo={halo} />
                {line(tip + ASKED_ARROW, at, tip, at)}
                <Head x={tip} y={at} dx={-1} dy={0} />
            </g>
        )
    }
    if (side === 'above') {
        const tip = t - 3
        return (
            <g aria-hidden>
                <Word x={at} y={tip - ASKED_ARROW - 5} anchor="middle" scale={scale} halo={halo} />
                {line(at, tip - ASKED_ARROW, at, tip)}
                <Head x={at} y={tip} dx={0} dy={1} />
            </g>
        )
    }
    const tip = b + 3
    return (
        <g aria-hidden>
            <Word x={at} y={tip + ASKED_ARROW + 15} anchor="middle" scale={scale} halo={halo} />
            {line(at, tip + ASKED_ARROW, at, tip)}
            <Head x={at} y={tip} dx={0} dy={-1} />
        </g>
    )
}
