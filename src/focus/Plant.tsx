import { memo } from 'react'
import type { PlantKind } from '@/lib/planner'

/* Cây lớn dần theo thời gian tập trung — hình vẽ tay bằng SVG, mỗi loài một tán riêng.
 * p: 0 → 1 (hạt → cây trưởng thành). withered: cây héo khi bỏ dở. */

export const PLANTS: { id: PlantKind; name: string; hint: string }[] = [
  { id: 'sprout', name: 'Cây xanh', hint: 'Tán tròn, lá non' },
  { id: 'pine', name: 'Thông', hint: 'Bền bỉ, xanh quanh năm' },
  { id: 'sakura', name: 'Anh đào', hint: 'Nở hoa hồng phấn' },
  { id: 'tulip', name: 'Tulip', hint: 'Một đoá hoa đỏ' },
  { id: 'bamboo', name: 'Tre', hint: 'Thẳng, nhiều đốt' },
  { id: 'cactus', name: 'Xương rồng', hint: 'Kiên nhẫn, ra hoa' },
  { id: 'sunflower', name: 'Hướng dương', hint: 'Luôn hướng về phía trước' },
  { id: 'maple', name: 'Phong đỏ', hint: 'Tán lá mùa thu' },
  { id: 'lavender', name: 'Oải hương', hint: 'Bụi hoa tím dịu' },
  { id: 'bonsai', name: 'Bonsai', hint: 'Nhỏ mà kỳ công' },
]

const clamp = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

interface Palette {
  leaf: string
  leafDark: string
  stem: string
  accent: string
  accent2: string
}
export const LIVE: Record<PlantKind, Palette> = {
  sprout: { leaf: '#5cc26b', leafDark: '#3a9a4c', stem: '#7a5a3a', accent: '#8bd98f', accent2: '#2f7d3d' },
  pine: { leaf: '#2f8a5b', leafDark: '#1f6b45', stem: '#6b4a2e', accent: '#47a774', accent2: '#165237' },
  sakura: { leaf: '#f6a9c4', leafDark: '#e57fa6', stem: '#6b4a3a', accent: '#ffd6e5', accent2: '#d9628f' },
  tulip: { leaf: '#5bb36a', leafDark: '#3f8f4f', stem: '#4f9a5d', accent: '#ef4b5b', accent2: '#c62f42' },
  bamboo: { leaf: '#7fc75b', leafDark: '#5a9f3d', stem: '#8cc152', accent: '#a7d97c', accent2: '#4f8a33' },
  cactus: { leaf: '#4fae7a', leafDark: '#348a5c', stem: '#4fae7a', accent: '#ff8fb1', accent2: '#2b7a50' },
  sunflower: { leaf: '#5aa84f', leafDark: '#3e8a3a', stem: '#4f9a45', accent: '#f9c22e', accent2: '#7a4a1e' },
  maple: { leaf: '#e2623b', leafDark: '#c4472b', stem: '#6b4a32', accent: '#f3a43c', accent2: '#a8331f' },
  lavender: { leaf: '#8fae8a', leafDark: '#6f8f6b', stem: '#7f9f78', accent: '#9a7ad6', accent2: '#7458b8' },
  bonsai: { leaf: '#4f9a5a', leafDark: '#367a44', stem: '#6e4c34', accent: '#c8714a', accent2: '#a4583a' },
}
const DEAD: Palette = { leaf: '#b39a74', leafDark: '#93795a', stem: '#7d6450', accent: '#c4ad8b', accent2: '#8a7258' }

