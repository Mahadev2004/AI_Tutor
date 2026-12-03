'use client'

import { useEffect, type ReactNode } from 'react'

/**
 * Draws one validated Cly visual (server/visuals.mjs) inside a reply. Everything is plain SVG or
 * escaped text built from data; the model never supplies markup or code.
 *
 * A highlight also announces itself with a `cly:highlight` window event, so a host page can mark
 * the same words in the question it shows (see src/App.tsx).
 */
export type ClyHighlight = { type: 'highlight'; target: 'question' | 'passage' | 'option'; option?: string; quote: string; before: string; after: string; note?: string }
type Steps = { type: 'steps'; steps: { title: string; detail?: string }[]; caption?: string }
type NumberLine = { type: 'number_line'; min: number; max: number; points: { value: number; label?: string; open?: boolean }[]; ranges: { from: number; to: number; label?: string }[]; caption?: string }
type Venn = { type: 'venn'; sets: string[]; regions: { sets: number[]; value: string }[]; outside?: string; caption?: string }
type BarChart = { type: 'bar_chart'; bars: { label: string; value: number }[]; unit?: string; caption?: string }
type Geometry = { type: 'geometry'; focus?: boolean; points: { id: string; x: number; y: number; label?: string; highlight?: boolean }[]; segments: { from: string; to: string; label?: string; dashed?: boolean; highlight?: boolean }[]; circles: { center: string; radius: number; label?: string }[]; caption?: string }
type TableVisual = { type: 'table'; columns: string[]; rows: string[][]; active: { row: number; col: number }[]; caption?: string }
type Arrangement = { type: 'arrangement'; layout: 'row' | 'circle'; items: { label: string; active?: boolean }[]; caption?: string }
type Ratio = { type: 'ratio'; groups: { label: string; parts: { label: string; value: number }[] }[]; unit?: string; caption?: string }
type EquationVisual = { type: 'equation'; terms: { label: string; active?: boolean }[]; caption?: string }
export type ClyVisualSpec = ClyHighlight | Steps | NumberLine | Venn | BarChart | Geometry | TableVisual | Arrangement | Ratio | EquationVisual

export const CLY_HIGHLIGHT_EVENT = 'cly:highlight'

const INK = 'rgb(var(--ink, 32 32 37))'
const MUTED = 'rgb(var(--ink-muted, 119 119 129))'
const ACCENT = 'rgb(var(--indigo, 80 54 255))'
const TINT = 'rgb(var(--indigo-tint, 237 240 255))'
const fmt = (value: number) => Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))

function Frame({ caption, label, children }: { caption?: string; label: string; children: ReactNode }) {
  return (
    <figure className="my-1 rounded-xl border border-line bg-paper px-3 py-2.5" aria-label={label}>
      {children}
      {caption ? <figcaption className="mt-1.5 text-xs text-ink-muted">{caption}</figcaption> : null}
    </figure>
  )
}

function Highlight({ visual }: { visual: ClyHighlight }) {
  useEffect(() => {
    try { window.dispatchEvent(new CustomEvent(CLY_HIGHLIGHT_EVENT, { detail: visual })) } catch { /* no window */ }
  }, [visual])
  const where = visual.target === 'option' ? `Option ${visual.option}` : visual.target === 'passage' ? 'Passage' : 'Question'
  return (
    <Frame label={`${where}: highlighted text`}>
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-indigo">{where}</p>
      <p className="mt-1 text-[13px] leading-6 text-ink-2">
        {visual.before}<mark className="rounded bg-indigo-tint px-0.5 font-medium text-ink">{visual.quote}</mark>{visual.after}
      </p>
      {visual.note ? <p className="mt-1 text-xs text-ink-muted">{visual.note}</p> : null}
    </Frame>
  )
}

function StepFlow({ visual }: { visual: Steps }) {
  return (
    <Frame caption={visual.caption} label="Solution steps">
      <ol className="flex flex-wrap items-stretch gap-1.5 text-[12.5px]">
        {visual.steps.map((step, index) => (
          <li key={index} className="flex items-center gap-1.5">
            <span className={`rounded-lg border px-2.5 py-1.5 ${index === visual.steps.length - 1 ? 'border-indigo bg-indigo-tint' : 'border-line-2 bg-paper-2'}`}>
              <span className="font-medium text-ink">{step.title}</span>
              {step.detail ? <span className="block text-[11.5px] text-ink-muted">{step.detail}</span> : null}
            </span>
            {index < visual.steps.length - 1 ? <span aria-hidden className="text-ink-muted">→</span> : null}
          </li>
        ))}
      </ol>
    </Frame>
  )
}

