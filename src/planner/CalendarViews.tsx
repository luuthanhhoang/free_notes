import { useMemo } from 'react'
import { ChevronLeft, ChevronRight, GraduationCap, MapPin, Play, Target } from 'lucide-react'
import { goGoals } from '@/lib/app'
import type { PageMeta } from '@/db'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { addDays, dayKey, dayLabel, hhmm, startOfDay, startOfWeek, todayKey, WEEKDAYS, type Task } from '@/lib/planner'
import { daysUntil, monthGrid } from '@/lib/schedule'
import { CheckCircle, PageChip, toggleTask } from './shared'
import type { Occ } from './TimeGrid'

const WD_MON = [1, 2, 3, 4, 5, 6, 0]

/** Hạn của một mục tiêu trên lịch (mục tiêu gắn kỳ thi thì kỳ thi đã có mặt, không vẽ lại) */
export interface GoalMark {
  id: string
  title: string
  color: string
  /** “3/5 cột mốc”, “12/40 giờ”… */
  progress?: string
}

/** Dòng hạn mục tiêu: cờ màu, bấm mở trang mục tiêu */
export function GoalMarkButton({ m, dense }: { m: GoalMark; dense?: boolean }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        goGoals(m.id)
      }}
      title={`Hạn mục tiêu: ${m.title}${m.progress ? ' · ' + m.progress : ''}`}
      className={cn(
        'flex w-full min-w-0 items-center gap-1 truncate rounded text-left font-medium hover:brightness-95',
        dense ? 'px-1 py-px text-[11px]' : 'gap-2 rounded-xl px-2 py-1.5 text-sm',
      )}
      style={{ background: `color-mix(in oklab, ${m.color} 16%, transparent)` }}
    >
      <Target className={cn('shrink-0', dense ? 'size-3' : 'size-4')} style={{ color: m.color }} />
      <span className="truncate">{dense ? m.title : `Hạn mục tiêu: ${m.title}`}</span>
      {!dense && m.progress && <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{m.progress}</span>}
    </button>
  )
}

/* ---------- Tháng ---------- */

