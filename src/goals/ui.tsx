import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { countdownLabel, countdownParts } from './model'
import type { GoalView } from './store'

/* Mảnh giao diện nhỏ dùng ở mọi nơi (thanh bên, trang chủ, lịch, trang mục tiêu) — không kéo thêm thư viện. */

/** Vòng tiến độ; value null = chỉ đếm ngược → vòng nét đứt */
export function ProgressRing({ value, color, size = 18, stroke = 2.5, className }: { value: number | null; color: string; size?: number; stroke?: number; className?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn('shrink-0 -rotate-90', className)} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.14} strokeWidth={stroke} strokeDasharray={value === null ? `${stroke} ${stroke * 1.2}` : undefined} />
      {value !== null && value > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.02, Math.min(1, value)) * c} ${c}`}
          className="transition-[stroke-dasharray] duration-500 ease-out"
        />
      )}
    </svg>
  )
}

/** Thanh tiến độ ngang, kèm vạch "lẽ ra phải tới đây" theo thời gian đã trôi */
export function ProgressBar({ value, expected, color, className }: { value: number; expected?: number | null; color: string; className?: string }) {
  return (
    <div className={cn('relative h-1.5 overflow-hidden rounded-full bg-foreground/8', className)}>
      <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.round(Math.min(1, value) * 100)}%`, background: color }} />
      {expected != null && expected > 0.02 && expected < 0.98 && (
        <span className="absolute inset-y-0 w-0.5 rounded-full bg-foreground/35" style={{ left: `${expected * 100}%` }} title="Mốc thời gian đã trôi" />
      )}
    </div>
  )
}

/** Ô đếm ngược: số lớn + đơn vị, nền nhạt theo màu mục tiêu; gần hạn thì đậm */
export function CountdownTile({ days, color, done, size = 'md' }: { days: number | null; color: string; done?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const urgent = !done && days !== null && days <= 3
  const parts = days === null ? { n: '∞', unit: 'không hạn' } : countdownParts(days)
  return (
    <div
      className={cn(
        'grid shrink-0 place-items-center content-center rounded-xl leading-none tabular-nums',
        size === 'sm' && 'h-11 w-11',
        size === 'md' && 'h-14 w-14',
        size === 'lg' && 'h-24 w-24 rounded-2xl',
        urgent && 'text-white',
      )}
      style={{ background: urgent ? color : `color-mix(in oklab, ${color} 15%, transparent)` }}
      aria-label={days === null ? 'Không có hạn' : countdownLabel(days)}
    >
      {done ? (
        <Check className={cn(size === 'lg' ? 'size-9' : 'size-5')} strokeWidth={2.4} />
      ) : (
        <span className={cn('font-semibold tracking-tight', size === 'sm' && 'text-base', size === 'md' && 'text-xl', size === 'lg' && 'font-heading text-4xl')}>{parts.n}</span>
      )}
      {!done && parts.unit && <span className={cn('mt-0.5 opacity-75', size === 'lg' ? 'text-xs' : 'text-[10px]')}>{parts.unit}</span>}
    </div>
  )
}

/** Câu ngắn về hạn: “Còn 12 ngày · T7 20/12” hoặc “Không đặt hạn” */
export function dueText(v: GoalView): string {
  if (v.g.status === 'done') return v.g.doneAt ? `Xong ${new Date(v.g.doneAt).toLocaleDateString('vi-VN')}` : 'Đã xong'
  if (!v.target || v.days === null) return 'Không đặt hạn'
  const d = new Date(v.target.at)
  const date = d.toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
  return `${countdownLabel(v.days)} · ${date}`
}

export const PACE_TEXT = { ahead: 'Vượt tiến độ', on: 'Đúng tiến độ', behind: 'Chậm hơn kế hoạch' } as const
export const PACE_CLS = {
  ahead: 'text-emerald-700 dark:text-emerald-400',
  on: 'text-muted-foreground',
  behind: 'text-amber-700 dark:text-amber-400',
} as const