function NumberLineView({ visual }: { visual: NumberLine }) {
  const x = (value: number) => 20 + ((value - visual.min) / (visual.max - visual.min)) * 280
  const ticks = Array.from({ length: 5 }, (_, i) => visual.min + ((visual.max - visual.min) * i) / 4)
  return (
    <Frame caption={visual.caption} label="Number line">
      <svg viewBox="0 0 320 78" className="w-full max-w-sm" role="img">
        <line x1={14} x2={306} y1={40} y2={40} stroke={INK} strokeWidth={1.4} />
        {ticks.map((value, i) => <g key={i}><line x1={x(value)} x2={x(value)} y1={36} y2={44} stroke={MUTED} /><text x={x(value)} y={58} fontSize={10} textAnchor="middle" fill={MUTED}>{fmt(value)}</text></g>)}
        {visual.ranges.map((range, i) => <g key={i}><line x1={x(range.from)} x2={x(range.to)} y1={40} y2={40} stroke={ACCENT} strokeWidth={5} strokeLinecap="round" opacity={0.75} />{range.label ? <text x={(x(range.from) + x(range.to)) / 2} y={74} fontSize={10} textAnchor="middle" fill={ACCENT}>{range.label}</text> : null}</g>)}
        {visual.points.map((point, i) => <g key={i}><circle cx={x(point.value)} cy={40} r={4.5} fill={point.open ? 'white' : ACCENT} stroke={ACCENT} strokeWidth={1.6} />{point.label ? <text x={x(point.value)} y={26} fontSize={10.5} textAnchor="middle" fill={INK}>{point.label}</text> : null}</g>)}
      </svg>
    </Frame>
  )
}

function VennView({ visual }: { visual: Venn }) {
  const three = visual.sets.length === 3
  const centers = three ? [[124, 56], [196, 56], [160, 108]] : [[125, 80], [195, 80]]
  const r = three ? 44 : 58
  // Label position for each region: the mean of its circles' centres, pushed away from the others.
  const spot = (members: number[]) => {
    if (members.length === visual.sets.length) return three ? [160, 75] : [160, 82]
    const inside = members.map(i => centers[i]!)
    const outside = centers.filter((_, i) => !members.includes(i))
    const mx = inside.reduce((t, c) => t + c[0]!, 0) / inside.length
    const my = inside.reduce((t, c) => t + c[1]!, 0) / inside.length
    const ox = outside.reduce((t, c) => t + c[0]!, 0) / outside.length
    const oy = outside.reduce((t, c) => t + c[1]!, 0) / outside.length
    const k = members.length === 1 ? 0.55 : 0.35
    return [mx + (mx - ox) * k, my + (my - oy) * k]
  }
  return (
    <Frame caption={visual.caption} label="Venn diagram">
      <svg viewBox="0 0 320 170" className="w-full max-w-sm" role="img">
        <rect x={4} y={4} width={312} height={162} rx={10} fill="none" stroke="rgb(var(--line-2, 221 221 225))" />
        {centers.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={r} fill={ACCENT} fillOpacity={0.08} stroke={ACCENT} strokeWidth={1.4} />)}
        {visual.sets.map((name, i) => { const [cx, cy] = centers[i]!; const dx = three ? (i === 0 ? -1 : i === 1 ? 1 : 0) : (i === 0 ? -1 : 1); return <text key={i} x={i === 2 ? cx + r + 4 : cx + dx * (r - 6)} y={i === 2 ? cy + r - 6 : cy - r + 4} fontSize={10.5} fontWeight={600} textAnchor={i === 2 ? 'start' : dx < 0 ? 'end' : 'start'} fill={INK}>{name}</text> })}
        {visual.regions.map((region, i) => { const [x, y] = spot(region.sets); return <text key={i} x={x} y={y! + 4} fontSize={12} fontWeight={600} textAnchor="middle" fill={INK}>{region.value}</text> })}
        {visual.outside ? <text x={300} y={156} fontSize={11} textAnchor="end" fill={MUTED}>Neither: {visual.outside}</text> : null}
      </svg>
    </Frame>
  )
}

function BarChartView({ visual }: { visual: BarChart }) {
  const max = Math.max(...visual.bars.map(bar => Math.abs(bar.value)), 1)
  return (
    <Frame caption={visual.caption} label="Bar chart">
      <div className="space-y-1.5">
        {visual.bars.map((bar, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2 text-[12px]">
            <span className="truncate text-ink-2" title={bar.label}>{bar.label}</span>
            <span className="h-3 rounded-sm" style={{ width: `${Math.max(2, (Math.abs(bar.value) / max) * 100)}%`, background: bar.value < 0 ? MUTED : ACCENT }} />
            <span className="tabular-nums text-ink">{fmt(bar.value)}{visual.unit ? ` ${visual.unit}` : ''}</span>
          </div>
        ))}
      </div>
    </Frame>
  )
}