export function MonthView({
  anchor,
  occByDay,
  tasksByDay,
  goalsByDay,
  narrow,
  onPickDay,
  onOpenEvent,
  onOpenTask,
}: {
  anchor: Date
  occByDay: Map<string, Occ[]>
  tasksByDay: Map<string, Task[]>
  goalsByDay?: Map<string, GoalMark[]>
  narrow: boolean
  onPickDay: (d: Date, open: boolean) => void
  onOpenEvent: (o: Occ) => void
  onOpenTask: (t: Task) => void
}) {
  const cells = useMemo(() => monthGrid(anchor), [anchor])
  const month = anchor.getMonth()
  const today = todayKey()
  const sel = dayKey(anchor)
  const selOcc = occByDay.get(sel) ?? []
  const selTasks = tasksByDay.get(sel) ?? []
  const selGoals = goalsByDay?.get(sel) ?? []
  return (
    <div className="flex min-h-full flex-col">
      <div className="grid shrink-0 grid-cols-7 border-b text-center text-[11px] font-medium text-muted-foreground">
        {WD_MON.map((d) => (
          <div key={d} className="py-1.5">
            {WEEKDAYS[d]}
          </div>
        ))}
      </div>
      <div className={cn('grid grid-cols-7 grid-rows-6', narrow ? 'shrink-0' : 'min-h-0 flex-1')}>
        {cells.map((d) => {
          const k = dayKey(d)
          const occ = occByDay.get(k) ?? []
          const tasks = (tasksByDay.get(k) ?? []).filter((t) => t.status !== 'done')
          const goals = goalsByDay?.get(k) ?? []
          const out = d.getMonth() !== month
          const items = [...occ.map((o) => ({ kind: 'e' as const, o })), ...tasks.map((t) => ({ kind: 't' as const, t }))]
          const max = Math.max(1, 3 - goals.length)
          return (
            <div
              key={k}
              onClick={() => onPickDay(d, !narrow)}
              className={cn(
                'min-w-0 cursor-pointer border-r border-b p-1 transition-colors hover:bg-accent/40',
                narrow ? 'h-14' : 'min-h-24',
                out && 'bg-muted/30',
                narrow && k === sel && 'bg-ink-soft',
              )}
            >
              <div className="flex justify-center sm:justify-start">
                {/* Số ngày là nút thật: Tab tới, Enter chọn ngày (nhấp ô vẫn như cũ) */}
                <button
                  type="button"
                  aria-label={d.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }) + (items.length ? `, ${items.length} mục` : '') + (goals.length ? `, hạn ${goals.length} mục tiêu` : '')}
                  aria-current={k === today ? 'date' : undefined}
                  aria-pressed={narrow ? k === sel : undefined}
                  className={cn(
                    'grid size-6 place-items-center rounded-full text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    out && 'text-muted-foreground',
                    k === today && 'bg-ink font-semibold text-ink-foreground',
                  )}
                >
                  {d.getDate()}
                </button>
              </div>
              {narrow ? (
                <div className="mt-1 flex flex-wrap justify-center gap-0.5">
                  {occ.slice(0, 4).map((o) => (
                    <span key={o.e.id + o.at} className={cn('size-1.5 rounded-full', o.e.type === 'exam' && 'ring-1 ring-foreground/40')} style={{ background: o.e.color }} />
                  ))}
                  {tasks.length > 0 && <span className="size-1.5 rounded-full border border-muted-foreground/60" />}
                  {goals.map((g) => (
                    <Target key={g.id} className="size-2.5" style={{ color: g.color }} aria-hidden />
                  ))}
                </div>
              ) : (
                <div className="mt-0.5 space-y-0.5">
                  {goals.map((g) => (
                    <GoalMarkButton key={g.id} m={g} dense />
                  ))}
                  {items.slice(0, max).map((it) =>
                    it.kind === 'e' ? (
                      <button
                        key={it.o.e.id + it.o.at}
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenEvent(it.o)
                        }}
                        className="flex w-full items-center gap-1 truncate rounded px-1 py-px text-left text-[11px] hover:bg-accent"
                        style={it.o.e.type === 'exam' ? { background: `color-mix(in oklab, ${it.o.e.color} 22%, transparent)` } : undefined}
                      >
                        {it.o.e.type === 'exam' ? <GraduationCap className="size-3 shrink-0" style={{ color: it.o.e.color }} /> : <span className="size-1.5 shrink-0 rounded-full" style={{ background: it.o.e.color }} />}
                        <span className="text-muted-foreground tabular-nums">{hhmm(it.o.at)}</span>
                        <span className="truncate">{it.o.e.title}</span>
                      </button>
                    ) : (
                      <button
                        key={it.t.id}
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenTask(it.t)
                        }}
                        className="flex w-full items-center gap-1 truncate rounded px-1 py-px text-left text-[11px] hover:bg-accent"
                      >
                        <span className="size-2 shrink-0 rounded-full border border-muted-foreground/60" />
                        <span className="truncate">{it.t.title}</span>
                      </button>
                    ),
                  )}
                  {items.length > max && <div className="px-1 text-[10.5px] text-muted-foreground">+{items.length - max} nữa</div>}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {narrow && (
        <div className="px-3 pt-3 pb-24">
          <h3 className="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{dayLabel(sel)}</h3>
          <DayList occ={selOcc} tasks={selTasks} goals={selGoals} now={Date.now()} onOpenEvent={onOpenEvent} onOpenTask={onOpenTask} />
          {!selOcc.length && !selTasks.length && !selGoals.length && <p className="px-1 py-3 text-sm text-muted-foreground">Không có lịch hay việc nào.</p>}
        </div>
      )}
    </div>
  )
}

/* ---------- Lịch trình (danh sách theo ngày) ---------- */

