import { memo, useMemo } from 'react'
import type { PlantKind } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Plant } from './Plant'

/* Sân khấu khu vườn: bầu trời đổi theo giờ thật trong ngày, mặt trời/trăng đi một cung
 * qua bầu trời thay cho vòng tiến độ, cây đứng trên đồi giữa mây trôi (đêm: sao + đom đóm). */

export type Tone = 'dawn' | 'day' | 'dusk' | 'night' | 'rest'

interface Look {
  sky: string
  back: string
  front: string
  orb: string
  glow: string
  /** màu chữ đặt trên bầu trời */
  fg: string
  cloud: string
}

const LOOKS: Record<Tone, Look> = {
  dawn: {
    sky: 'linear-gradient(180deg,#f1b4a3 0%,#f8d6c2 42%,#fdf0e4 100%)',
    back: '#cfd9b4',
    front: '#a6c793',
    orb: '#ffb07a',
    glow: 'rgba(255,170,120,.55)',
    fg: '#3a2722',
    cloud: 'rgba(255,255,255,.65)',
  },
  day: {
    sky: 'linear-gradient(180deg,#9fd0f3 0%,#cde8fa 48%,#eef8f1 100%)',
    back: '#b3d9aa',
    front: '#82c283',
    orb: '#ffd768',
    glow: 'rgba(255,214,104,.6)',
    fg: '#17262f',
    cloud: 'rgba(255,255,255,.85)',
  },
  dusk: {
    sky: 'linear-gradient(180deg,#5f5192 0%,#c9809a 46%,#f3bd8f 100%)',
    back: '#8d7494',
    front: '#5f6b74',
    orb: '#ffc07a',
    glow: 'rgba(255,170,110,.55)',
    fg: '#fff8f1',
    cloud: 'rgba(255,226,214,.45)',
  },
  night: {
    sky: 'linear-gradient(180deg,#0a1230 0%,#18224c 55%,#2a3564 100%)',
    back: '#1f2c52',
    front: '#15203c',
    orb: '#f3f0dc',
    glow: 'rgba(214,224,255,.35)',
    fg: '#eef2ff',
    cloud: 'rgba(160,175,230,.14)',
  },
  rest: {
    sky: 'linear-gradient(180deg,#f5c39b 0%,#fadcbd 50%,#fdf2e3 100%)',
    back: '#e2c79e',
    front: '#c9ab85',
    orb: '#ffad4a',
    glow: 'rgba(255,173,74,.5)',
    fg: '#3b2818',
    cloud: 'rgba(255,255,255,.6)',
  },
}

export function toneNow(h = new Date().getHours()): Tone {
  if (h >= 5 && h < 8) return 'dawn'
  if (h >= 8 && h < 17) return 'day'
  if (h >= 17 && h < 19) return 'dusk'
  return 'night'
}
export const lookOf = (t: Tone) => LOOKS[t]

// Vị trí cố định (không ngẫu nhiên mỗi lần vẽ)
const rnd = (i: number) => {
  const x = Math.sin(i * 9301 + 49297) * 233280
  return x - Math.floor(x)
}
const STARS = Array.from({ length: 46 }, (_, i) => ({ x: rnd(i) * 100, y: rnd(i + 99) * 58, s: 1 + rnd(i + 7) * 1.6, d: rnd(i + 3) * 4 }))
const FLIES = Array.from({ length: 9 }, (_, i) => ({ x: 12 + rnd(i + 40) * 76, y: 58 + rnd(i + 60) * 30, d: rnd(i + 80) * 6, t: 5 + rnd(i + 20) * 5 }))
const BEADS = Array.from({ length: 33 }, (_, i) => i / 32)
const CLOUDS = [
  { y: 14, w: 22, t: 95, d: -10, o: 1 },
  { y: 28, w: 15, t: 130, d: -70, o: 0.8 },
  { y: 8, w: 12, t: 160, d: -120, o: 0.6 },
]