function GeometryView({ visual }: { visual: Geometry }) {
  const at = new Map(visual.points.map(point => [point.id, point]))
  const S = 2.6
  const cx = visual.points.reduce((t, p) => t + p.x, 0) / visual.points.length
  const cy = visual.points.reduce((t, p) => t + p.y, 0) / visual.points.length
  // Segment labels sit just outside the figure, away from its centre, so they do not cover points.
  const labelAt = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const mx = (a.x + b.x) / 2; const my = (a.y + b.y) / 2
    let nx = a.y - b.y; let ny = b.x - a.x
    const length = Math.hypot(nx, ny) || 1
    nx /= length; ny /= length
    if (nx * (mx - cx) + ny * (my - cy) < 0) { nx = -nx; ny = -ny }
    return [(mx + nx * 6) * S, (my + ny * 6) * S + 4]
  }
  return (
    <Frame caption={visual.caption ?? (visual.focus ? 'This step' : 'Sketch, not to scale')} label={visual.focus ? 'Figure for this step' : 'Geometry sketch'}>
      <svg viewBox="-20 -20 300 300" className={`w-full ${visual.focus ? 'max-w-[12rem]' : 'max-w-[16rem]'}`} role="img">
        {visual.circles.map((circle, i) => { const c = at.get(circle.center)!; return <g key={i}><circle cx={c.x * S} cy={c.y * S} r={circle.radius * S} fill={TINT} fillOpacity={0.5} stroke={ACCENT} strokeWidth={1.5} />{circle.label ? <text x={c.x * S} y={(c.y - circle.radius) * S - 5} fontSize={11} textAnchor="middle" fill={ACCENT}>{circle.label}</text> : null}</g> })}
        {visual.segments.map((segment, i) => { const a = at.get(segment.from)!; const b = at.get(segment.to)!; return <g key={i}><line x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} stroke={segment.highlight ? ACCENT : visual.focus ? MUTED : INK} strokeWidth={segment.highlight ? 4 : 1.6} strokeLinecap="round" strokeDasharray={segment.dashed ? '5 4' : undefined} />{segment.label ? <text x={labelAt(a, b)[0]} y={labelAt(a, b)[1]} fontSize={11} textAnchor="middle" fill={ACCENT} paintOrder="stroke" stroke="white" strokeWidth={3}>{segment.label}</text> : null}</g> })}
        {visual.points.map(point => <g key={point.id}><circle cx={point.x * S} cy={point.y * S} r={point.highlight ? 5 : 3.2} fill={point.highlight ? ACCENT : INK} /><text x={point.x * S + 6} y={point.y * S - 6} fontSize={12} fontWeight={600} fill={point.highlight ? ACCENT : INK}>{point.label ?? point.id}</text></g>)}
      </svg>
    </Frame>
  )
}

