import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Flag,
  GraduationCap,
  Layers,
  Minus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Sprout,
  Target,
  Trash2,
  X,
} from 'lucide-react'
import { nanoid } from 'nanoid'
import { goCalendar, goGoals, goReview, goTasks, pageTitle, usePages } from '@/lib/app'
import { DAY, addDays, dayKey, dayLabel, hhmm, startOfDay, todayKey, useItems, WEEKDAYS, type Task } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SidebarToggle } from '@/components/Topbar'
import { ScrollPage } from '@/components/ScrollPage'
import { SpaceIcon } from '@/components/concepts'
import { QuickAdd } from '@/planner/QuickAdd'
import { TaskDialog, TaskRow } from '@/planner/shared'
import { startFocus, useFocus } from '@/focus/store'
import { sessionMinutes } from '@/focus/minutes'
import { useSubjects, useSubjectResolver, goSubject } from '@/subjects/store'
import { useSubjectCards } from '@/subjects/useSubjectCards'
import { goalSessions, goalTasks, MEASURES, type Goal, type Milestone } from './model'
import { completeGoal, deleteGoal, patchGoal, reopenGoal, setTaskGoal, useGoalViews, type GoalView } from './store'
import { CountdownTile, dueText, PACE_CLS, PACE_TEXT, ProgressBar } from './ui'
import { openGoalDialog } from './open'

/** /goals — mọi mục tiêu; /goals/<id> — một mục tiêu */
export default function GoalsPage({ id }: { id?: string }) {
  const views = useGoalViews()
  if (!views) return null
  if (id) {
    const v = views.find((x) => x.g.id === id)
    return v ? <GoalDetail key={id} v={v} /> : <Missing />
  }
  return <GoalList views={views} />
}

/* ---------- Danh sách ---------- */

/** Gợi ý để bắt đầu nhanh — điền sẵn hộp thoại */
const IDEAS: { title: string; hint: string; draft: Parameters<typeof openGoalDialog>[0] }[] = [
  { title: 'Ôn thi cuối kỳ', hint: 'Đếm ngược tới kỳ thi trên lịch, chia thành cột mốc', draft: { draft: { title: 'Ôn thi cuối kỳ', measure: 'milestones' }, dueMode: 'event' } },
  { title: 'Học 40 giờ trong tháng', hint: 'Tính từ các phiên tập trung', draft: { draft: { title: 'Học 40 giờ trong tháng', measure: 'focus', target: 40, due: dayKey(addDays(Date.now(), 30)) } } },
  { title: 'Đọc 12 cuốn sách', hint: 'Tự đếm, mỗi cuốn bấm +1', draft: { draft: { title: 'Đọc 12 cuốn sách', measure: 'count', target: 12, unit: 'cuốn', due: `${new Date().getFullYear()}-12-31` } } },
  { title: 'Hoàn thành đồ án', hint: 'Tiến độ theo các việc cần làm', draft: { draft: { title: 'Hoàn thành đồ án', measure: 'tasks' } } },
]

