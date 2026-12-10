import { useEffect, useId, useRef } from 'react'
import { Flag } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fmtTime, type Span } from './logic'
import { playerTime } from './player'
import { recLevel } from './store'

/* Dạng sóng có thể tua: phần đã phát tô màu mực, cập nhật bằng requestAnimationFrame (không render lại React). */

export function Wave({
  wave,
  dur,
  active,
  playing,
  range,
  marks = [],
  loop,
  loopA,
  silences,
  onSeek,
  onMark,
  height = 56,
  className,
  trim,
  onTrim,
}: {
  wave: number[] | null | undefined
  dur: number
  /** bản ghi này đang nằm trong trình phát */
  active: boolean
  playing: boolean
  range?: Span
  marks?: number[]
  loop?: Span | null
  loopA?: number | null
  silences?: [number, number][]
  onSeek?: (ms: number) => void
  onMark?: (ms: number) => void
  height?: number
  className?: string
  /** chế độ cắt: hai tay nắm */
  trim?: Span | null
  onTrim?: (s: Span) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const clip = useRef<SVGRectElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const id = useId().replace(/:/g, '')
  const bars = wave?.length ? wave : FLAT
  const n = bars.length

  useEffect(() => {
    const paint = () => {
      const t = active ? playerTime() : (range?.a ?? 0)
      const f = dur ? Math.min(1, Math.max(0, t / dur)) : 0
      clip.current?.setAttribute('width', String(f * n))
      if (head.current) head.current.style.left = `${f * 100}%`
    }
    paint()
    if (!active || !playing) return
    let raf = 0
    const loopFn = () => {
      paint()
      raf = requestAnimationFrame(loopFn)
    }
    raf = requestAnimationFrame(loopFn)
    return () => cancelAnimationFrame(raf)
  }, [active, playing, dur, n, range?.a])

  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur
  }
  const pct = (ms: number) => `${(ms / Math.max(1, dur)) * 100}%`
  const dragTrim = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (!trim || !onTrim) return
    const move = (ev: PointerEvent) => {
      const v = at(ev.clientX)
      onTrim(which === 'start' ? { a: Math.min(v, trim.b - 500), b: trim.b } : { a: trim.a, b: Math.max(v, trim.a + 500) })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={onSeek ? 0 : -1}
      aria-label="Vị trí phát"
      aria-valuemin={0}
      aria-valuemax={Math.round(dur / 1000)}
      className={cn('relative w-full touch-none select-none', onSeek && 'cursor-pointer', className)}
      style={{ height }}
      onPointerDown={(e) => {
        if (!onSeek || trim) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onSeek(at(e.clientX))
      }}
      onPointerMove={(e) => !trim && e.buttons && onSeek?.(at(e.clientX))}
      onKeyDown={(e) => {
        if (!onSeek) return
        const t = active ? playerTime() : 0
        if (e.key === 'ArrowRight') onSeek(Math.min(dur, t + 5000))
        else if (e.key === 'ArrowLeft') onSeek(Math.max(0, t - 5000))
      }}
    >
      {silences && silences.length > 0 && (
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {silences.map(([s, e]) => (
            <span key={s} className="absolute inset-y-[30%] rounded-sm bg-foreground/[0.04]" style={{ left: pct(s), width: pct(e - s) }} />
          ))}
        </div>
      )}
      {loop && <span className="pointer-events-none absolute inset-y-0 rounded-md bg-ink-soft ring-1 ring-ink/30" style={{ left: pct(loop.a), width: pct(loop.b - loop.a) }} />}
      <svg className="absolute inset-0 size-full" viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" aria-hidden>
        <defs>
          <clipPath id={`p${id}`}>
            <rect ref={clip} x="0" y="0" width="0" height="100" />
          </clipPath>
        </defs>
        <g className="fill-foreground/22">
          {bars.map((v, i) => {
            const h = Math.max(6, v * 92)
            return <rect key={i} x={i + 0.2} y={50 - h / 2} width={0.6} height={h} rx={0.3} />
          })}
        </g>
        <g className="fill-ink" clipPath={`url(#p${id})`}>
          {bars.map((v, i) => {
            const h = Math.max(6, v * 92)
            return <rect key={i} x={i + 0.2} y={50 - h / 2} width={0.6} height={h} rx={0.3} />
          })}
        </g>
      </svg>
      {range && range.a > 0 && !trim && <span className="pointer-events-none absolute inset-y-0 left-0 bg-background/70" style={{ width: pct(range.a) }} />}
      {range && range.b < dur && !trim && <span className="pointer-events-none absolute inset-y-0 right-0 bg-background/70" style={{ width: pct(dur - range.b) }} />}
      {active && <div ref={head} className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-ink" />}
      {loopA !== null && loopA !== undefined && (
        <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink/70" style={{ left: pct(loopA) }}>
          <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 text-[10px] font-semibold text-ink">A</span>
        </span>
      )}
      {marks.map((m) => (
        <button
          key={m}
          onPointerDown={(e) => {
            e.stopPropagation()
            ;(onMark ?? onSeek)?.(m)
          }}
          className="absolute -top-2.5 grid size-5 -translate-x-1/2 place-items-center text-ink"
          style={{ left: pct(m) }}
          aria-label={`Mốc ${fmtTime(m)}`}
          title={`Mốc ${fmtTime(m)}`}
        >
          <Flag className="size-3 fill-current" />
        </button>
      ))}
      {trim && (
        <>
          <span className="pointer-events-none absolute inset-y-0 left-0 bg-background/75" style={{ width: pct(trim.a) }} />
          <span className="pointer-events-none absolute inset-y-0 right-0 bg-background/75" style={{ width: pct(dur - trim.b) }} />
          <span className="pointer-events-none absolute inset-y-0 rounded-md border-2 border-ink" style={{ left: pct(trim.a), width: pct(trim.b - trim.a) }} />
          {(['start', 'end'] as const).map((w) => (
            <span
              key={w}
              onPointerDown={dragTrim(w)}
              className="absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center"
              style={{ left: pct(w === 'start' ? trim.a : trim.b) }}
              aria-label={w === 'start' ? 'Kéo để chọn điểm đầu' : 'Kéo để chọn điểm cuối'}
            >
              <span className="h-full w-2 rounded-full bg-ink shadow" />
            </span>
          ))}
        </>
      )}
    </div>
  )
}

const FLAT = Array.from({ length: 48 }, () => 0.08)

/** Dạng sóng trực tiếp khi đang ghi: cột mới chạy từ phải sang (giống Voice Memos) */
export function LiveWave({ active, bars = 28, className }: { active: boolean; bars?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const cols = Array.from(el.children) as HTMLElement[]
    const vals = new Array(bars).fill(0)
    let raf = 0
    let last = 0
    const step = (ts: number) => {
      if (ts - last > 70) {
        last = ts
        vals.shift()
        vals.push(active ? recLevel() : 0)
        cols.forEach((c, i) => (c.style.transform = `scaleY(${Math.max(0.08, Math.min(1, vals[i] * 1.6))})`))
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [active, bars])
  return (
    <div ref={ref} className={cn('flex h-6 items-center gap-[2px]', className)} aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className="h-full w-[2px] origin-center rounded-full bg-red-500 transition-transform duration-75" style={{ transform: 'scaleY(0.08)' }} />
      ))}
    </div>
  )
}