function TableView({ visual, ask }: { visual: TableVisual; ask?: (label: string) => void }) {
  return <Frame caption={visual.caption} label="Assignment table"><div className="overflow-x-auto"><table className="w-full border-collapse text-left text-xs"><thead><tr>{visual.columns.map((col, i) => <th key={i} scope="col" className="border-b border-line bg-paper-2 p-2">{col}</th>)}</tr></thead><tbody>{visual.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} className={`border-b border-line p-2 ${visual.active.some(a => a.row === r && a.col === c) ? 'bg-indigo-tint font-semibold' : ''}`}><VisualItem label={cell || '—'} context={`row ${r + 1}, column ${visual.columns[c]}: ${cell || 'unknown'}`} ask={ask}/></td>)}</tr>)}</tbody></table></div></Frame>
}
function VisualItem({ label, context, ask }: { label: string; context?: string; ask?: (label: string) => void }) {
  return ask ? <button type="button" className="break-words rounded px-0.5 text-left hover:underline focus-visible:ring-2 focus-visible:ring-indigo" title="Ask Cly about this element" onClick={() => ask(context ?? label)}>{label}</button> : <span>{label}</span>
}
function ArrangementView({ visual, ask }: { visual: Arrangement; ask?: (label: string) => void }) {
  return <Frame caption={visual.caption} label={visual.layout === 'circle' ? 'Clockwise seating arrangement' : 'Ordering arrangement'}>{visual.layout === 'circle' ? <svg viewBox="0 0 280 260" className="mx-auto w-full max-w-xs" aria-label="Clockwise arrangement" role="img"><circle cx={140} cy={130} r={79} fill="none" stroke={MUTED} strokeDasharray="4 4"/>{visual.items.map((item, i) => { const angle = -Math.PI/2 + i * 2 * Math.PI / visual.items.length; const x = 140 + 99*Math.cos(angle); const y = 130 + 99*Math.sin(angle); return <g key={i}><circle cx={x} cy={y} r={17} fill={item.active ? TINT : 'white'} stroke={item.active ? ACCENT : MUTED}/><text x={x} y={y+4} fontSize={10} textAnchor="middle" fill={INK}>{i+1}</text></g> })}</svg> : null}<ol className="flex flex-wrap gap-2">{visual.items.map((item,i) => <li key={i} className={`rounded-lg border px-2 py-1 text-xs ${item.active ? 'border-indigo bg-indigo-tint' : 'border-line-2'}`}><span className="mr-1 text-ink-muted">{i+1}.</span><VisualItem label={item.label} context={`position ${i+1}: ${item.label}`} ask={ask}/></li>)}</ol></Frame>
}
function RatioView({ visual, ask }: { visual: Ratio; ask?: (label: string) => void }) {
  const palette = ['#4f46e5','#0f766e','#b45309','#be185d','#475569','#7c3aed']
  const max = Math.max(...visual.groups.map(g => g.parts.reduce((sum,p)=>sum+p.value,0)))
  return <Frame caption={visual.caption} label="Ratio and mixture model"><div className="space-y-3">{visual.groups.map((group,i) => <div key={i}><div className="text-xs font-semibold">{group.label}</div><div className="my-1 flex h-5 overflow-hidden rounded border border-line" style={{width: `${group.parts.reduce((s,p)=>s+p.value,0)/max*100}%`}}>{group.parts.map((p,j)=><div key={j} style={{flexGrow:p.value,flexBasis:0,minWidth:0,background:palette[j]}} title={`${p.label}: ${p.value}`}/>)}</div><div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">{group.parts.map((p,j)=><span key={j} className="flex items-center gap-1"><span aria-hidden style={{background:palette[j]}} className="inline-block h-2 w-2 rounded-sm"/><VisualItem label={`${p.label}: ${fmt(p.value)}${visual.unit ? ' '+visual.unit : ''}`} context={`${group.label}, ${p.label}: ${p.value} ${visual.unit ?? ''}`} ask={ask}/></span>)}</div></div>)}</div></Frame>
}
function EquationView({ visual, ask }: { visual: EquationVisual; ask?: (label: string) => void }) {
  return <Frame caption={visual.caption} label="Highlighted equation"><div className="flex flex-wrap items-baseline gap-1 font-mono text-sm">{visual.terms.map((term,i)=><span key={i} className={term.active ? 'rounded bg-indigo-tint px-1 font-semibold ring-1 ring-indigo/40' : ''}><VisualItem label={term.label} ask={ask}/></span>)}</div></Frame>
}

/** Parses a ```cly-visual block; returns null for anything unexpected. */
export function parseClyVisual(source: string): ClyVisualSpec | null {
  try {
    const value = JSON.parse(source) as ClyVisualSpec
    return value && typeof value === 'object' && typeof value.type === 'string' ? value : null
  } catch { return null }
}

export function ClyVisual({ visual, onAsk }: { visual: ClyVisualSpec; onAsk?: (label: string) => void }) {
  try {
    if (visual.type === 'table' && Array.isArray(visual.columns) && Array.isArray(visual.rows) && Array.isArray(visual.active) && visual.rows.every(row => Array.isArray(row) && row.length === visual.columns.length)) return <TableView visual={visual} ask={onAsk} />
    if (visual.type === 'arrangement' && Array.isArray(visual.items) && visual.items.length > 1) return <ArrangementView visual={visual} ask={onAsk} />
    if (visual.type === 'ratio' && Array.isArray(visual.groups) && visual.groups.length && visual.groups.every(g => Array.isArray(g.parts) && g.parts.length && g.parts.some(p => p.value > 0))) return <RatioView visual={visual} ask={onAsk} />
    if (visual.type === 'equation' && Array.isArray(visual.terms)) return <EquationView visual={visual} ask={onAsk} />
    if (visual.type === 'highlight') return <Highlight visual={visual} />
    if (visual.type === 'steps' && Array.isArray(visual.steps)) return <StepFlow visual={visual} />
    if (visual.type === 'number_line' && Array.isArray(visual.points)) return <NumberLineView visual={visual} />
    if (visual.type === 'venn' && Array.isArray(visual.sets)) return <VennView visual={visual} />
    if (visual.type === 'bar_chart' && Array.isArray(visual.bars)) return <BarChartView visual={visual} />
    if (visual.type === 'geometry' && Array.isArray(visual.points)) return <GeometryView visual={visual} />
  } catch { /* fall through */ }
  return null
}