export function AgendaView({
  anchor,
  occByDay,
  tasksByDay,
  goalsByDay,
  pages,
  now,
  days,
  onMore,
  onOpenEvent,
  onOpenTask,
  onStudy,
}: {
  anchor: Date
  occByDay: Map<string, Occ[]>
  tasksByDay: Map<string, Task[]>
  goalsByDay?: Map<string, GoalMark[]>
  pages: Map<string, PageMeta>
  now: number
  days: number
  onMore: () => void
  onOpenEvent: (o: Occ) => void
  onOpenTask: (t: Task) => void
  onStudy: (o: Occ) => void
}) {
  const list = Array.from({ length: days }, (_, i) => addDays(startOfDay(anchor), i)).filter((d) => {
    const k = dayKey(d)
    return occByDay.get(k)?.length || tasksByDay.get(k)?.some((t) => t.status !== 'done') || goalsByDay?.get(k)?.length
  })
  return (
    <div className="mx-auto max-w-2xl px-4 pt-4 pb-24 sm:px-6">
      {list.map((d) => {
        const k = dayKey(d)
        return (
          <section key={k} className="planner-in flex gap-4 border-b py-3 last:border-0">
            <div className="w-12 shrink-0 pt-1 text-center">
              <div className={cn('text-[11px] text-muted-foreground', k === todayKey() && 'text-ink')}>{WEEKDAYS[d.getDay()]}</div>
              <div className={cn('mx-auto grid size-8 place-items-center rounded-full text-lg font-semibold tabular-nums', k === todayKey() && 'bg-ink text-ink-foreground')}>{d.getDate()}</div>
              <div className="text-[10.5px] text-muted-foreground">th {d.getMonth() + 1}</div>
            </div>
            <div className="min-w-0 flex-1">
              <DayList occ={occByDay.get(k) ?? []} tasks={(tasksByDay.get(k) ?? []).filter((t) => t.status !== 'done')} goals={goalsByDay?.get(k)} pages={pages} now={now} onOpenEvent={onOpenEvent} onOpenTask={onOpenTask} onStudy={onStudy} />
            </div>
          </section>
        )
      })}
      {!list.length && (
        <div className="planner-in mt-12 text-center">
          <p className="font-medium">Chưa có lịch nào trong {days} ngày tới</p>
          <p className="mt-1 text-sm text-muted-foreground">Thêm buổi học, lịch thi hoặc nhập thời khoá biểu từ tệp .ics.</p>
        </div>
      )}
      <div className="mt-4 text-center">
        <Button variant="ghost" size="sm" onClick={onMore}>
          Xem thêm 30 ngày
        </Button>
      </div>
    </div>
  )
}

export function DayList({
  occ,
  tasks,
  goals,
  pages,
  now,
  onOpenEvent,
  onOpenTask,
  onStudy,
}: {
  occ: Occ[]
  tasks: Task[]
  goals?: GoalMark[]
  pages?: Map<string, PageMeta>
  now: number
  onOpenEvent: (o: Occ) => void
  onOpenTask: (t: Task) => void
  onStudy?: (o: Occ) => void
}) {
  return (
    <ul className="space-y-1">
      {goals?.map((g) => (
        <li key={g.id}>
          <GoalMarkButton m={g} />
        </li>
      ))}
      {occ.map((o) => {
        const page = o.e.pageId ? pages?.get(o.e.pageId) : null
        const exam = o.e.type === 'exam'
        const left = daysUntil(o.at, now)
        const live = o.at <= now && now < o.at + o.e.minutes * 60_000
        return (
          <li key={o.e.id + o.at}>
            {/* Cả dòng nhấp được; phần tên là nút thật cho bàn phím (không lồng nút “Học ngay” vào trong một nút) */}
            <div
              onClick={() => onOpenEvent(o)}
              className="group/ag flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-accent/60"
            >
              <span className={cn('h-9 w-1 shrink-0 rounded-full', o.e.type === 'study' && 'opacity-50')} style={{ background: o.e.color }} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  {exam && <GraduationCap className="size-3.5 shrink-0" style={{ color: o.e.color }} />}
                  <button type="button" className="truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                    {o.e.title}
                  </button>
                  {exam && left > 0 && <span className="shrink-0 rounded-full bg-ink-soft px-1.5 text-[10.5px] font-medium text-ink">còn {left} ngày</span>}
                  {live && <span className="shrink-0 text-[11px] font-normal text-emerald-700 dark:text-emerald-400">đang diễn ra</span>}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {hhmm(o.at)} – {hhmm(o.at + o.e.minutes * 60_000)}
                  </span>
                  {o.e.place && (
                    <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
                      <MapPin className="size-3 shrink-0" />
                      {o.e.place}
                    </span>
                  )}
                </div>
              </div>
              {page && <PageChip page={page} className="max-sm:hidden" />}
              {onStudy && o.at + o.e.minutes * 60_000 > now && (
                <Button
                  size="icon-sm"
                  variant="outline"
                  className="shrink-0 rounded-full opacity-0 group-hover/ag:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation()
                    onStudy(o)
                  }}
                  aria-label="Học ngay"
                  title="Học ngay (mở ghi chú và bắt đầu tập trung)"
                >
                  <Play className="fill-current" />
                </Button>
              )}
            </div>
          </li>
        )
      })}
      {tasks.map((t) => (
        <li key={t.id}>
          <div onClick={() => onOpenTask(t)} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-accent/60">
            <span className="grid w-1 place-items-center">
              <CheckCircle size={15} done={t.status === 'done'} priority={t.priority} onToggle={() => toggleTask(t)} />
            </span>
            <button type="button" className={cn('ml-1.5 min-w-0 flex-1 truncate text-sm rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background', t.status === 'done' && 'text-muted-foreground line-through')}>
              {t.title}
              {t.status === 'done' && <span className="sr-only">, đã xong</span>}
            </button>
            {t.dueTime && <span className="text-xs text-muted-foreground tabular-nums">{t.dueTime}</span>}
          </div>
        </li>
      ))}
    </ul>
  )
}