export const FocusScene = memo(function FocusScene({
  tone,
  p,
  plant,
  plantP,
  withered,
  running,
  dim,
  className,
  children,
}: {
  tone: Tone
  /** tiến độ 0 → 1: vị trí mặt trời trên cung */
  p: number
  plant: PlantKind
  plantP: number
  withered?: boolean
  /** đang chạy: cây đung đưa, mây trôi */
  running: boolean
  /** tạm dừng: bớt màu */
  dim?: boolean
  className?: string
  children?: React.ReactNode
}) {
  const L = LOOKS[tone]
  const night = tone === 'night'
  // cung elip trong hệ 0–100 (x, y theo % khung)
  const t = Math.max(0, Math.min(1, p))
  const ox = 50 - 40 * Math.cos(Math.PI * t)
  const oy = 74 - 56 * Math.sin(Math.PI * t)
  const style = useMemo(() => ({ background: L.sky, '--scene-fg': L.fg }) as React.CSSProperties, [L])

  return (
    <div
      className={cn('focus-scene relative isolate overflow-hidden transition-[filter] duration-700 dark:brightness-[.88]', dim && 'saturate-[.45] brightness-[.97]', !running && 'is-still', className)}
      style={style}
    >
      {/* Sao + đom đóm (đêm) */}
      {night && (
        <div aria-hidden className="absolute inset-0">
          {STARS.map((s, i) => (
            <span
              key={i}
              className="focus-star absolute rounded-full bg-white"
              style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, animationDelay: `${s.d}s` }}
            />
          ))}
        </div>
      )}

      {/* Cung đường đi của mặt trời: chuỗi hạt, phần đã đi sáng lên */}
      <div aria-hidden className="absolute inset-0">
        {BEADS.map((k, i) => (
          <span
            key={i}
            className="absolute size-[4px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-[background-color,opacity] duration-700"
            style={{
              left: `${50 - 40 * Math.cos(Math.PI * k)}%`,
              top: `${74 - 56 * Math.sin(Math.PI * k)}%`,
              background: k <= t ? L.orb : L.fg,
              opacity: k <= t ? 0.95 : 0.3,
            }}
          />
        ))}
      </div>

      {/* Mặt trời / trăng */}
      <div
        aria-hidden
        className="absolute size-[clamp(30px,7.5%,54px)] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          left: `${ox}%`,
          top: `${oy}%`,
          transition: 'left 1s linear, top 1s linear',
          background: night ? `radial-gradient(circle at 35% 35%, #fffdf2, ${L.orb} 70%)` : `radial-gradient(circle at 40% 38%, #fff6d8, ${L.orb} 62%)`,
          boxShadow: `0 0 0 10px ${L.glow.replace(/[\d.]+\)$/, '0.18)')}, 0 0 60px 18px ${L.glow}`,
        }}
      >
        {night && (
          <>
            <span className="absolute top-[30%] left-[26%] size-[22%] rounded-full bg-[#d9d4bb]/70" />
            <span className="absolute top-[56%] left-[54%] size-[14%] rounded-full bg-[#d9d4bb]/60" />
            <span className="absolute top-[22%] left-[60%] size-[10%] rounded-full bg-[#d9d4bb]/50" />
          </>
        )}
      </div>

      {/* Mây */}
      <div aria-hidden className="absolute inset-0">
        {CLOUDS.map((c, i) => (
          <div
            key={i}
            className="focus-cloud absolute"
            style={{ top: `${c.y}%`, width: `${c.w}%`, opacity: c.o, animationDuration: `${c.t}s`, animationDelay: `${c.d}s` }}
          >
            <svg viewBox="0 0 120 40" className="w-full" fill={L.cloud}>
              <path d="M14 34c-8 0-12-5-12-10 0-6 6-10 12-9 2-7 9-12 17-11 4-6 11-9 19-7 8 1 13 7 15 13 3-2 7-3 11-2 7 1 11 6 11 11 6-1 12 3 12 9 0 4-3 6-8 6z" />
            </svg>
          </div>
        ))}
      </div>

      {/* Đồi */}
      <svg aria-hidden viewBox="0 0 400 120" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[38%] w-full">
        <path d="M0 66 C 50 40 110 46 170 60 S 300 34 400 54 V120 H0Z" fill={L.back} />
        <path d="M0 96 C 70 80 140 74 200 74 S 330 80 400 90 V120 H0Z" fill={L.front} />
        <path d="M0 96 C 70 80 140 74 200 74 S 330 80 400 90" fill="none" stroke="#fff" strokeOpacity={night ? 0.06 : 0.22} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* Cây */}
      <div className="absolute bottom-[6.5%] left-1/2 aspect-[200/210] h-[54%] -translate-x-1/2">
        <div className="focus-sway size-full origin-[50%_87%]">
          <Plant kind={plant} p={plantP} withered={withered} className="size-full drop-shadow-[0_6px_10px_rgba(0,0,0,.12)]" />
        </div>
      </div>

      {night &&
        FLIES.map((f, i) => (
          <span
            key={i}
            aria-hidden
            className="focus-fly absolute size-1.5 rounded-full bg-[#fff3a6]"
            style={{ left: `${f.x}%`, top: `${f.y}%`, animationDelay: `${f.d}s`, animationDuration: `${f.t}s`, boxShadow: '0 0 10px 3px rgba(255,236,140,.55)' }}
          />
        ))}

      {/* Hạt nhiễu mịn cho cảm giác giấy in */}
      <div aria-hidden className="focus-grain pointer-events-none absolute inset-0" />
      {children}
    </div>
  )
})
