import { memo, useMemo, type ReactNode } from 'react'
import type { PlantKind } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { LIVE } from '../Plant'
import type { Tone } from '../FocusScene'
import { BLOCK, hash, isReserved, PARK, RIVER_BX, STRIDE, BUILDING_NAMES, type BuildingKind, type Placed, type Season, type TownLayout } from './model'
import { hasReward } from './progress'

/* Phố Mực vẽ isometric bằng SVG thuần: ô cỏ, đường, sông + cầu, công viên, công trình.
 * Ngày/đêm theo giờ thật, mùa theo tháng. Không ảnh, không thư viện. */

const HW = 16
const HH = 8
type Pt = [number, number]
const iso = (x: number, y: number): Pt => [(x - y) * HW, (x + y) * HH]
const P = (...pts: Pt[]) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
const m4 = (v: number) => ((v % STRIDE) + STRIDE) % STRIDE
const up = (p: Pt, h: number): Pt => [p[0], p[1] - h]
const lerpPt = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/* ---------- Màu ---------- */

function hex(c: string) {
  const n = parseInt(c.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** pha màu a về phía b một phần t */
function mix(a: string, b: string, t: number) {
  const x = hex(a)
  const y = hex(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

const GRASS: Record<Season, [string, string]> = {
  spring: ['#a9d68e', '#9fd083'],
  summer: ['#8fca7c', '#86c273'],
  autumn: ['#cdb878', '#c5ae6c'],
  winter: ['#d3dfd0', '#cbd8c7'],
}
const NIGHT = '#141a2e'
const darkness: Record<Tone, number> = { dawn: 0.18, day: 0, dusk: 0.32, night: 0.62, rest: 0.05 }

interface Pal {
  n: number
  shade: (c: string) => string
  lit: boolean
}
const palette = (tone: Tone): Pal => {
  const n = darkness[tone]
  return { n, shade: (c) => (n ? mix(c, NIGHT, n) : c), lit: n >= 0.3 }
}

const WALLS: [string, string][] = [
  ['#f2e9db', '#dccfbc'],
  ['#efe2d2', '#d6c4ae'],
  ['#e9e4da', '#cfc8ba'],
  ['#f3e4cf', '#dbc6a8'],
]

/* ---------- Khối hình học ---------- */

interface BoxGeo {
  N: Pt
  E: Pt
  S: Pt
  W: Pt
  h: number
}
const geo = (c: Pt, f: number, h: number, dx = 0, dy = 0): BoxGeo => {
  const cx = c[0] + dx
  const cy = c[1] + dy
  const hw = HW * f
  const hh = HH * f
  return { N: [cx, cy - hh], E: [cx + hw, cy], S: [cx, cy + hh], W: [cx - hw, cy], h }
}
/** điểm trên mặt trái (W→S) / mặt phải (S→E): u dọc theo cạnh, v độ cao */
const onL = (g: BoxGeo, u: number, v: number) => up(lerpPt(g.W, g.S, u), v)
const onR = (g: BoxGeo, u: number, v: number) => up(lerpPt(g.S, g.E, u), v)
const quad = (f: (u: number, v: number) => Pt, u1: number, u2: number, v1: number, v2: number) => P(f(u1, v1), f(u2, v1), f(u2, v2), f(u1, v2))

function Box({ g, l, r, top }: { g: BoxGeo; l: string; r: string; top: string }) {
  const { N, E, S, W, h } = g
  return (
    <>
      <polygon points={P(W, S, up(S, h), up(W, h))} fill={l} />
      <polygon points={P(S, E, up(E, h), up(S, h))} fill={r} />
      <polygon points={P(up(N, h), up(E, h), up(S, h), up(W, h))} fill={top} />
    </>
  )
}
function Pyramid({ g, rh, l, r }: { g: BoxGeo; rh: number; l: string; r: string }) {
  const { N, E, S, W, h } = g
  const a: Pt = [(W[0] + E[0]) / 2, (N[1] + S[1]) / 2 - h - rh]
  return (
    <>
      <polygon points={P(up(W, h), up(N, h), a)} fill={r} />
      <polygon points={P(up(N, h), up(E, h), a)} fill={l} />
      <polygon points={P(up(W, h), up(S, h), a)} fill={l} />
      <polygon points={P(up(S, h), up(E, h), a)} fill={r} />
    </>
  )
}

/* ---------- Công trình ---------- */

function Building({ b, c, pal }: { b: Placed; c: Pt; pal: Pal }) {
  const seed = hash(b.session.id)
  const [wl, wr] = WALLS[seed % WALLS.length]
  const L = pal.shade(wl)
  const R = pal.shade(wr)
  const roof = pal.shade(b.district.color)
  const roofD = pal.shade(mix(b.district.color, '#000000', 0.22))
  const glass = pal.lit ? '#ffd27a' : pal.shade('#9fbccc')
  const door = pal.shade('#7a5a40')
  const flat = pal.shade('#cbbfae')

  const win = (g: BoxGeo, side: 'L' | 'R', u1: number, u2: number, v1: number, v2: number, fill = glass) => <polygon points={quad(side === 'L' ? (u, v) => onL(g, u, v) : (u, v) => onR(g, u, v), u1, u2, v1, v2)} fill={fill} />

  switch (b.kind) {
    case 'house': {
      const g = geo(c, 0.62, 9)
      return (
        <>
          <Box g={g} l={L} r={R} top={L} />
          {win(g, 'L', 0.2, 0.42, 0, 6, door)}
          {win(g, 'R', 0.3, 0.6, 3.5, 7)}
          <Pyramid g={g} rh={8} l={roof} r={roofD} />
        </>
      )
    }
    case 'shop':
    case 'cafe': {
      const g = geo(c, b.kind === 'shop' ? 0.72 : 0.64, b.kind === 'shop' ? 11 : 9)
      const stripes = [0, 1, 2, 3, 4, 5]
      return (
        <>
          <Box g={g} l={L} r={R} top={flat} />
          {win(g, 'L', 0.12, 0.88, 1, g.h - 4)}
          {win(g, 'R', 0.15, 0.4, 0, 6, door)}
          {win(g, 'R', 0.5, 0.85, 2.5, 6.5)}
          {stripes.map((i) => (
            <polygon key={i} points={P(onL(g, i / 6, g.h - 1), onL(g, (i + 1) / 6, g.h - 1), lerpPt(onL(g, (i + 1) / 6, g.h - 4), [c[0] - 4, c[1] + 6], 0.25), lerpPt(onL(g, i / 6, g.h - 4), [c[0] - 4, c[1] + 6], 0.25))} fill={i % 2 ? pal.shade('#f7f1e6') : roof} />
          ))}
          {b.kind === 'cafe' && (
            <g>
              <line x1={c[0] + 9} y1={c[1] + 5} x2={c[0] + 9} y2={c[1] - 3} stroke={pal.shade('#6b5a48')} strokeWidth={0.8} />
              <ellipse cx={c[0] + 9} cy={c[1] - 3.5} rx={4.5} ry={1.8} fill={roof} />
            </g>
          )}
        </>
      )
    }
    case 'bookshop': {
      const g = geo(c, 0.7, 13)
      const books = ['#c0573f', '#3f6fb0', '#d4a017', '#4f9a5a', '#8a5fb0']
      return (
        <>
          <Box g={g} l={L} r={R} top={L} />
          {win(g, 'L', 0.1, 0.9, 1.5, 7, pal.shade('#efe3cf'))}
          {books.map((bk, i) => win(g, 'L', 0.14 + i * 0.15, 0.26 + i * 0.15, 2, 6, pal.shade(bk)))}
          {win(g, 'R', 0.2, 0.45, 0, 6.5, door)}
          {win(g, 'R', 0.55, 0.85, 8, 11)}
          <Pyramid g={g} rh={5} l={roof} r={roofD} />
        </>
      )
    }
    case 'school': {
      const g = geo(c, 0.9, 13)
      const t = geo(c, 0.24, 8, 0, -13)
      return (
        <>
          <Box g={g} l={L} r={R} top={L} />
          {[0.1, 0.32, 0.68].map((u) => win(g, 'L', u, u + 0.16, 5, 10))}
          {win(g, 'L', 0.5, 0.62, 0, 7, door)}
          {[0.12, 0.42, 0.72].map((u) => win(g, 'R', u, u + 0.16, 5, 10))}
          <Pyramid g={g} rh={7} l={roof} r={roofD} />
          <Box g={t} l={L} r={R} top={L} />
          {win(t, 'L', 0.25, 0.75, 2, 6, pal.shade('#d9a84a'))}
          <Pyramid g={t} rh={6} l={roof} r={roofD} />
          <line x1={c[0]} y1={c[1] - 34} x2={c[0]} y2={c[1] - 42} stroke={pal.shade('#6b5a48')} strokeWidth={0.7} />
          <polygon points={P([c[0], c[1] - 42], [c[0] + 5, c[1] - 40.5], [c[0], c[1] - 39])} fill={pal.shade('#c0573f')} />
        </>
      )
    }
    case 'station': {
      const g = geo(c, 0.92, 9)
      const top = up(lerpPt(g.W, g.E, 0.5), g.h)
      return (
        <>
          <Box g={g} l={L} r={R} top={flat} />
          {[0.08, 0.3, 0.52, 0.74].map((u) => win(g, 'L', u, u + 0.14, 1, 6.5))}
          {win(g, 'R', 0.35, 0.65, 0, 7, door)}
          <path d={`M${up(g.W, g.h)[0]} ${up(g.W, g.h)[1]} Q ${top[0]} ${top[1] - 14} ${up(g.E, g.h)[0]} ${up(g.E, g.h)[1]}`} fill={roof} />
          <path d={`M${up(g.S, g.h)[0] - 10} ${up(g.S, g.h)[1] - 4} Q ${top[0]} ${top[1] - 10} ${up(g.S, g.h)[0] + 10} ${up(g.S, g.h)[1] - 4}`} fill="none" stroke={roofD} strokeWidth={0.8} />
          <circle cx={top[0]} cy={top[1] - 6} r={2.6} fill={pal.shade('#fbf7ef')} stroke={roofD} strokeWidth={0.6} />
        </>
      )
    }
    case 'library': {
      const g = geo(c, 0.86, 15)
      const d = up([c[0], c[1]], 15)
      return (
        <>
          <Box g={g} l={L} r={R} top={flat} />
          {[0.12, 0.3, 0.48, 0.66, 0.84].map((u) => (
            <polygon key={u} points={quad((uu, v) => onL(g, uu, v), u - 0.035, u + 0.035, 0, 11)} fill={pal.shade('#fbf7ef')} />
          ))}
          {win(g, 'L', 0.36, 0.42, 0, 7, door)}
          <polygon points={P(onL(g, 0.02, 11), onL(g, 0.98, 11), onL(g, 0.5, 15.5))} fill={roof} />
          {[0.15, 0.45, 0.75].map((u) => win(g, 'R', u, u + 0.14, 4, 10))}
          <ellipse cx={d[0]} cy={d[1]} rx={7} ry={3.5} fill={roofD} />
          <path d={`M${d[0] - 6} ${d[1]} a 6 6 0 0 1 12 0z`} fill={roof} />
        </>
      )
    }
    case 'clocktower': {
      const g = geo(c, 0.42, 36)
      const fl = onL(g, 0.5, 29)
      const fr = onR(g, 0.5, 29)
      return (
        <>
          <Box g={g} l={L} r={R} top={L} />
          {win(g, 'L', 0.3, 0.7, 0, 8, door)}
          {[12, 20].map((v) => win(g, 'R', 0.35, 0.65, v, v + 4))}
          <ellipse cx={fl[0]} cy={fl[1]} rx={2.8} ry={3.2} fill={pal.shade('#fbf7ef')} stroke={roofD} strokeWidth={0.5} />
          <line x1={fl[0]} y1={fl[1]} x2={fl[0]} y2={fl[1] - 2} stroke={roofD} strokeWidth={0.5} />
          <line x1={fl[0]} y1={fl[1]} x2={fl[0] + 1.4} y2={fl[1] + 0.6} stroke={roofD} strokeWidth={0.5} />
          <ellipse cx={fr[0]} cy={fr[1]} rx={2.8} ry={3.2} fill={pal.shade('#efe6d6')} stroke={roofD} strokeWidth={0.5} />
          <Pyramid g={g} rh={13} l={roof} r={roofD} />
        </>
      )
    }
    case 'observatory': {
      const g = geo(c, 0.72, 12)
      const d = up([c[0], c[1]], 12)
      return (
        <>
          <Box g={g} l={L} r={R} top={flat} />
          {win(g, 'L', 0.4, 0.6, 0, 7, door)}
          {win(g, 'R', 0.3, 0.7, 4, 8)}
          <path d={`M${d[0] - 9} ${d[1]} a 9 9 0 0 1 18 0z`} fill={pal.shade('#e8e3da')} />
          <path d={`M${d[0] - 9} ${d[1]} a 9 9 0 0 1 9 -9 v 9z`} fill={pal.shade('#d4cdc1')} />
          <path d={`M${d[0] + 1} ${d[1] - 9} l 3 0.6 l -1 8.4 h -2.4z`} fill={pal.lit ? '#ffd27a' : pal.shade('#3a3f52')} />
          <line x1={d[0] + 2} y1={d[1] - 6} x2={d[0] + 8} y2={d[1] - 13} stroke={roofD} strokeWidth={1.4} strokeLinecap="round" />
        </>
      )
    }
    case 'ruin': {
      const a = geo(c, 0.3, 5, -4, 1)
      const bb = geo(c, 0.24, 3, 5, 2)
      const rub = pal.shade('#a39a8c')
      return (
        <>
          <Box g={a} l={pal.shade('#cfc5b6')} r={pal.shade('#b7ac9b')} top={pal.shade('#d8cfc1')} />
          <polygon points={P(up(a.W, a.h), up(a.S, a.h), up(a.S, a.h + 2), up(lerpPt(a.W, a.S, 0.4), a.h + 3.5))} fill={pal.shade('#cfc5b6')} />
          <Box g={bb} l={pal.shade('#cfc5b6')} r={pal.shade('#b7ac9b')} top={pal.shade('#d8cfc1')} />
          {[
            [-1, 5, 1.6],
            [3, 6, 1.2],
            [7, 4, 1.4],
            [-6, 4, 1.1],
            [1, 3, 0.9],
          ].map(([dx, dy, r], i) => (
            <circle key={i} cx={c[0] + dx} cy={c[1] + dy} r={r} fill={i % 2 ? rub : pal.shade('#8f8576')} />
          ))}
        </>
      )
    }
  }
}

/** Chiều cao (để vẽ giàn giáo) */
const HEIGHT: Record<BuildingKind, number> = { house: 17, shop: 11, cafe: 9, bookshop: 18, school: 28, station: 14, library: 22, clocktower: 49, observatory: 21, ruin: 6 }

function Scaffold({ c, kind }: { c: Pt; kind: BuildingKind }) {
  const h = HEIGHT[kind] + 3
  const w = HW * 0.95
  const col = '#a8825c'
  return (
    <g className="town-scaffold" stroke={col} strokeWidth={0.7} fill="none">
      {[-w, 0, w].map((dx) => (
        <line key={dx} x1={c[0] + dx} y1={c[1] + (dx ? 0 : HH * 0.95)} x2={c[0] + dx} y2={c[1] - h + (dx ? 0 : HH * 0.95)} />
      ))}
      {[0.3, 0.6, 0.9].map((t) => (
        <polyline key={t} points={P([c[0] - w, c[1] - h * t], [c[0], c[1] + HH * 0.95 - h * t], [c[0] + w, c[1] - h * t])} />
      ))}
    </g>
  )
}

/* ---------- Cây, đèn, trang trí ---------- */

function crown(kind: PlantKind, season: Season, blossom: boolean) {
  if (blossom) return '#f3a9c2'
  const base = LIVE[kind]?.leaf ?? '#5cc26b'
  if (season === 'autumn') return mix(base, '#d9853a', 0.65)
  if (season === 'winter') return mix(base, '#eef2f3', 0.6)
  if (season === 'spring') return mix(base, '#b8e08f', 0.2)
  return base
}
function Tree({ c, kind, season, blossom, pal, s = 1 }: { c: Pt; kind: PlantKind; season: Season; blossom: boolean; pal: Pal; s?: number }) {
  const col = pal.shade(crown(kind, season, blossom))
  const dark = pal.shade(mix(crown(kind, season, blossom), '#000000', 0.18))
  return (
    <g>
      <ellipse cx={c[0]} cy={c[1] + 1} rx={4.5 * s} ry={2 * s} fill="#000" opacity={0.08} />
      <line x1={c[0]} y1={c[1]} x2={c[0]} y2={c[1] - 8 * s} stroke={pal.shade('#7a5a3a')} strokeWidth={1.6 * s} strokeLinecap="round" />
      {kind === 'pine' || kind === 'bamboo' ? (
        <polygon points={P([c[0] - 5 * s, c[1] - 5 * s], [c[0], c[1] - 19 * s], [c[0] + 5 * s, c[1] - 5 * s])} fill={col} />
      ) : (
        <>
          <circle cx={c[0] - 2 * s} cy={c[1] - 10 * s} r={4.6 * s} fill={dark} />
          <circle cx={c[0] + 1.5 * s} cy={c[1] - 12 * s} r={4.8 * s} fill={col} />
        </>
      )}
    </g>
  )
}

function Lamp({ c, pal, lanterns }: { c: Pt; pal: Pal; lanterns: boolean }) {
  const top: Pt = [c[0], c[1] - 13]
  return (
    <g>
      {pal.lit && <circle cx={top[0]} cy={top[1]} r={9} fill="#ffd27a" opacity={0.22} />}
      {pal.lit && <ellipse cx={c[0]} cy={c[1]} rx={9} ry={4.5} fill="#ffd27a" opacity={0.12} />}
      <line x1={c[0]} y1={c[1]} x2={top[0]} y2={top[1]} stroke={pal.shade('#4a4f5c')} strokeWidth={0.9} />
      <circle cx={top[0]} cy={top[1]} r={1.6} fill={pal.lit ? '#ffe2a0' : pal.shade('#e9e4d8')} />
      {lanterns &&
        [-6, -3, 3, 6].map((dx, i) => <circle key={dx} cx={c[0] + dx} cy={top[1] + 3 + Math.abs(dx) * 0.4} r={1.1} fill={i % 2 ? '#e0603a' : '#f3a43c'} opacity={pal.lit ? 1 : 0.85} />)}
    </g>
  )
}

/* ---------- Bản đồ ---------- */

export interface TownProps {
  layout: TownLayout
  tone: Tone
  season: Season
  level: number
  dormant: boolean
  /** cây trong công viên (loài từ các phiên gần đây) */
  parkTrees: PlantKind[]
  selected: string | null
  onSelect: (id: string | null) => void
  /** id phiên vừa dựng — chạy hoạt ảnh giàn giáo */
  freshId: string | null
  still: boolean
  className?: string
}

export const Town = memo(function Town({ layout, tone, season, level, dormant, parkTrees, selected, onSelect, freshId, still, className }: TownProps) {
  const pal = palette(tone)
  const { minBx, maxBx, minBy, maxBy } = layout.bounds
  const x0 = minBx * STRIDE - 1
  const x1 = maxBx * STRIDE + BLOCK
  const y0 = minBy * STRIDE - 1
  const y1 = maxBy * STRIDE + BLOCK
  const blossom = hasReward(level, 'blossom')
  const lamps = hasReward(level, 'lamp')
  const lanterns = hasReward(level, 'lanterns')

  const ground = useMemo(() => {
    const tiles: ReactNode[] = []
    const [g1, g2] = GRASS[season]
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const bx = Math.floor(x / STRIDE)
        const by = Math.floor(y / STRIDE)
        const road = m4(x) === BLOCK || m4(y) === BLOCK
        const river = bx === RIVER_BX && m4(x) < BLOCK
        const park = bx === PARK[0] && by === PARK[1] && !road
        let fill: string
        if (river && m4(y) === BLOCK) fill = '#b48c62'
        else if (river) fill = season === 'winter' ? '#bcd8e6' : '#7fb7d6'
        else if (road) fill = season === 'winter' ? '#d9d5cf' : '#cfc6b6'
        else if (park) fill = (x + y) % 2 ? mix(g1, '#5fae62', 0.25) : mix(g2, '#5fae62', 0.25)
        else fill = (x + y) % 2 ? g1 : g2
        tiles.push(<polygon key={`${x},${y}`} points={P(iso(x, y), iso(x + 1, y), iso(x + 1, y + 1), iso(x, y + 1))} fill={pal.shade(fill)} />)
        // lan can cầu
        if (river && m4(y) === BLOCK)
          tiles.push(
            <g key={`r${x},${y}`} stroke={pal.shade('#7f5d40')} strokeWidth={0.6}>
              <line x1={iso(x, y)[0]} y1={iso(x, y)[1] - 2} x2={iso(x + 1, y)[0]} y2={iso(x + 1, y)[1] - 2} />
              <line x1={iso(x, y + 1)[0]} y1={iso(x, y + 1)[1] - 2} x2={iso(x + 1, y + 1)[0]} y2={iso(x + 1, y + 1)[1] - 2} />
            </g>,
          )
        else if (river && (x + y) % 3 === 0) {
          const c = iso(x + 0.5, y + 0.5)
          tiles.push(<path key={`w${x},${y}`} className="town-water" d={`M${c[0] - 5} ${c[1]} q 2.5 -1.5 5 0 t 5 0`} stroke="#fff" strokeWidth={0.6} fill="none" opacity={0.45} />)
        }
      }
    return tiles
  }, [x0, x1, y0, y1, season, pal.n]) // eslint-disable-line react-hooks/exhaustive-deps

  // viền khu phố (màu môn) quanh mỗi khối
  const blockEdges = layout.blocks.map(({ district, bx, by }) => {
    const ax = bx * STRIDE
    const ay = by * STRIDE
    return (
      <polygon
        key={`${bx},${by}`}
        points={P(iso(ax, ay), iso(ax + BLOCK, ay), iso(ax + BLOCK, ay + BLOCK), iso(ax, ay + BLOCK))}
        fill={district.color}
        fillOpacity={0.1}
        stroke={district.color}
        strokeOpacity={0.55}
        strokeWidth={0.8}
      />
    )
  })

  // vật thể xếp theo chiều sâu
  const things: { d: number; node: ReactNode }[] = []
  for (const b of layout.buildings) {
    const c = iso(b.x + 0.5, b.y + 0.5)
    const fresh = b.session.id === freshId
    const sel = b.session.id === selected
    things.push({
      d: b.x + b.y + 0.5,
      node: (
        <g
          key={b.session.id}
          className={cn('town-b', fresh && 'town-new')}
          role="button"
          tabIndex={0}
          aria-label={`${BUILDING_NAMES[b.kind]} · ${b.district.name}`}
          aria-pressed={sel}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(sel ? null : b.session.id)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(sel ? null : b.session.id)
            }
          }}
        >
          <polygon
            className="town-sel"
            points={P(iso(b.x, b.y), iso(b.x + 1, b.y), iso(b.x + 1, b.y + 1), iso(b.x, b.y + 1))}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={1.4}
            opacity={sel ? 1 : 0}
          />
          <ellipse cx={c[0]} cy={c[1] + 1} rx={HW * 0.7} ry={HH * 0.6} fill="#000" opacity={0.07} />
          <g className="town-body">
            <Building b={b} c={c} pal={pal} />
          </g>
          {fresh && !still && <Scaffold c={c} kind={b.kind} />}
          {fresh && !still && <ellipse className="town-dust" cx={c[0]} cy={c[1] + 2} rx={HW * 0.9} ry={HH * 0.7} fill="#d8cbb6" opacity={0} />}
        </g>
      ),
    })
  }

  // công viên: khối (0,0)
  const px = PARK[0] * STRIDE
  const py = PARK[1] * STRIDE
  const trees = parkTrees.length ? parkTrees : (['sprout', 'pine', 'maple'] as PlantKind[])
  const parkSpots: [number, number][] = [
    [0, 0],
    [2, 0],
    [0, 2],
    [2, 2],
    [1, 0],
    [0, 1],
    [2, 1],
    [1, 2],
  ]
  parkSpots.forEach(([lx, ly], i) => {
    const c = iso(px + lx + 0.5, py + ly + 0.5)
    const d = px + py + lx + ly + 0.5
    if (i === 0 && hasReward(level, 'statue')) {
      things.push({
        d,
        node: (
          <g key="statue">
            <Box g={geo(c, 0.4, 4)} l={pal.shade('#d8d1c4')} r={pal.shade('#bfb7a8')} top={pal.shade('#e6e0d4')} />
            <path d={`M${c[0] - 3} ${c[1] - 4} q 0 -7 3 -9 q 3 2 3 9z`} fill={pal.shade('#3a3550')} />
            <rect x={c[0] - 1.2} y={c[1] - 16} width={2.4} height={3} fill={pal.shade('#3a3550')} />
          </g>
        ),
      })
      return
    }
    if (i >= 4 && hasReward(level, 'bench') && i % 2 === 0) {
      things.push({
        d,
        node: (
          <g key={`bench${i}`} stroke={pal.shade('#7f5d40')} strokeWidth={1.2} strokeLinecap="round">
            <line x1={c[0] - 5} y1={c[1] - 2.5} x2={c[0] + 5} y2={c[1] + 2.5} />
            <line x1={c[0] - 5} y1={c[1] - 5} x2={c[0] + 5} y2={c[1]} />
          </g>
        ),
      })
      return
    }
    if (i >= 4 && hasReward(level, 'flowerbed')) {
      things.push({
        d,
        node: (
          <g key={`flower${i}`}>
            <ellipse cx={c[0]} cy={c[1]} rx={7} ry={3.5} fill={pal.shade('#7a5a3a')} />
            {[-4, -1.5, 1.5, 4].map((dx, j) => (
              <circle key={dx} cx={c[0] + dx} cy={c[1] - 1 - (j % 2)} r={1.3} fill={pal.shade(['#ef4b5b', '#f9c22e', '#f6a9c4', '#9a7ad6'][j])} />
            ))}
          </g>
        ),
      })
      return
    }
    things.push({ d, node: <Tree key={`tree${i}`} c={c} kind={trees[i % trees.length]} season={season} blossom={blossom} pal={pal} s={i < 4 ? 1 : 0.8} /> })
  })
  {
    const c = iso(px + 1.5, py + 1.5)
    things.push({
      d: px + py + 2.5,
      node: hasReward(level, 'fountain') ? (
        <g key="fountain">
          <ellipse cx={c[0]} cy={c[1]} rx={11} ry={5.5} fill={pal.shade('#cfc5b6')} />
          <ellipse cx={c[0]} cy={c[1] - 0.6} rx={9} ry={4.4} fill={pal.shade('#7fb7d6')} />
          <rect x={c[0] - 1.2} y={c[1] - 9} width={2.4} height={8} fill={pal.shade('#cfc5b6')} />
          <path className="town-water" d={`M${c[0]} ${c[1] - 9} q -4 -3 -6 4 M${c[0]} ${c[1] - 9} q 4 -3 6 4`} stroke="#fff" strokeWidth={0.8} fill="none" />
        </g>
      ) : (
        <Tree key="bigtree" c={c} kind={trees[0]} season={season} blossom={blossom} pal={pal} s={1.3} />
      ),
    })
  }

  // khối chưa ai dựng: vài cây mọc tự nhiên cho phố đỡ trống
  const claimed = new Set(layout.blocks.map((b) => `${b.bx},${b.by}`))
  const wild = new Set<string>()
  for (let bx = minBx; bx <= maxBx; bx++)
    for (let by = minBy; by <= maxBy; by++) {
      if (claimed.has(`${bx},${by}`) || isReserved([bx, by])) continue
      const h = hash(`${bx},${by}`)
      const spots = 1 + (h % 3)
      for (let k = 0; k < spots; k++) {
        const lx = (h >>> (k * 4)) % BLOCK
        const ly = (h >>> (k * 4 + 2)) % BLOCK
        const x = bx * STRIDE + lx
        const y = by * STRIDE + ly
        if (wild.has(`${x},${y}`)) continue
        wild.add(`${x},${y}`)
        const c = iso(x + 0.5, y + 0.5)
        const kind = (['pine', 'sprout', 'maple'] as PlantKind[])[(h >>> (k * 3)) % 3]
        things.push({ d: x + y + 0.5, node: <Tree key={`wild${x},${y}`} c={c} kind={kind} season={season} blossom={false} pal={pal} s={0.85} /> })
      }
    }

  if (lamps)
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        if (m4(x) !== BLOCK || m4(y) !== BLOCK) continue
        const c = iso(x + 0.15, y + 0.15)
        things.push({ d: x + y + 0.2, node: <Lamp key={`lamp${x},${y}`} c={c} pal={pal} lanterns={lanterns} /> })
      }

  things.sort((a, b) => a.d - b.d)

  // khung nhìn
  const top = iso(x0, y0)
  const right = iso(x1 + 1, y0)
  const bottom = iso(x1 + 1, y1 + 1)
  const left = iso(x0, y1 + 1)
  const depth = 7
  const vb = { x: left[0] - 6, y: top[1] - 56, w: right[0] - left[0] + 12, h: bottom[1] - top[1] + depth + 62 }

  return (
    <svg
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      className={cn('town-svg block h-auto w-full select-none', still && 'is-still', className)}
      style={dormant ? { filter: 'grayscale(.55) brightness(.97)' } : undefined}
      onClick={() => onSelect(null)}
      role="group"
      aria-label="Bản đồ Phố Mực"
    >
      <polygon points={P(left, bottom, up(bottom, -depth), up(left, -depth))} fill={pal.shade(season === 'winter' ? '#b9a48c' : '#9b7451')} />
      <polygon points={P(bottom, right, up(right, -depth), up(bottom, -depth))} fill={pal.shade(season === 'winter' ? '#a08b74' : '#7f5d40')} />
      <g>{ground}</g>
      <g>{blockEdges}</g>
      <g>{things.map((t) => t.node)}</g>
    </svg>
  )
})