function GoalList({ views }: { views: GoalView[] }) {
  const active = views.filter((v) => v.g.status === 'active')
  const done = views.filter((v) => v.g.status !== 'active').sort((a, b) => (b.g.doneAt ?? 0) - (a.g.doneAt ?? 0))
  const [showDone, setShowDone] = useState(false)
  return (
    <ScrollPage>
      <div className="mx-auto w-full max-w-4xl px-6 pt-6 pb-24 sm:px-10 lg:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-[2.2rem] leading-tight font-semibold tracking-[-0.015em]">Mục tiêu</h1>
            <p className="mt-1 text-sm text-muted-foreground">Đích đến của bạn — Mực đếm ngược và tính tiến độ từ việc, lịch và phiên tập trung.</p>
          </div>
          <Button onClick={() => void openGoalDialog()}>
            <Plus /> Mục tiêu mới
          </Button>
        </div>

        {active.length ? (
          <div className="mt-8 grid gap-3 md:grid-cols-2">
            {active.map((v) => (
              <GoalCard key={v.g.id} v={v} />
            ))}
          </div>
        ) : (
          <section className="mt-8 rounded-2xl border bg-card p-5 shadow-card sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink-soft text-ink">
                <Target className="size-5" />
              </span>
              <div>
                <h2 className="font-medium">Chưa có mục tiêu nào</h2>
                <p className="mt-1 text-sm text-muted-foreground">Một mục tiêu có hạn giúp bạn biết hôm nay cần làm bao nhiêu. Bắt đầu từ một gợi ý:</p>
              </div>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {IDEAS.map((i) => (
                <button
                  key={i.title}
                  onClick={() => void openGoalDialog(i.draft)}
                  className="group rounded-xl border px-3.5 py-3 text-left transition-colors hover:border-foreground/20 hover:bg-accent/40"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {i.title}
                    <ArrowRight className="ml-auto size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{i.hint}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {done.length > 0 && (
          <section className="mt-10">
            <button onClick={() => setShowDone((x) => !x)} className="flex items-center gap-1.5 rounded-md px-1 py-1 text-sm font-medium text-foreground/80 hover:text-foreground" aria-expanded={showDone}>
              <ChevronDown className={cn('size-4 transition-transform', !showDone && '-rotate-90')} />
              Đã hoàn thành
              <span className="text-xs font-normal text-muted-foreground tabular-nums">{done.length}</span>
            </button>
            {showDone && (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {done.map((v) => (
                  <GoalCard key={v.g.id} v={v} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </ScrollPage>
  )
}

function GoalCard({ v }: { v: GoalView }) {
  const { g, progress, pace } = v
  const isDone = g.status !== 'active'
  return (
    <button
      onClick={() => goGoals(g.id)}
      className={cn('group flex items-start gap-3.5 rounded-xl border bg-card p-3.5 text-left shadow-card transition-colors hover:border-foreground/20', isDone && 'opacity-75')}
    >
      <CountdownTile days={v.days} color={g.color} done={isDone} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">{g.title}</span>
          {g.pinned && !isDone && <Pin className="size-3 shrink-0 text-muted-foreground" aria-label="Đã ghim" />}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{dueText(v)}</span>
        {progress.value !== null ? (
          <>
            <ProgressBar value={progress.value} expected={pace?.elapsed} color={g.color} className="mt-2.5" />
            <span className="mt-1.5 flex items-center gap-2 text-xs">
              <span className="text-muted-foreground tabular-nums">{progress.label}</span>
              {pace && <span className={cn('ml-auto', PACE_CLS[pace.state])}>{PACE_TEXT[pace.state]}</span>}
            </span>
          </>
        ) : (
          pace && <ProgressBar value={pace.elapsed} color={`color-mix(in oklab, ${g.color} 45%, transparent)`} className="mt-2.5" />
        )}
      </span>
    </button>
  )
}

/* ---------- Chi tiết ---------- */

function GoalDetail({ v }: { v: GoalView }) {
  const { g, progress, pace, target } = v
  const pages = usePages()
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const subjects = useSubjects()
  const r = useSubjectResolver()
  const { s: focus } = useFocus()
  const [openTask, setOpenTask] = useState<string | null>(null)
  const isDone = g.status !== 'active'
  const space = g.folderId ? subjects?.find((s) => s.folderId === g.folderId) : undefined
  const folder = g.folderId ? pages?.find((p) => p.id === g.folderId && !p.trashed) : undefined
  const spaceName = folder ? pageTitle(folder) : null

  const linked = useMemo(() => goalTasks(g.id, tasks ?? []).filter((t) => !t.repeatOf), [g.id, tasks])
  const open = linked.filter((t) => t.status !== 'done')
  const doneTasks = linked.filter((t) => t.status === 'done')
  const goalFocus = useMemo(
    () => goalSessions(g, { tasks: tasks ?? [], sessions: sessions ?? [], inSpace: r ? (s, f) => r.ofFocus(s)?.folderId === f : undefined }),
    [g, tasks, sessions, r],
  )
  const pct = progress.value !== null ? Math.round(progress.value * 100) : null
  const ready = !isDone && progress.value === 1

  const focusNow = () => startFocus({ label: g.title, goalId: g.id, pageId: g.folderId ?? null })

  return (
    <div className="thin-scroll h-full overflow-y-auto" style={{ ['--goal' as string]: g.color }}>
      <header className="sticky top-0 z-20 flex h-12 items-center gap-1 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => goGoals()}>
          <ArrowLeft /> Mục tiêu
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {!isDone && (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => patchGoal(g.id, { pinned: !g.pinned })} aria-pressed={!!g.pinned}>
              {g.pinned ? <PinOff /> : <Pin />} <span className="max-sm:hidden">{g.pinned ? 'Bỏ ghim' : 'Ghim lên thanh bên'}</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => void openGoalDialog({ goal: g })}>
            <Pencil /> <span className="max-sm:hidden">Sửa</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Thêm thao tác">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {isDone ? (
                <DropdownMenuItem onSelect={() => reopenGoal(g)}>
                  <RotateCcw /> Theo đuổi lại
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => completeGoal(g)}>
                  <Check /> Đánh dấu hoàn thành
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  void deleteGoal(g)
                  goGoals()
                }}
              >
                <Trash2 /> Xoá mục tiêu
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl px-4 pt-4 pb-24 sm:px-8 lg:pt-8">
        {/* Đầu trang: đếm ngược lớn */}
        <div className="flex items-start gap-5">
          <CountdownTile days={v.days} color={g.color} done={isDone} size="lg" />
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: `color-mix(in oklab, ${g.color} 55%, var(--foreground))` }}>
              <span className="size-2 rounded-full" style={{ background: g.color }} />
              {isDone ? 'Đã hoàn thành' : (MEASURES.find((m) => m.id === g.measure)?.label ?? 'Mục tiêu')}
            </div>
            <h1 className="mt-1 font-heading text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{g.title}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{dueText(v)}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {target?.event && (
                <LinkChip onClick={() => goCalendar(dayKey(target.at))} icon={target.event.type === 'exam' ? <GraduationCap style={{ color: target.event.color }} /> : <CalendarDays />}>
                  {target.event.title} · {hhmm(target.at)}
                  {target.event.place ? ` · ${target.event.place}` : ''}
                </LinkChip>
              )}
              {space && spaceName && (
                <LinkChip onClick={() => goSubject(space.folderId)} icon={<SpaceIcon style={{ color: space.color }} />}>
                  {spaceName}
                </LinkChip>
              )}
            </div>
          </div>
        </div>

        {g.why && (
          <blockquote className="mt-6 border-l-2 pl-4 font-heading text-[15px] leading-relaxed text-foreground/80 italic" style={{ borderColor: g.color }}>
            {g.why}
          </blockquote>
        )}

        {/* Tiến độ + nhịp */}
        <section className="mt-6 rounded-2xl border bg-card p-4 shadow-card sm:p-5" aria-label="Tiến độ">
          {pct !== null ? (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-heading text-4xl font-semibold tabular-nums">{pct}%</span>
                <span className="text-sm text-muted-foreground tabular-nums">{progress.label}</span>
                {pace && <span className={cn('ml-auto text-sm font-medium', PACE_CLS[pace.state])}>{PACE_TEXT[pace.state]}</span>}
              </div>
              <ProgressBar value={progress.value!} expected={pace?.elapsed} color={g.color} className="mt-3 h-2" />
            </>
          ) : (
            <>
              <div className="flex items-baseline gap-3">
                <span className="font-heading text-4xl font-semibold tabular-nums">{pace ? Math.round(pace.elapsed * 100) : 0}%</span>
                <span className="text-sm text-muted-foreground">thời gian đã trôi qua</span>
              </div>
              <ProgressBar value={pace?.elapsed ?? 0} color={g.color} className="mt-3 h-2" />
            </>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {pace?.perDay && !isDone && (
              <p className="mr-auto text-sm">
                Để kịp hạn: <span className="font-medium">{pace.perDay}</span>
              </p>
            )}
            {ready && (
              <Button size="sm" onClick={() => completeGoal(g)} className="mr-auto">
                <Check /> Đã đạt — đánh dấu hoàn thành
              </Button>
            )}
            {g.measure === 'count' && !isDone && (
              <div className="ml-auto flex items-center gap-1">
                <Button variant="outline" size="icon-sm" aria-label="Bớt 1" disabled={!g.current} onClick={() => patchGoal(g.id, { current: Math.max(0, (g.current ?? 0) - 1) })}>
                  <Minus />
                </Button>
                <Button size="sm" onClick={() => patchGoal(g.id, { current: (g.current ?? 0) + 1 })}>
                  <Plus /> 1 {g.unit}
                </Button>
              </div>
            )}
            {!isDone && (
              <Button variant={g.measure === 'count' ? 'outline' : 'default'} size="sm" className={cn(g.measure !== 'count' && 'ml-auto')} disabled={focus.phase !== 'idle'} onClick={focusNow}>
                <Sprout /> Tập trung cho mục tiêu
              </Button>
            )}
          </div>
        </section>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {(g.measure === 'milestones' || !!g.milestones?.length) && <Milestones g={g} />}

          <Card icon={<CheckCheck />} title="Việc góp vào mục tiêu" count={open.length} onMore={linked.length ? () => goTasks('all') : undefined} className={cn(g.measure === 'tasks' && 'md:col-span-2')}>
            {!isDone && (
              <QuickAdd defaults={{ goalId: g.id, listId: space?.listId ?? null }} lists={lists ?? []} className="mb-1" />
            )}
            <div className="-mx-1">
              {open.map((t) => (
                <TaskRow key={t.id} t={t} onOpen={(x) => setOpenTask(x.id)} lists={lists} />
              ))}
            </div>
            {!linked.length && <p className="px-1 py-2 text-sm text-muted-foreground">Chưa có việc nào. Gõ việc ở trên, hoặc gắn việc có sẵn.</p>}
            <div className="mt-1 flex items-center gap-2 px-1 text-xs text-muted-foreground">
              {doneTasks.length > 0 && <span>Đã xong {doneTasks.length} việc</span>}
              {!isDone && <AttachTask goalId={g.id} tasks={tasks ?? []} />}
            </div>
          </Card>

          <FocusCard minutes={goalFocus} g={g} />

          {space && <SpaceCard folderId={space.folderId} color={space.color} name={spaceName ?? 'Không gian'} />}
        </div>
      </div>
      <TaskDialog task={(tasks ?? []).find((t) => t.id === openTask) ?? null} lists={lists ?? []} onClose={() => setOpenTask(null)} />
    </div>
  )
}

/* ---------- Các khối ---------- */

function Milestones({ g }: { g: Goal }) {
  const [text, setText] = useState('')
  const list = g.milestones ?? []
  const save = (m: Milestone[]) => patchGoal(g.id, { milestones: m })
  const add = () => {
    const t = text.trim()
    if (!t) return
    void save([...list, { id: nanoid(8), title: t, done: false }])
    setText('')
  }
  return (
    <Card icon={<Flag />} title="Cột mốc" count={list.filter((m) => !m.done).length}>
      <ol className="space-y-0.5">
        {list.map((m, i) => (
          <li key={m.id} className="group/ms flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-accent/50">
            <button
              onClick={() => save(list.map((x) => (x.id === m.id ? { ...x, done: !x.done } : x)))}
              className={cn('grid size-5 shrink-0 place-items-center rounded-full border-2 text-white transition-colors', m.done ? 'border-transparent' : 'border-muted-foreground/40 hover:border-foreground/60')}
              style={m.done ? { background: g.color } : undefined}
              aria-label={m.done ? `Bỏ đánh dấu ${m.title}` : `Đánh dấu xong ${m.title}`}
              aria-pressed={m.done}
            >
              {m.done ? <Check className="size-3" strokeWidth={3} /> : <span className="text-[9px] font-semibold text-muted-foreground tabular-nums">{i + 1}</span>}
            </button>
            <span className={cn('min-w-0 flex-1 truncate text-sm', m.done && 'text-muted-foreground line-through')}>{m.title}</span>
            <button
              onClick={() => save(list.filter((x) => x.id !== m.id))}
              className="grid size-6 place-items-center rounded text-muted-foreground opacity-0 group-hover/ms:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
              aria-label={`Xoá cột mốc ${m.title}`}
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ol>
      <form
        className="mt-1 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={list.length ? 'Thêm cột mốc…' : 'Cột mốc đầu tiên: Ôn xong chương 1…'} className="h-8" aria-label="Thêm cột mốc" />
        <Button type="submit" variant="outline" size="icon-sm" disabled={!text.trim()} aria-label="Thêm cột mốc">
          <Plus />
        </Button>
      </form>
    </Card>
  )
}

/** Phút tập trung cho mục tiêu: tổng, 14 ngày gần nhất */
function FocusCard({ minutes, g }: { minutes: import('@/lib/planner').FocusSession[]; g: Goal }) {
  const total = minutes.reduce((n, s) => n + sessionMinutes(s), 0)
  const bars = useMemo(() => {
    const from = startOfDay(addDays(Date.now(), -13)).getTime()
    const out = Array.from({ length: 14 }, (_, i) => ({ day: from + i * DAY, min: 0 }))
    for (const s of minutes) {
      const i = Math.floor((startOfDay(s.start).getTime() - from) / DAY)
      if (i >= 0 && i < 14) out[i].min += sessionMinutes(s)
    }
    return out
  }, [minutes])
  const max = Math.max(30, ...bars.map((b) => b.min))
  const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`)
  return (
    <Card icon={<Sprout />} title="Thời gian tập trung">
      <div className="px-1">
        <div className="text-2xl font-semibold tabular-nums">{fmt(total)}</div>
        <p className="text-xs text-muted-foreground">
          {minutes.length} phiên tính cho mục tiêu
          {g.folderId || g.eventId ? ' (kể cả phiên trong không gian / cho kỳ thi đã gắn)' : ''}
        </p>
        <div className="mt-3 flex h-16 items-end gap-1" aria-label="Phút tập trung 14 ngày qua">
          {bars.map((b) => (
            <div key={b.day} className="flex flex-1 flex-col items-center gap-1" title={`${dayLabel(dayKey(b.day))}: ${b.min} phút`}>
              <div className="w-full rounded-sm" style={{ height: `${Math.max(2, (b.min / max) * 52)}px`, background: b.min ? g.color : 'color-mix(in oklab, var(--foreground) 8%, transparent)' }} />
              <span className={cn('text-[9px] text-muted-foreground', dayKey(b.day) === todayKey() && 'font-semibold text-foreground')}>{WEEKDAYS[new Date(b.day).getDay()]}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

function SpaceCard({ folderId, color, name }: { folderId: string; color: string; name: string }) {
  const pages = usePages()
  const cards = useSubjectCards(folderId, pages)
  const due = cards ? cards.counts.fresh + cards.counts.learning + cards.counts.review : 0
  return (
    <Card icon={<Layers />} title={`Ôn tập · ${name}`} onMore={() => goSubject(folderId)}>
      <div className="flex items-center gap-3 px-1 py-1">
        <div className="min-w-0 flex-1">
          <div className="text-2xl font-semibold tabular-nums">
            {cards ? due : '…'}
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">lượt cần ôn hôm nay</span>
          </div>
          <p className="text-xs text-muted-foreground">{cards ? `${cards.total} thẻ trong không gian` : 'Đang đếm thẻ…'}</p>
        </div>
        <Button onClick={() => goReview(folderId)} disabled={!due} className="shrink-0 rounded-full" style={due ? { background: color } : undefined}>
          <Play className="fill-current" /> Ôn ngay
        </Button>
      </div>
    </Card>
  )
}

/** Gắn một việc có sẵn (chưa xong, chưa thuộc mục tiêu khác) */
function AttachTask({ goalId, tasks }: { goalId: string; tasks: Task[] }) {
  const free = tasks.filter((t) => t.status !== 'done' && !t.repeatOf && !t.goalId).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9')).slice(0, 40)
  if (!free.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground">
          <BookOpen className="size-3" /> Gắn việc có sẵn
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
        {free.map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => setTaskGoal(t.id, goalId)}>
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
            {t.due && <span className="shrink-0 text-xs text-muted-foreground">{dayLabel(t.due)}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function LinkChip({ onClick, icon, children }: { onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button onClick={onClick} className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs shadow-card transition-colors hover:border-foreground/20 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span className="truncate">{children}</span>
    </button>
  )
}

function Card({ icon, title, count, onMore, children, className }: { icon: ReactNode; title: string; count?: number; onMore?: () => void; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border bg-card p-3 shadow-card', className)}>
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
        <h2 className="text-sm font-medium">{title}</h2>
        {!!count && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        {onMore && (
          <button onClick={onMore} className="ml-auto flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
            Mở <ArrowRight className="size-3" />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

function Missing() {
  return (
    <ScrollPage>
      <div className="grid min-h-[60vh] place-items-center p-6 text-center">
        <div>
          <p className="font-heading text-2xl font-semibold">Không tìm thấy mục tiêu này</p>
          <p className="mt-2 text-sm text-muted-foreground">Mục tiêu có thể đã bị xoá trên thiết bị khác.</p>
          <button onClick={() => goGoals()} className="mt-5 text-sm font-medium text-ink underline-offset-4 hover:underline">
            Xem mọi mục tiêu
          </button>
        </div>
      </div>
    </ScrollPage>
  )
}
