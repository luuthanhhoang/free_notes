import { useMemo } from 'react'
import { ArrowRight, CalendarDays, CheckCheck, Play, Sprout } from 'lucide-react'
import { goCalendar, goFocus, goTasks, openPage, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Plant } from '@/focus/Plant'
import { fmtClock } from '@/focus/FocusWidget'
import { elapsed, progress, remaining, startFocus, useFocus, useNow } from '@/focus/store'
import { addDays, hhmm, occurrences, startOfDay, todayKey, useItems } from '@/lib/planner'
import { QuickAdd } from './TasksPage'
import { PageChip, TaskRow } from './shared'

/* Trang chủ → “Hôm nay”: việc cần làm, buổi học sắp tới và thời gian tập trung ở cùng một chỗ */
export default function TodayPanel() {
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const events = useItems('event')
  const sessions = useItems('focus')
  const pages = usePages()
  const { s, prefs } = useFocus()
  const now = useNow(true, s.phase === 'idle' ? 30_000 : 1000)

  const today = todayKey()
  const todayTasks = useMemo(
    () =>
      (tasks ?? [])
        .filter((t) => t.status !== 'done' && t.due && t.due <= today)
        .sort((a, b) => b.priority - a.priority || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'))
        .slice(0, 5),
    [tasks, today],
  )
  const openCount = (tasks ?? []).filter((t) => t.status !== 'done' && t.due && t.due <= today).length
  const doneToday = (tasks ?? []).filter((t) => t.status === 'done' && t.doneAt && t.doneAt >= startOfDay(now).getTime()).length

  const classes = useMemo(() => {
    const from = startOfDay(now).getTime()
    const to = addDays(from, 1).getTime()
    return (events ?? [])
      .flatMap((e) => occurrences(e, from, to).map((at) => ({ e, at })))
      .filter((o) => o.at + o.e.minutes * 60_000 > now)
      .sort((a, b) => a.at - b.at)
      .slice(0, 3)
  }, [events, now])

  const focusMin = (sessions ?? []).filter((x) => x.result === 'grown' && x.end >= startOfDay(now).getTime()).reduce((n, x) => n + Math.round((x.end - x.start) / 60000), 0)
  const trees = (sessions ?? []).filter((x) => x.result === 'grown' && x.end >= startOfDay(now).getTime()).length
  const pageById = new Map((pages ?? []).map((p) => [p.id, p]))
  const running = s.phase !== 'idle'

  return (
    <section aria-labelledby="today" className="mt-12">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="today" className="text-sm font-medium text-foreground/80">
          Hôm nay
        </h2>
        <span className="text-xs text-muted-foreground">
          {doneToday ? `Đã xong ${doneToday} việc · ` : ''}
          {focusMin} phút tập trung
        </span>
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Việc hôm nay */}
        <div className="rounded-2xl border bg-card p-3 shadow-xs">
          <CardHead icon={<CheckCheck />} title="Việc cần làm" count={openCount} onMore={() => goTasks()} />
          <QuickAdd defaults={{ due: today }} lists={lists ?? []} className="mt-1 mb-1" />
          {todayTasks.length ? (
            <div className="-mx-1">
              {todayTasks.map((t) => (
                <TaskRow key={t.id} t={t} page={t.pageId ? pageById.get(t.pageId) : null} onOpen={() => goTasks()} />
              ))}
            </div>
          ) : (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">Không còn việc nào cho hôm nay ✨</p>
          )}
        </div>

        <div className="grid gap-3">
          {/* Tập trung */}
          <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-emerald-50 to-card p-3 shadow-xs dark:from-emerald-950/30">
            <CardHead icon={<Sprout />} title="Tập trung" onMore={goFocus} />
            <div className="flex items-center gap-3">
              <Plant kind={running ? s.plant : prefs.plant} p={running && s.phase === 'focus' ? progress(s, now) : 1} className="size-20 shrink-0" />
              <div className="min-w-0 flex-1">
                {running ? (
                  <>
                    <div className="font-mono text-2xl font-semibold tabular-nums">
                      {fmtClock(s.mode === 'stopwatch' && s.phase === 'focus' ? elapsed(s, now) : remaining(s, now))}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{s.phase === 'break' ? 'Đang nghỉ' : s.label || 'Cây đang lớn…'}</div>
                  </>
                ) : (
                  <>
                    <div className="text-sm">
                      <b className="text-lg tabular-nums">{trees}</b> cây hôm nay
                    </div>
                    <Button size="sm" className="mt-1.5 rounded-full" onClick={() => startFocus()}>
                      <Play className="fill-current" /> {prefs.mode === 'timer' ? `${prefs.minutes} phút` : 'Bấm giờ'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Lịch học */}
          <div className="rounded-2xl border bg-card p-3 shadow-xs">
            <CardHead icon={<CalendarDays />} title="Lịch học hôm nay" onMore={goCalendar} />
            {classes.length ? (
              <ul className="space-y-1">
                {classes.map(({ e, at }, i) => {
                  const live = at <= now
                  const page = e.pageId ? pageById.get(e.pageId) : null
                  return (
                    <li key={e.id + at} className={cn('flex items-center gap-2.5 rounded-xl px-2 py-1.5', i === 0 && 'bg-muted/60')}>
                      <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: e.color }} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{e.title}</div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                          {hhmm(at)} – {hhmm(at + e.minutes * 60_000)}
                          {i === 0 && <span className={cn(live ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink')}>{live ? 'đang diễn ra' : `còn ${countdown(at - now)}`}</span>}
                        </div>
                      </div>
                      {page && <PageChip page={page} className="max-sm:hidden" />}
                      {i === 0 && !running && (
                        <Button
                          size="icon-sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => {
                            startFocus({ minutes: e.minutes, label: e.title, pageId: e.pageId ?? null, mode: 'timer' })
                            if (e.pageId) openPage(e.pageId)
                          }}
                          aria-label="Học ngay"
                          title="Học ngay (mở ghi chú và bắt đầu tập trung)"
                        >
                          <Play className="fill-current" />
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <button onClick={goCalendar} className="w-full rounded-xl px-2 py-3 text-left text-sm text-muted-foreground hover:bg-accent">
                Không còn buổi học nào hôm nay. <span className="text-ink">Lên lịch →</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

const countdown = (ms: number) => {
  const m = Math.round(ms / 60000)
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60 ? `${m % 60} phút` : ''}`.trim()
}

function CardHead({ icon, title, count, onMore }: { icon: React.ReactNode; title: string; count?: number; onMore: () => void }) {
  return (
    <div className="mb-1 flex items-center gap-2 px-1">
      <span className="text-ink [&_svg]:size-4">{icon}</span>
      <h3 className="text-sm font-medium">{title}</h3>
      {!!count && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
      <button onClick={onMore} className="ml-auto flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
        Xem tất cả <ArrowRight className="size-3" />
      </button>
    </div>
  )
}
