import { memo, useMemo } from 'react'
import type { FocusSession } from '@/lib/planner'
import { Plant } from './Plant'

/* Khu vườn dạng sa bàn isometric: mỗi phiên là một cây trên một ô cỏ,
 * phiên cũ ở phía sau, phiên mới tiến dần ra trước. */

const fmt = (g: FocusSession) =>
  `${new Date(g.end).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })} · ${Math.round((g.end - g.start) / 60000)} phút${g.label ? ' · ' + g.label : ''}${g.result === 'withered' ? ' · bỏ dở' : ''}`

export const Garden = memo(function Garden({ sessions, empty }: { sessions: FocusSession[]; empty?: React.ReactNode }) {
  const n = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(sessions.length))))
  const shown = sessions.slice(-(n * n))
  const tw = 100 / n
  const th = tw / 2
  const top = tw * 1.15
  const D = 5 // độ dày lớp đất
  const H = top + n * th + D + 1

  // Thứ tự ô: theo đường chéo từ sau ra trước
  const cells = useMemo(() => {
    const out: { r: number; c: number }[] = []
    for (let k = 0; k <= 2 * (n - 1); k++) for (let c = 0; c < n; c++) {
      const r = k - c
      if (r >= 0 && r < n) out.push({ r, c })
    }
    return out
  }, [n])
  const at = (r: number, c: number) => ({ x: 50 + ((c - r) * tw) / 2, y: top + ((c + r) * th) / 2 + th / 2 })

  const R = { x: 100, y: top + (n * th) / 2 }
  const B = { x: 50, y: top + n * th }
  const Lp = { x: 0, y: top + (n * th) / 2 }
  const pt = (q: { x: number; y: number }, dy = 0) => `${q.x},${q.y + dy}`

  return (
    <div className="relative w-full" style={{ aspectRatio: `100 / ${H}` }}>
      <svg viewBox={`0 0 100 ${H}`} className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <polygon points={`${pt(Lp)} ${pt(B)} ${pt(B, D)} ${pt(Lp, D)}`} className="fill-[#9b7451] dark:fill-[#5b4532]" />
        <polygon points={`${pt(B)} ${pt(R)} ${pt(R, D)} ${pt(B, D)}`} className="fill-[#7f5d40] dark:fill-[#4a3828]" />
        {cells.map(({ r, c }) => {
          const { x, y } = at(r, c)
          return (
            <polygon
              key={`${r}-${c}`}
              points={`${x},${y - th / 2} ${x + tw / 2},${y} ${x},${y + th / 2} ${x - tw / 2},${y}`}
              className={(r + c) % 2 ? 'fill-[#9fd58f] dark:fill-[#2f5a3a]' : 'fill-[#92cc82] dark:fill-[#2a5134]'}
              stroke="rgba(255,255,255,.18)"
              strokeWidth={0.25}
            />
          )
        })}
      </svg>
      {shown.map((g, i) => {
        const { r, c } = cells[i]
        const { x, y } = at(r, c)
        const w = tw * 1.15
        const h = (w * 210) / 200
        return (
          <div
            key={g.id}
            title={fmt(g)}
            className="focus-rise absolute -translate-x-1/2 transition-transform hover:-translate-y-1"
            style={{ left: `${x}%`, top: `${((y - 0.89 * h) / H) * 100}%`, width: `${w}%`, zIndex: r + c, animationDelay: `${Math.min(i, 30) * 18}ms` }}
          >
            <Plant kind={g.plant} p={g.result === 'grown' ? 1 : 0.5} withered={g.result === 'withered'} ground={false} className="w-full drop-shadow-[0_3px_2px_rgba(0,0,0,.18)]" />
          </div>
        )
      })}
      {!shown.length && empty && <div className="absolute inset-x-0 top-[38%] flex justify-center px-4">{empty}</div>}
    </div>
  )
})