/* ---------- Lịch tháng nhỏ (khung bên) ---------- */

export function MiniMonth({ anchor, marks, onPick, onShift }: { anchor: Date; marks: Set<string>; onPick: (d: Date) => void; onShift: (n: number) => void }) {
  const cells = useMemo(() => monthGrid(anchor), [anchor])
  const sel = dayKey(anchor)
  const today = todayKey()
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-sm font-medium first-letter:uppercase">{anchor.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' })}</span>
        <div className="flex">
          <Button variant="ghost" size="icon-xs" onClick={() => onShift(-1)} aria-label="Tháng trước">
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={() => onShift(1)} aria-label="Tháng sau">
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10.5px] text-muted-foreground">
        {WD_MON.map((d) => (
          <div key={d} className="py-1">
            {WEEKDAYS[d]}
          </div>
        ))}
        {cells.map((d) => {
          const k = dayKey(d)
          return (
            <button
              key={k}
              onClick={() => onPick(d)}
              aria-label={d.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }) + (marks.has(k) ? ', có lịch' : '')}
              aria-current={k === today ? 'date' : undefined}
              aria-pressed={k === sel}
              className={cn(
                'relative mx-auto grid size-7 place-items-center rounded-full text-xs tabular-nums transition-colors hover:bg-accent',
                d.getMonth() !== anchor.getMonth() && 'text-muted-foreground',
                k === sel && 'bg-ink-soft font-semibold text-ink',
                k === today && 'bg-ink font-semibold text-ink-foreground hover:bg-ink',
              )}
            >
              {d.getDate()}
              {marks.has(k) && k !== today && <span className="absolute bottom-0.5 size-1 rounded-full bg-ink/70" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ---------- Thanh tuần (điện thoại) ---------- */

export function WeekStrip({ anchor, marks, onPick }: { anchor: Date; marks: Set<string>; onPick: (d: Date) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i))
  const sel = dayKey(anchor)
  const today = todayKey()
  return (
    <div className="grid grid-cols-7 px-1 pb-1">
      {days.map((d) => {
        const k = dayKey(d)
        return (
          <button key={k} onClick={() => onPick(d)} className="flex flex-col items-center gap-0.5 rounded-xl py-1">
            <span className={cn('text-[10.5px] text-muted-foreground', k === today && 'text-ink')}>{WEEKDAYS[d.getDay()]}</span>
            <span
              className={cn(
                'grid size-8 place-items-center rounded-full text-sm tabular-nums transition-colors',
                k === sel && 'bg-foreground font-semibold text-background',
                k === today && k !== sel && 'font-semibold text-ink',
              )}
            >
              {d.getDate()}
            </span>
            <span className={cn('size-1 rounded-full', marks.has(k) ? 'bg-ink/70' : 'bg-transparent')} />
          </button>
        )
      })}
    </div>
  )
}
