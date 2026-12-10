import { lazy, Suspense, useMemo, useState } from 'react'
import { ArrowRight, CalendarDays, CheckCheck, Flame, GraduationCap, Layers, Play, Sprout } from 'lucide-react'
import { goCalendar, goFocus, goTasks, openPage, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Plant } from '@/focus/Plant'
import { fmtClock } from '@/focus/FocusWidget'
import { elapsed, progress, remaining, startFocus, useFocus, useNow } from '@/focus/store'
import { focusByTask, nextTask, sessionMinutes, streaks } from '@/focus/stats'
import { useDueCards } from '@/focus/useDueCards'
import { addDays, dayKey, dayPhrase, hhmm, occurrences, startOfDay, todayKey, useItems } from '@/lib/planner'
import { daysUntil } from '@/lib/schedule'
import { QuickAdd } from './TasksPage'
import { focusOnTask, PageChip, TaskRow } from './shared'

const Review = lazy(() => import('@/components/Review'))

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

  const nextExam = useMemo(() => {
    const from = startOfDay(now).getTime()
    let best: { title: string; at: number; color: string } | null = null
    for (const e of events ?? []) {
      if (e.type !== 'exam') continue
      const at = occurrences(e, Math.max(from, now), addDays(from, 15).getTime())[0]
      if (at !== undefined && (!best || at < best.at)) best = { title: e.title, at, color: e.color }
    }
    return best
  }, [events, now])

  const dayStart = startOfDay(now).getTime()
  const todayGrown = (sessions ?? []).filter((x) => x.result === 'grown' && x.end >= dayStart)
  const focusMin = todayGrown.reduce((n, x) => n + sessionMinutes(x), 0)
  const trees = todayGrown.length
  const streak = useMemo(() => streaks(sessions ?? []), [sessions])
  const suggest = useMemo(() => nextTask(tasks ?? [], sessions ?? [], today), [tasks, sessions, today])
  const pomos = useMemo(() => focusByTask(sessions ?? []), [sessions])
  const dueCards = useDueCards()
  const [review, setReview] = useState(false)
  /** phút đã tập trung cho mỗi buổi học hôm nay */
  const byEvent = new Map<string, number>()
  for (const x of todayGrown) if (x.eventId) byEvent.set(x.eventId, (byEvent.get(x.eventId) ?? 0) + sessionMinutes(x))
  const goalP = Math.min(1, focusMin / Math.max(1, prefs.goal))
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
        <div className="rounded-xl border bg-card p-3 shadow-card">
          <CardHead icon={<CheckCheck />} title="Việc cần làm" count={openCount} onMore={() => goTasks()} />
          <QuickAdd defaults={{ due: today }} lists={lists ?? []} className="mt-1 mb-1" />
          {todayTasks.length ? (
            <div className="-mx-1">
              {todayTasks.map((t) => (
                <TaskRow key={t.id} t={t} page={t.pageId ? pageById.get(t.pageId) : null} pomos={pomos.get(t.id)?.count} onOpen={() => goTasks()} />
              ))}
            </div>
          ) : (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">Không còn việc nào cho hôm nay.</p>
          )}
        </div>

        <div className="grid gap-3">
          {/* Tập trung */}
          <div className="relative overflow-hidden rounded-xl border bg-card p-3 shadow-card">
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
                    <div className="flex items-baseline gap-2 text-sm">
                      <span>
                        <b className="text-lg tabular-nums">{trees}</b> cây
                      </span>
                      {streak.current > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground tabular-nums" title={streak.todayDone ? `Chuỗi ${streak.current} ngày` : `Tập trung hôm nay để giữ chuỗi ${streak.current} ngày`}>
                          <Flame className={cn('size-3.5', streak.todayDone ? 'text-orange-500' : 'text-muted-foreground')} />
                          {streak.current} ngày
                        </span>
                      )}
                    </div>
                    <div
                      className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuenow={focusMin}
                      aria-valuemax={prefs.goal}
                      aria-label="Mục tiêu tập trung hôm nay"
                      title={`${focusMin}/${prefs.goal} phút mục tiêu hôm nay`}
                    >
                      <div className={cn('h-full rounded-full transition-[width] duration-700', goalP >= 1 ? 'bg-emerald-500' : 'bg-ink')} style={{ width: `${goalP * 100}%` }} />
                    </div>
                    {!suggest && (
                      <Button size="sm" className="mt-2 rounded-full" onClick={() => startFocus()}>
                        <Play className="fill-current" /> {prefs.mode === 'timer' ? `${prefs.minutes} phút` : 'Bấm giờ'}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
            {!running && suggest && (
              <div className="mt-2 flex items-center gap-2 rounded-lg bg-muted/60 py-1.5 pr-1.5 pl-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] text-muted-foreground">Gợi ý tập trung</div>
                  <div className="truncate text-sm font-medium">{suggest.title}</div>
                </div>
                {suggest.estimate ? (
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums" title="Phiên đã làm / dự kiến">
                    {suggest.done}/{suggest.estimate}
                  </span>
                ) : null}
                <Button size="icon-sm" className="rounded-full" onClick={() => focusOnTask(suggest)} aria-label={`Tập trung: ${suggest.title}`} title="Bắt đầu tập trung cho việc này">
                  <Play className="fill-current" />
                </Button>
              </div>
            )}
            {dueCards > 0 && (
              <button onClick={() => setReview(true)} className="mt-1.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                <Layers className="size-3.5 text-ink" />
                <span className="flex-1">
                  <b className="font-medium text-foreground tabular-nums">{dueCards}</b> thẻ ghi nhớ đến hạn ôn
                </span>
                <ArrowRight className="size-3" />
              </button>
            )}
          </div>

          {/* Lịch học */}
          <div className="rounded-xl border bg-card p-3 shadow-card">
            <CardHead icon={<CalendarDays />} title="Lịch học hôm nay" onMore={goCalendar} />
            {nextExam && (
              <button onClick={goCalendar} className="mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-muted-foreground hover:bg-accent">
                <GraduationCap className="size-3.5 shrink-0" style={{ color: nextExam.color }} />
                <span className="min-w-0 flex-1 truncate">
                  Thi <b className="font-medium text-foreground">{nextExam.title}</b> · {dayPhrase(dayKey(nextExam.at))} {hhmm(nextExam.at)}
                </span>
                <span className="shrink-0 font-medium text-ink tabular-nums">{daysUntil(nextExam.at, now) <= 0 ? 'hôm nay' : `còn ${daysUntil(nextExam.at, now)} ngày`}</span>
              </button>
            )}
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
                          {i === 0 && <span className={cn(live ? 'text-emerald-700 dark:text-emerald-400' : 'text-ink')}>{live ? 'đang diễn ra' : `còn ${countdown(at - now)}`}</span>}
                          {!!byEvent.get(e.id) && <span title="Đã tập trung cho buổi này hôm nay">· đã học {byEvent.get(e.id)}′</span>}
                        </div>
                      </div>
                      {page && <PageChip page={page} className="max-sm:hidden" />}
                      {i === 0 && !running && (
                        <Button
                          size="icon-sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => {
                            startFocus({ minutes: e.minutes, label: e.title, pageId: e.pageId ?? null, eventId: e.id, mode: 'timer' })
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
      {review && (
        <Suspense fallback={null}>
          <Review open={review} onOpenChange={setReview} />
        </Suspense>
      )}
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
