import { CalendarDays, CalendarX2, Clock, X } from 'lucide-react'
import { addDays, dayKey, dayLabel, startOfWeek, todayKey, WEEKDAYS } from '@/lib/planner'
import { cn } from '@/lib/utils'

/* Chọn ngày + giờ thân thiện: ngày nhanh, giờ theo buổi, ô nhập tay cho giờ lẻ */

const SLOTS: { part: string; times: string[] }[] = [
  { part: 'Sáng', times: ['07:00', '08:00', '09:00', '10:00'] },
  { part: 'Chiều', times: ['13:00', '14:00', '15:00', '16:00'] },
  { part: 'Tối', times: ['19:00', '20:00', '21:00', '22:00'] },
]

export function quickDayOpts(now = new Date()) {
  const sat = addDays(startOfWeek(now), 5)
  return [
    { k: todayKey(), label: 'Hôm nay' },
    { k: dayKey(addDays(now, 1)), label: 'Ngày mai' },
    ...(now.getDay() >= 1 && now.getDay() <= 4 ? [{ k: dayKey(sat), label: 'Cuối tuần' }] : []),
    { k: dayKey(addDays(startOfWeek(now), 7)), label: 'Tuần sau' },
  ]
}

/** “Hôm nay · 13:00”, “T7 12/12” */
export function whenLabel(due?: string | null, time?: string | null) {
  if (!due) return time ? `Hôm nay · ${time}` : ''
  return time ? `${dayLabel(due)} · ${time}` : dayLabel(due)
}

/** “13:00” → “1 giờ chiều” để người dùng thấy rõ buổi */
export function timeWords(time: string) {
  const [h, m] = time.split(':').map(Number)
  const part = h < 11 ? 'sáng' : h < 13 ? 'trưa' : h < 18 ? 'chiều' : 'tối'
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} giờ ${h === 0 ? 'đêm' : part}`
}

interface Props {
  due: string | null
  time: string | null
  onChange: (v: { due: string | null; time: string | null }) => void
  /** cho bỏ ngày (việc); lịch học luôn cần ngày */
  allowClear?: boolean
  allowNoTime?: boolean
  /** hai cột (ngày | giờ) trên màn rộng */
  wide?: boolean
}

/** Lớp cho DialogContent: trên điện thoại thành sheet toàn màn hình */
export const SHEET =
  'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:ring-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:data-open:slide-in-from-bottom-6 max-sm:data-open:zoom-in-100'


export function WhenPanel({ due, time, onChange, allowClear = true, allowNoTime = true, wide }: Props) {
  const setDay = (k: string) => onChange({ due: k, time })
  const setTime = (t: string | null) => onChange({ due: due ?? todayKey(), time: t })
  return (
    <div className={wide ? 'grid gap-x-6 gap-y-4 sm:grid-cols-2' : 'space-y-3'}>
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Ngày</div>
        <div className="grid grid-cols-2 gap-1.5">
          {quickDayOpts().map((q) => (
            <button
              key={q.k}
              type="button"
              onClick={() => setDay(q.k)}
              className={cn('flex h-9 items-center justify-between rounded-lg border px-2.5 text-sm transition-colors hover:bg-accent', due === q.k && 'border-ink bg-ink-soft font-medium text-ink')}
            >
              {q.label}
              <span className="text-[11px] text-muted-foreground">{WEEKDAYS[new Date(q.k + 'T00:00').getDay()]}</span>
            </button>
          ))}
        </div>
        <label className="mt-1.5 flex h-9 items-center gap-2 rounded-lg border px-2.5 text-sm focus-within:ring-2 focus-within:ring-ring/40">
          <CalendarDays className="size-4 text-muted-foreground" />
          <input type="date" value={due ?? ''} onChange={(e) => e.target.value && setDay(e.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" aria-label="Chọn ngày" />
        </label>
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
          Giờ
          {time && <span className="font-normal text-ink">{timeWords(time)}</span>}
        </div>
        <div className="space-y-1">
          {SLOTS.map((s) => (
            <div key={s.part} className="flex items-center gap-1.5">
              <span className="w-10 shrink-0 text-[11px] text-muted-foreground">{s.part}</span>
              <div className="grid flex-1 grid-cols-4 gap-1">
                {s.times.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTime(t)}
                    className={cn('h-8 rounded-md border text-xs tabular-nums transition-colors hover:bg-accent', time === t && 'border-ink bg-ink text-ink-foreground hover:bg-ink')}
                  >
                    {t.replace(/^0/, '')}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <label className="flex h-9 flex-1 items-center gap-2 rounded-lg border px-2.5 text-sm focus-within:ring-2 focus-within:ring-ring/40">
            <Clock className="size-4 text-muted-foreground" />
            <input type="time" value={time ?? ''} step={300} onChange={(e) => setTime(e.target.value || null)} className="min-w-0 flex-1 bg-transparent tabular-nums outline-none" aria-label="Giờ khác" />
          </label>
          {allowNoTime && time && (
            <button type="button" onClick={() => onChange({ due, time: null })} className="flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
              <X className="size-3.5" /> Bỏ giờ
            </button>
          )}
        </div>
      </div>
      {allowClear && due && (
        <button type="button" onClick={() => onChange({ due: null, time: null })} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <CalendarX2 className="size-3.5" /> Bỏ hạn
        </button>
      )}
    </div>
  )
}
