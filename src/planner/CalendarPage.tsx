import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useNow } from '@/focus/store'
import {
  addDays,
  dayKey,
  hhmm,
  occurrences,
  startOfDay,
  startOfWeek,
  todayKey,
  useItems,
  WEEKDAYS,
  type StudyEvent,
  type Task,
} from '@/lib/planner'
import { EventDialog, type EventDraft } from './EventDialog'
import { CheckCircle, TaskDialog, toggleTask } from './shared'

const H0 = 6
const H1 = 24
const HOUR = 52 // px mỗi giờ

export interface Occ {
  e: StudyEvent
  at: number
}

export default function CalendarPage() {
  const events = useItems('event')
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const pages = usePages()
  const now = useNow(true, 30_000)
  const [narrow, setNarrow] = useState(() => window.innerWidth < 768)
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()))
  const [draft, setDraft] = useState<EventDraft | null>(null)
  const [taskOpen, setTaskOpen] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 768)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  // Cuộn tới khoảng giờ hiện tại khi mở
  useEffect(() => {
    const h = new Date().getHours()
    scroller.current?.scrollTo({ top: Math.max(0, (h - H0 - 1.5) * HOUR) })
  }, [])

  const days = useMemo(() => {
    const first = narrow ? anchor : startOfWeek(anchor)
    return Array.from({ length: narrow ? 1 : 7 }, (_, i) => addDays(first, i))
  }, [anchor, narrow])
  const from = days[0].getTime()
  const to = addDays(days[days.length - 1], 1).getTime()

  const occ = useMemo(() => {
    const out: Occ[] = []
    for (const e of events ?? []) for (const at of occurrences(e, from, to)) out.push({ e, at })
    return out
  }, [events, from, to])
  const tasksByDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of tasks ?? []) if (t.due) m.set(t.due, [...(m.get(t.due) ?? []), t])
    return m
  }, [tasks])
  const studied = useMemo(() => (sessions ?? []).filter((s) => s.result === 'grown' && s.end > from && s.start < to), [sessions, from, to])

  const step = narrow ? 1 : 7
  const title = narrow
    ? days[0].toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })
    : `${days[0].getDate()}/${days[0].getMonth() + 1} – ${days[6].getDate()}/${days[6].getMonth() + 1}/${days[6].getFullYear()}`

  const createAt = (day: Date, y: number) => {
    const mins = Math.round(((y / HOUR) * 60) / 15) * 15 + H0 * 60
    const at = new Date(day)
    at.setHours(0, mins, 0, 0)
    setDraft({ start: at.getTime(), minutes: 60 })
  }

  const opened = taskOpen ? tasks?.find((t) => t.id === taskOpen) ?? null : null

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex items-center gap-2 text-sm font-medium">
          <CalendarDays className="size-4 text-ink" /> <span className="max-sm:sr-only">Lịch học</span>
        </h1>
        <div className="flex items-center sm:ml-2">
          <Button variant="ghost" size="icon-sm" onClick={() => setAnchor(addDays(anchor, -step))} aria-label="Trước">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAnchor(startOfDay(Date.now()))}>
            Hôm nay
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => setAnchor(addDays(anchor, step))} aria-label="Sau">
            <ChevronRight />
          </Button>
        </div>
        <span className="min-w-0 truncate text-sm font-medium first-letter:uppercase">{title}</span>
        <Button size="sm" className="ml-auto" onClick={() => setDraft({ start: nextHalfHour(), minutes: 60 })}>
          <Plus /> <span className="max-sm:hidden">Thêm lịch học</span>
        </Button>
      </header>

      {/* Hàng tiêu đề ngày + việc đến hạn trong ngày */}
      <div className="flex shrink-0 border-b bg-background pr-[var(--sbw,0px)]">
        <div className="w-14 shrink-0" />
        {days.map((d) => {
          const k = dayKey(d)
          const isToday = k === todayKey()
          const dayTasks = (tasksByDay.get(k) ?? []).sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'))
          return (
            <div key={k} className="min-w-0 flex-1 border-l px-1.5 py-1.5">
              <button onClick={() => narrow || setAnchor(d)} className="flex items-baseline gap-1.5 px-1">
                <span className={cn('text-xs text-muted-foreground', isToday && 'text-ink')}>{WEEKDAYS[d.getDay()]}</span>
                <span className={cn('grid size-7 place-items-center rounded-full text-sm font-semibold tabular-nums', isToday && 'bg-ink text-primary-foreground')}>{d.getDate()}</span>
              </button>
              <div className="mt-1 max-h-20 space-y-0.5 overflow-y-auto">
                {dayTasks.slice(0, 4).map((t) => (
                  <div key={t.id} className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[11.5px] hover:bg-accent">
                    <CheckCircle done={t.status === 'done'} priority={t.priority} onToggle={() => toggleTask(t)} />
                    <button onClick={() => setTaskOpen(t.id)} className={cn('min-w-0 flex-1 truncate text-left', t.status === 'done' && 'text-muted-foreground line-through')}>
                      {t.dueTime && <span className="mr-1 text-muted-foreground tabular-nums">{t.dueTime}</span>}
                      {t.title}
                    </button>
                  </div>
                ))}
                {dayTasks.length > 4 && <div className="px-1 text-[11px] text-muted-foreground">+{dayTasks.length - 4} việc</div>}
              </div>
            </div>
          )
        })}
      </div>

      <div ref={scroller} className="thin-scroll relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative flex" style={{ height: (H1 - H0) * HOUR }}>
          <div className="w-14 shrink-0">
            {Array.from({ length: H1 - H0 }, (_, i) => (
              <div key={i} className="relative" style={{ height: HOUR }}>
                <span className="absolute -top-2 right-2 text-[11px] text-muted-foreground tabular-nums">{i ? `${H0 + i}:00` : ''}</span>
              </div>
            ))}
          </div>
          {days.map((d) => {
            const k = dayKey(d)
            const dayStart = d.getTime()
            const dayEnd = addDays(d, 1).getTime()
            const items = layoutDay(occ.filter((o) => o.at >= dayStart && o.at < dayEnd))
            const isToday = k === todayKey()
            return (
              <div
                key={k}
                className={cn('relative min-w-0 flex-1 cursor-cell border-l', isToday && 'bg-ink/[0.025]')}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return
                  createAt(d, e.nativeEvent.offsetY)
                }}
              >
                {Array.from({ length: H1 - H0 }, (_, i) => (
                  <div key={i} className="pointer-events-none border-t border-border/60" style={{ height: HOUR }} />
                ))}
                {/* Khoảng thời gian đã tập trung thật */}
                {studied
                  .filter((s) => s.end > dayStart && s.start < dayEnd)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="pointer-events-none absolute right-0 w-1.5 rounded-full bg-emerald-500/70"
                      style={{ top: yOf(Math.max(s.start, dayStart), dayStart), height: Math.max(3, ((Math.min(s.end, dayEnd) - Math.max(s.start, dayStart)) / 3_600_000) * HOUR) }}
                      title={`Đã tập trung ${Math.round((s.end - s.start) / 60000)} phút${s.label ? ' · ' + s.label : ''}`}
                    />
                  ))}
                {items.map(({ o, col, cols }) => {
                  const page = o.e.pageId ? pages?.find((p) => p.id === o.e.pageId) : null
                  const past = o.at + o.e.minutes * 60_000 < now
                  const h = Math.max(20, (o.e.minutes / 60) * HOUR - 2)
                  return (
                    <button
                      key={o.e.id + o.at}
                      onClick={() => setDraft({ ...o.e, occurrence: o.at })}
                      className={cn(
                        'absolute overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left text-[11.5px] leading-tight shadow-xs transition-[transform,box-shadow] hover:z-10 hover:shadow-md',
                        past && 'opacity-60',
                      )}
                      style={{
                        top: yOf(o.at, dayStart) + 1,
                        height: h,
                        left: `calc(${(col / cols) * 100}% + 2px)`,
                        width: `calc(${100 / cols}% - 6px)`,
                        background: `color-mix(in oklab, ${o.e.color} 16%, var(--background))`,
                        borderColor: o.e.color,
                      }}
                    >
                      <div className="truncate font-semibold" style={{ color: `color-mix(in oklab, ${o.e.color} 70%, var(--foreground))` }}>
                        {o.e.title || 'Buổi học'}
                      </div>
                      {h > 32 && (
                        <div className="truncate text-muted-foreground tabular-nums">
                          {hhmm(o.at)} – {hhmm(o.at + o.e.minutes * 60_000)}
                        </div>
                      )}
                      {h > 48 && page && <div className="truncate text-muted-foreground">📎 {page.title || 'Trang ghi chú'}</div>}
                    </button>
                  )
                })}
                {isToday && now >= dayStart && now < dayEnd && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: yOf(now, dayStart) }}>
                    <span className="-ml-1 size-2 rounded-full bg-red-500" />
                    <span className="h-px flex-1 bg-red-500" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {draft && <EventDialog key={(draft.id ?? 'new') + (draft.occurrence ?? '')} draft={draft} onClose={() => setDraft(null)} />}
      {opened && <TaskDialog key={opened.id} task={opened} lists={lists ?? []} onClose={() => setTaskOpen(null)} />}
    </div>
  )
}

const yOf = (t: number, dayStart: number) => ((t - dayStart) / 3_600_000 - H0) * HOUR

function nextHalfHour() {
  const d = new Date()
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return d.getTime()
}

/** Xếp các buổi trùng giờ thành nhiều cột cạnh nhau */
function layoutDay(list: Occ[]) {
  const sorted = list.slice().sort((a, b) => a.at - b.at || b.e.minutes - a.e.minutes)
  const out: { o: Occ; col: number; cols: number }[] = []
  let cluster: { o: Occ; col: number }[] = []
  let clusterEnd = 0
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1))
    cluster.forEach((c) => out.push({ ...c, cols }))
    cluster = []
  }
  for (const o of sorted) {
    const end = o.at + o.e.minutes * 60_000
    if (cluster.length && o.at >= clusterEnd) flush()
    const used = new Set(cluster.filter((c) => c.o.at + c.o.e.minutes * 60_000 > o.at).map((c) => c.col))
    let col = 0
    while (used.has(col)) col++
    cluster.push({ o, col })
    clusterEnd = Math.max(clusterEnd, end)
  }
  flush()
  return out
}