export const Plant = memo(function Plant({
  kind,
  p,
  withered = false,
  className,
  ground = true,
  tight = false,
}: {
  kind: PlantKind
  p: number
  withered?: boolean
  className?: string
  ground?: boolean
  /** cắt sát cây trưởng thành (ô chọn, khu vườn) */
  tight?: boolean
}) {
  const c = withered ? DEAD : LIVE[kind]
  // vừa bắt đầu đã thấy mầm nhú, không phải chờ
  p = p > 0 ? 0.08 + p * 0.92 : 0
  const g = easeOut(clamp(p / 0.75)) // thân lớn nhanh lúc đầu
  const crown = easeOut(clamp((p - 0.4) / 0.6)) // tán/hoa nở về cuối
  const baseY = 182
  const full = kind === 'tulip' ? 96 : kind === 'cactus' ? 70 : kind === 'bamboo' ? 128 : kind === 'sunflower' ? 112 : kind === 'lavender' ? 84 : kind === 'bonsai' ? 74 : 104
  const h = lerp(10, full, g)
  const topY = baseY - h
  // Cây héo: thân gục sang một bên
  const lean = withered ? 18 : 0

  return (
    <svg viewBox={tight ? '42 26 116 172' : '0 0 200 210'} className={className} role="img" aria-label={withered ? 'Cây héo' : 'Cây đang lớn'}>
      {ground && (
        <g>
          <ellipse cx="100" cy="194" rx="62" ry="9" fill="#000" opacity="0.07" />
          <path d="M52 186c10-12 30-16 48-16s38 4 48 16c-14 6-34 8-48 8s-34-2-48-8z" fill={withered ? '#9c8468' : '#8a6446'} />
          <path d="M60 184c12-8 26-10 40-10s28 2 40 10" fill="none" stroke="#000" strokeOpacity="0.08" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      <g transform={`rotate(${lean} 100 ${baseY})`} style={{ transition: 'transform .6s ease' }}>
        {p <= 0 ? (
          // Hạt giống
          <ellipse cx="100" cy={baseY - 6} rx="7" ry="5" fill={c.stem} />
        ) : (
          <Species kind={kind} c={c} topY={topY} baseY={baseY} g={g} crown={crown} p={p} withered={withered} />
        )}
      </g>
    </svg>
  )
})

function Species({ kind, c, topY, baseY, g, crown, p, withered }: { kind: PlantKind; c: Palette; topY: number; baseY: number; g: number; crown: number; p: number; withered: boolean }) {
  const stemW = lerp(3, kind === 'bamboo' || kind === 'cactus' ? 0 : kind === 'sunflower' ? 6 : 9, g)
  const stem = (
    <path
      d={`M100 ${baseY} C ${100 - 4} ${lerp(baseY, topY, 0.4)}, ${100 + 5} ${lerp(baseY, topY, 0.7)}, 100 ${topY}`}
      fill="none"
      stroke={c.stem}
      strokeWidth={stemW}
      strokeLinecap="round"
    />
  )
  // Hai lá mầm hai bên thân lúc còn non
  const seedLeaves = (s: number) =>
    s > 0 && (
      <g opacity={clamp(1 - crown * 1.4)} transform={`translate(100 ${topY + 6}) scale(${s}) translate(-100 ${-(topY + 6)})`}>
        <path d={`M100 ${topY + 6} q -22 -14 -30 4 q 18 8 30 -4z`} fill={c.leaf} />
        <path d={`M100 ${topY + 6} q 22 -14 30 4 q -18 8 -30 -4z`} fill={c.leafDark} />
      </g>
    )
  const sideLeaf = (y: number, dir: 1 | -1, s: number, fill: string) =>
    s > 0.02 && (
      <path
        d={`M100 ${y} q ${dir * 16 * s} ${-12 * s} ${dir * 26 * s} ${-2 * s} q ${-dir * 12 * s} ${10 * s} ${-dir * 26 * s} ${2 * s}z`}
        fill={fill}
      />
    )

  const parts: SpeciesParts = { c, topY, baseY, p, crown, withered, stem, seedLeaves, sideLeaf }
  switch (kind) {
    case 'sunflower':
      return <Sunflower {...parts} />
    case 'maple':
      return <Maple {...parts} />
    case 'lavender':
      return <Lavender {...parts} />
    case 'bonsai':
      return <Bonsai {...parts} />
    case 'pine': {
      const tiers = [0, 1, 2]
      return (
        <g>
          {stem}
          {seedLeaves(easeOut(clamp(p / 0.25)))}
          {tiers.map((i) => {
            const s = easeOut(clamp((crown - i * 0.18) / 0.5))
            if (s <= 0) return null
            const w = (46 - i * 11) * s
            const y = lerp(baseY - 34, topY - 4, (i + 0.4) / 3)
            const th = 44 * s
            return <path key={i} d={`M${100 - w} ${y + th * 0.35} L100 ${y - th * 0.75} L${100 + w} ${y + th * 0.35} Q100 ${y + th * 0.55} ${100 - w} ${y + th * 0.35}z`} fill={i % 2 ? c.leafDark : c.leaf} />
          })}
        </g>
      )
    }
    case 'sakura':
    case 'sprout': {
      const blobs: [number, number, number][] = [
        [0, -8, 30],
        [-24, 6, 22],
        [24, 6, 22],
        [-12, -26, 20],
        [14, -26, 19],
      ]
      return (
        <g>
          {stem}
          {seedLeaves(easeOut(clamp(p / 0.25)))}
          {sideLeaf(lerp(baseY, topY, 0.45), -1, easeOut(clamp((p - 0.15) / 0.3)) * (1 - crown), c.leafDark)}
          {sideLeaf(lerp(baseY, topY, 0.6), 1, easeOut(clamp((p - 0.25) / 0.3)) * (1 - crown), c.leaf)}
          {crown > 0 && (
            <g transform={`translate(100 ${topY}) scale(${crown}) translate(-100 ${-topY})`}>
              {blobs.map(([dx, dy, r], i) => (
                <circle key={i} cx={100 + dx} cy={topY + dy} r={r} fill={i % 2 ? c.leafDark : c.leaf} />
              ))}
              <circle cx={100 - 10} cy={topY - 14} r="9" fill="#fff" opacity="0.18" />
              {kind === 'sakura' &&
                !withered &&
                [
                  [-26, 0],
                  [18, -20],
                  [0, 10],
                  [26, 10],
                  [-8, -30],
                  [-16, 18],
                ].map(([dx, dy], i) => <Blossom key={i} x={100 + dx} y={topY + dy} color={c.accent} center={c.accent2} />)}
            </g>
          )}
        </g>
      )
    }
    case 'tulip': {
      const s = crown
      return (
        <g>
          {stem}
          {sideLeaf(lerp(baseY, topY, 0.25), -1, easeOut(clamp((p - 0.1) / 0.3)) * 1.4, c.leafDark)}
          {sideLeaf(lerp(baseY, topY, 0.4), 1, easeOut(clamp((p - 0.2) / 0.3)) * 1.2, c.leaf)}
          {s > 0 ? (
            <g transform={`translate(100 ${topY}) scale(${s}) translate(-100 ${-topY})`}>
              <path d={`M80 ${topY - 6} q 2 30 20 30 q 18 0 20 -30 q -8 8 -10 -6 q -10 12 -10 -14 q 0 26 -10 14 q -2 14 -10 6z`} fill={c.accent} />
              <path d={`M100 ${topY - 20} q 6 14 0 44`} fill="none" stroke={c.accent2} strokeWidth="2" opacity="0.5" />
            </g>
          ) : (
            seedLeaves(easeOut(clamp(p / 0.25)))
          )}
        </g>
      )
    }
    case 'bamboo': {
      const stalks: [number, number][] = [
        [0, 1],
        [-16, 0.78],
        [15, 0.62],
      ]
      return (
        <g>
          {stalks.map(([dx, k], i) => {
            const grow = easeOut(clamp((p - i * 0.15) / 0.7))
            if (grow <= 0) return null
            const top = baseY - (baseY - topY) * k * grow
            const segs = Math.max(1, Math.round(((baseY - top) / 22) | 0))
            return (
              <g key={i}>
                <line x1={100 + dx} y1={baseY} x2={100 + dx} y2={top} stroke={i ? c.leafDark : c.stem} strokeWidth={9 - i} strokeLinecap="round" />
                {Array.from({ length: segs }, (_, j) => (
                  <line key={j} x1={100 + dx - 5} x2={100 + dx + 5} y1={baseY - (j + 1) * 22} y2={baseY - (j + 1) * 22} stroke={c.accent2} strokeWidth="2" opacity="0.7" />
                ))}
                {crown > 0 && (
                  <g opacity={crown}>
                    <path d={`M${100 + dx} ${top + 8} q ${-18} ${-6} ${-26} ${4} q 14 4 26 -4z`} fill={c.leaf} />
                    <path d={`M${100 + dx} ${top + 16} q 18 -6 26 4 q -14 4 -26 -4z`} fill={c.accent} />
                  </g>
                )}
              </g>
            )
          })}
        </g>
      )
    }
    case 'cactus': {
      const w = lerp(10, 26, g)
      const armL = easeOut(clamp((p - 0.35) / 0.4))
      const armR = easeOut(clamp((p - 0.5) / 0.4))
      return (
        <g>
          <rect x={100 - w / 2} y={topY} width={w} height={baseY - topY} rx={w / 2} fill={c.leaf} />
          <line x1="100" x2="100" y1={topY + 6} y2={baseY - 4} stroke={c.accent2} strokeWidth="1.5" opacity="0.35" />
          {armL > 0 && (
            <path
              d={`M${100 - w / 2 + 2} ${lerp(baseY, topY, 0.45)} h ${-14 * armL} v ${-22 * armL}`}
              fill="none"
              stroke={c.leafDark}
              strokeWidth={12 * Math.max(0.4, armL)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {armR > 0 && (
            <path
              d={`M${100 + w / 2 - 2} ${lerp(baseY, topY, 0.65)} h ${12 * armR} v ${-16 * armR}`}
              fill="none"
              stroke={c.leaf}
              strokeWidth={11 * Math.max(0.4, armR)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {crown > 0.3 && !withered && <Blossom x={100} y={topY + 2} color={c.accent} center="#ffd36b" r={7 * crown} />}
        </g>
      )
    }
  }
}

function Sunflower({ c, topY, baseY, p, crown, withered, stem, sideLeaf }: SpeciesParts) {
  const petals = 13
  const r = 22 * crown
  return (
    <g>
      {stem}
      {sideLeaf(lerp(baseY, topY, 0.3), -1, easeOut(clamp((p - 0.1) / 0.3)) * 1.5, c.leafDark)}
      {sideLeaf(lerp(baseY, topY, 0.5), 1, easeOut(clamp((p - 0.2) / 0.3)) * 1.35, c.leaf)}
      {crown > 0 ? (
        <g transform={`rotate(${withered ? 35 : -8} 100 ${topY})`}>
          {Array.from({ length: petals }, (_, i) => {
            const a = (i * 360) / petals
            return <ellipse key={i} cx="100" cy={topY - r * 0.62} rx={r * 0.22} ry={r * 0.48} fill={i % 2 ? c.accent : withered ? c.accent : '#f6b21b'} transform={`rotate(${a} 100 ${topY})`} />
          })}
          <circle cx="100" cy={topY} r={r * 0.5} fill={c.accent2} />
          {!withered && <circle cx={100 - r * 0.15} cy={topY - r * 0.15} r={r * 0.2} fill="#fff" opacity="0.12" />}
        </g>
      ) : (
        <g>
          <circle cx="100" cy={topY} r={lerp(3, 7, clamp(p / 0.4))} fill={c.leafDark} />
        </g>
      )}
    </g>
  )
}

function Maple({ c, topY, baseY, p, crown, withered, stem, seedLeaves }: SpeciesParts) {
  const blobs: [number, number, number][] = [
    [0, -10, 28],
    [-28, 4, 20],
    [28, 4, 20],
    [-16, -30, 18],
    [16, -30, 18],
    [0, 12, 18],
  ]
  return (
    <g>
      {stem}
      {/* hai cành chạc */}
      {crown > 0 && (
        <g stroke={c.stem} strokeWidth={4 * crown} strokeLinecap="round" fill="none">
          <path d={`M100 ${lerp(baseY, topY, 0.65)} q -12 -8 -22 -6`} />
          <path d={`M100 ${lerp(baseY, topY, 0.75)} q 12 -8 22 -6`} />
        </g>
      )}
      {seedLeaves(easeOut(clamp(p / 0.25)))}
      {crown > 0 && (
        <g transform={`translate(100 ${topY}) scale(${crown}) translate(-100 ${-topY})`}>
          {blobs.map(([dx, dy, r], i) => (
            <circle key={i} cx={100 + dx} cy={topY + dy} r={r} fill={i % 3 === 0 ? c.leaf : i % 3 === 1 ? c.leafDark : c.accent} />
          ))}
          <circle cx={100 - 12} cy={topY - 16} r="9" fill="#fff" opacity="0.16" />
        </g>
      )}
      {/* lá rụng dưới gốc khi cây đã lớn */}
      {crown > 0.8 && !withered && (
        <g opacity={(crown - 0.8) * 5}>
          {[
            [-30, -2, 20],
            [24, -1, -30],
            [40, -4, 60],
          ].map(([dx, dy, rot], i) => (
            <path key={i} d="M0 -5 L1.5 -1.5 L5 -2 L2.5 1 L3 4.5 L0 2.5 L-3 4.5 L-2.5 1 L-5 -2 L-1.5 -1.5z" fill={i % 2 ? c.accent : c.leaf} transform={`translate(${100 + dx} ${baseY + dy}) rotate(${rot})`} />
          ))}
        </g>
      )}
    </g>
  )
}

function Lavender({ c, topY, baseY, p, withered }: SpeciesParts) {
  const stems: [number, number][] = [
    [0, 1],
    [-14, 0.86],
    [14, 0.9],
    [-26, 0.7],
    [26, 0.74],
  ]
  return (
    <g>
      {/* lá kim ở gốc */}
      {[-1, 1].map((d) => (
        <path key={d} d={`M100 ${baseY} q ${d * 14} -10 ${d * 24} -24`} fill="none" stroke={c.leafDark} strokeWidth="3" strokeLinecap="round" opacity={clamp(p * 3)} />
      ))}
      {stems.map(([dx, k], i) => {
        const grow = easeOut(clamp((p - i * 0.07) / 0.7))
        if (grow <= 0) return null
        const tipX = 100 + dx * grow
        const tipY = baseY - (baseY - topY) * k * grow
        const bloom = easeOut(clamp((p - 0.45 - i * 0.05) / 0.45))
        const buds = 6
        return (
          <g key={i}>
            <path d={`M100 ${baseY} Q ${100 + dx * 0.3} ${lerp(baseY, tipY, 0.5)} ${tipX} ${tipY}`} fill="none" stroke={c.stem} strokeWidth="2.2" strokeLinecap="round" />
            {bloom > 0 &&
              Array.from({ length: buds }, (_, j) => {
                const t = j / buds
                const y = tipY + t * 26 * bloom
                return <ellipse key={j} cx={tipX + (j % 2 ? 2.2 : -2.2) * (1 - t * 0.3)} cy={y} rx={3.2 * bloom * (1 - t * 0.25)} ry={4.2 * bloom} fill={withered ? c.accent2 : j % 2 ? c.accent : c.accent2} />
              })}
          </g>
        )
      })}
    </g>
  )
}

function Bonsai({ c, topY, baseY, p, crown }: SpeciesParts) {
  const potTop = baseY - 16
  const h = potTop - topY
  const trunk = easeOut(clamp(p / 0.7))
  const pads: [number, number, number, number][] = [
    [-26, 0.62, 24, 9],
    [22, 0.82, 22, 8],
    [-2, 1.02, 28, 10],
  ]
  return (
    <g>
      {/* chậu đất nung */}
      <path d={`M68 ${potTop} h64 l-6 16 h-52 z`} fill={c.accent} />
      <rect x="64" y={potTop - 4} width="72" height="6" rx="2" fill={c.accent2} />
      {/* thân uốn lượn */}
      <path
        d={`M100 ${potTop - 2} C 84 ${potTop - h * 0.35 * trunk}, 120 ${potTop - h * 0.6 * trunk}, ${100 - 4 * trunk} ${potTop - h * trunk}`}
        fill="none"
        stroke={c.stem}
        strokeWidth={lerp(3, 9, trunk)}
        strokeLinecap="round"
      />
      {crown > 0 &&
        pads.map(([dx, k, rx, ry], i) => {
          const s = easeOut(clamp((crown - i * 0.15) / 0.6))
          if (s <= 0) return null
          const y = potTop - h * k * trunk
          return (
            <g key={i}>
              <path d={`M100 ${y + 4} L${100 + dx * 0.7} ${y + 2}`} stroke={c.stem} strokeWidth={3 * s} strokeLinecap="round" />
              <ellipse cx={100 + dx} cy={y} rx={rx * s} ry={ry * s} fill={i % 2 ? c.leafDark : c.leaf} />
              <ellipse cx={100 + dx - rx * 0.25} cy={y - ry * 0.35} rx={rx * 0.45 * s} ry={ry * 0.35 * s} fill="#fff" opacity="0.14" />
            </g>
          )
        })}
    </g>
  )
}

interface SpeciesParts {
  c: Palette
  topY: number
  baseY: number
  p: number
  crown: number
  withered: boolean
  stem: React.ReactNode
  seedLeaves: (s: number) => React.ReactNode
  sideLeaf: (y: number, dir: 1 | -1, s: number, fill: string) => React.ReactNode
}

function Blossom({ x, y, color, center, r = 5 }: { x: number; y: number; color: string; center: string; r?: number }) {
  return (
    <g>
      {[0, 72, 144, 216, 288].map((a) => (
        <circle key={a} cx={x + Math.cos((a * Math.PI) / 180) * r * 0.8} cy={y + Math.sin((a * Math.PI) / 180) * r * 0.8} r={r * 0.62} fill={color} />
      ))}
      <circle cx={x} cy={y} r={r * 0.38} fill={center} />
    </g>
  )
}
