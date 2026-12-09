import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BellRing, Coffee, Flame, ListTodo, Maximize2, Minimize2, Minus, Pause, Play, Plus, Settings2, Sprout, Square, Target, Trees, X } from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { addDays, dayKey, startOfDay, startOfWeek, useItems, WEEKDAYS, type FocusSession, type Task } from '@/lib/planner'
import { openPage, usePages, pageTitle } from '@/lib/app'
import { Plant, PLANTS } from './Plant'
import { askNotifications, notificationsAllowed } from './alerts'
import { GiveUpDialog } from './FocusWidget'
import { ClockEdit } from './ClockEdit'
import { FocusScene, lookOf, toneNow, type Tone } from './FocusScene'
import { Garden } from './Garden'
import {
  addMinutes,
  elapsed,
  nextFocus,
  pauseFocus,
  progress,
  remaining,
  resumeFocus,
  setPrefs,
  setRemainingMinutes,
  skipBreak,
  startFocus,
  stopStopwatch,
  useFocus,
  useNow,
  STOPWATCH_MIN,
  type FocusState,
} from './store'

const PRESETS = [15, 25, 45, 60, 90]

export default function FocusPage() {
  const { s, prefs } = useFocus()
  const active = s.phase !== 'idle'
  const now = useNow(true, active ? 1000 : 60_000)
  const sessions = useItems('focus')
  const tasks = useItems('task')
  const [label, setLabel] = useState(s.label)
  const [taskId, setTaskId] = useState<string | null>(s.taskId)
  const [confirm, setConfirm] = useState(false)
  const [zen, setZen] = useState(false)

  const openTasks = useMemo(() => (tasks ?? []).filter((t) => t.status !== 'done').sort((a, b) => b.priority - a.priority || a.order - b.order), [tasks])
  const task = openTasks.find((t) => t.id === taskId)

  const isBreak = s.phase === 'break'
  const stopwatch = active ? s.mode === 'stopwatch' && !isBreak : prefs.mode === 'stopwatch'
  const p = active ? progress(s, now) : 0
  const shown = !active ? (prefs.mode === 'timer' ? prefs.minutes * 60_000 : 0) : stopwatch ? elapsed(s, now) : remaining(s, now)
  const paused = !!s.pausedAt
  const tone: Tone = isBreak ? 'rest' : toneNow(new Date(now).getHours())

  const start = () =>
    startFocus({
      label: task?.title ?? label.trim(),
      taskId: task?.id ?? null,
      pageId: task?.pageId ?? null,
    })
  const bump = (n: number) => (active ? addMinutes(n) : setPrefs({ minutes: Math.min(600, Math.max(5, Math.round((prefs.minutes + n) / 5) * 5)) }))
  const commit = (n: number) => (active ? setRemainingMinutes(n) : setPrefs({ minutes: Math.max(1, Math.round(n)) }))

  // Xong phiên → thoát chế độ toàn màn hình
  useEffect(() => {
    if (!active && zen) setZen(false)
  }, [active, zen])

  const status = isBreak ? 'Giờ nghỉ' : !active ? 'Sẵn sàng gieo hạt' : paused ? 'Tạm dừng' : stopwatch ? 'Đang bấm giờ' : 'Đang tập trung'
  const scene = (
    <FocusScene
      tone={tone}
      p={active ? p : 0}
      plant={active ? s.plant : prefs.plant}
      plantP={active ? (isBreak ? 1 : p) : 0.14}
      running={active && !paused}
      dim={paused}
      className={zen ? 'size-full' : 'h-[clamp(280px,46vh,420px)]'}
    >
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4" style={{ color: 'var(--scene-fg)' }}>
        <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/25 py-1 pr-3 pl-1.5 text-[12.5px] font-medium shadow-[inset_0_0_0_1px_rgba(255,255,255,.35)] backdrop-blur-md dark:bg-black/10">
          <span className="relative grid size-5 place-items-center">
            {active && !paused && <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-25" />}
            {isBreak ? <Coffee className="size-3.5" /> : <span className={cn('size-2 rounded-full bg-current', !active || paused ? 'opacity-50' : '')} />}
          </span>
          <span className="truncate">
            {status}
            {active && s.label && <span className="font-normal opacity-75"> · {s.label}</span>}
          </span>
        </div>
        {active && (
          <button
            onClick={() => setZen((z) => !z)}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-white/25 shadow-[inset_0_0_0_1px_rgba(255,255,255,.35)] backdrop-blur-md transition hover:bg-white/40"
            aria-label={zen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            title={zen ? 'Thoát (Esc)' : 'Toàn màn hình — chỉ còn bạn và khu vườn'}
          >
            {zen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        )}
      </div>
    </FocusScene>
  )

  const clock = (big?: boolean) => (
    <div className="flex items-center gap-2">
      {!stopwatch && (
        <RoundBtn onClick={() => bump(-5)} label="Bớt 5 phút">
          <Minus />
        </RoundBtn>
      )}
      <ClockEdit
        ms={shown}
        editable={!stopwatch}
        onCommit={commit}
        className={cn(
          'font-sans font-extralight tracking-[-0.045em] tabular-nums transition-opacity',
          big ? 'text-[clamp(4.5rem,13vw,10rem)] leading-none' : 'text-[clamp(3.75rem,9vw,6rem)] leading-none',
          paused && 'opacity-45',
        )}
      />
      {!stopwatch && (
        <RoundBtn onClick={() => bump(5)} label="Thêm 5 phút">
          <Plus />
        </RoundBtn>
      )}
    </div>
  )

  const runControls = isBreak ? (
    <>
      <Button size="lg" className="h-12 rounded-full px-6" onClick={nextFocus}>
        <Play className="fill-current" /> Vào phiên mới
      </Button>
      <Button size="lg" variant="outline" className="h-12 rounded-full px-5" onClick={skipBreak}>
        Kết thúc nghỉ
      </Button>
    </>
  ) : (
    <>
      <Button size="lg" className="h-12 min-w-40 rounded-full px-6 text-[15px] shadow-[0_8px_24px_-8px_var(--ink)]" onClick={paused ? resumeFocus : pauseFocus}>
        {paused ? <Play className="fill-current" /> : <Pause className="fill-current" />} {paused ? 'Tiếp tục' : 'Tạm dừng'}
      </Button>
      {stopwatch && (
        <Button size="lg" variant="outline" className="h-12 rounded-full px-5" onClick={stopStopwatch}>
          <Square className="fill-current" /> Xong
        </Button>
      )}
      <Button size="lg" variant="ghost" className="h-12 rounded-full text-muted-foreground hover:text-destructive" onClick={() => setConfirm(true)}>
        <X /> Bỏ cuộc
      </Button>
    </>
  )

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex items-center gap-2 text-sm font-medium">
          <Sprout className="size-4 text-ink" /> Tập trung
        </h1>
        <div className="ml-auto">
          <FocusSettings />
        </div>
      </header>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 pt-3 pb-16 sm:px-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:px-10">
          {/* ---------- Khu vườn + đồng hồ ---------- */}
          <section className="focus-rise self-start overflow-hidden rounded-[28px] border bg-card shadow-[0_1px_0_rgba(255,255,255,.6)_inset,0_24px_60px_-32px_rgba(30,20,80,.35)]">
            {!zen && scene}
            <div className="flex flex-col items-center px-5 pt-6 pb-8 sm:px-8">
              <div className="text-[11px] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
                {isBreak ? 'Nghỉ ngơi' : stopwatch ? 'Bấm giờ' : active ? 'Còn lại' : 'Thời lượng'}
              </div>
              <div className="mt-1">{clock()}</div>
              {!stopwatch && <p className="mt-2 text-xs text-muted-foreground/80">Bấm vào số để gõ thời gian bất kỳ — vd. 40, 1h30, 90:00</p>}
              {active && stopwatch && elapsed(s, now) < STOPWATCH_MIN && <p className="mt-2 text-xs text-muted-foreground">Cần ít nhất 10 phút để cây lớn</p>}

              {active ? (
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{runControls}</div>
              ) : (
                <Setup
                  task={task}
                  openTasks={openTasks}
                  taskId={taskId}
                  setTaskId={setTaskId}
                  label={label}
                  setLabel={setLabel}
                  onStart={start}
                />
              )}
            </div>
          </section>

          {/* ---------- Thống kê ---------- */}
          <FocusStats sessions={sessions} tasks={tasks} goal={prefs.goal} live={active && !isBreak ? s : null} now={now} />
        </div>
      </div>

      {zen && <Zen scene={scene} clock={clock(true)} controls={runControls} onExit={() => setZen(false)} fg={lookOf(tone).fg} />}
      <GiveUpDialog open={confirm} onOpenChange={setConfirm} />
    </div>
  )
}

function RoundBtn({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-9 shrink-0 place-items-center rounded-full border border-current/10 text-current/60 transition hover:bg-current/5 hover:text-current active:scale-95 [&_svg]:size-4"
    >
      {children}
    </button>
  )
}

/* ---------- Chuẩn bị phiên ---------- */

function Setup({
  task,
  openTasks,
  taskId,
  setTaskId,
  label,
  setLabel,
  onStart,
}: {
  task?: Task
  openTasks: Task[]
  taskId: string | null
  setTaskId: (id: string | null) => void
  label: string
  setLabel: (v: string) => void
  onStart: () => void
}) {
  const { prefs } = useFocus()
  const plantName = PLANTS.find((p) => p.id === prefs.plant)?.name ?? ''
  return (
    <div className="mt-6 flex w-full max-w-lg flex-col items-center gap-5">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="inline-flex rounded-full bg-muted p-1 text-sm" role="tablist" aria-label="Kiểu đếm giờ">
          {(['timer', 'stopwatch'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={prefs.mode === m}
              onClick={() => setPrefs({ mode: m })}
              className={cn('rounded-full px-4 py-1.5 transition-all', prefs.mode === m ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              {m === 'timer' ? 'Hẹn giờ' : 'Bấm giờ'}
            </button>
          ))}
        </div>
        {prefs.mode === 'timer' && (
          <div className="flex gap-1">
            {PRESETS.map((m) => (
              <button
                key={m}
                onClick={() => setPrefs({ minutes: m })}
                className={cn(
                  'h-9 min-w-10 rounded-full px-2.5 text-sm tabular-nums transition-all',
                  prefs.minutes === m ? 'bg-ink text-white shadow-[0_6px_16px_-6px_var(--ink)] dark:text-background' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {m}′
              </button>
            ))}
          </div>
        )}
      </div>
      {prefs.mode === 'stopwatch' && <p className="-mt-2 text-center text-sm text-muted-foreground">Đếm lên tới khi bạn bấm Xong. Cần ít nhất 10 phút để cây lớn.</p>}

      {/* Ý định của phiên */}
      <div className="flex h-12 w-full items-center gap-2 rounded-2xl border bg-background pr-1.5 pl-3.5 shadow-xs transition focus-within:border-ink/40 focus-within:ring-4 focus-within:ring-ink-soft">
        <Target className="size-4 shrink-0 text-ink" />
        {task ? (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
            <span className="truncate font-medium">{task.title}</span>
            <button onClick={() => setTaskId(null)} className="rounded-full p-0.5 text-muted-foreground hover:bg-accent" aria-label="Bỏ gắn việc">
              <X className="size-3.5" />
            </button>
          </span>
        ) : (
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onStart()}
            placeholder="Phiên này bạn sẽ tập trung vào…"
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
          />
        )}
        {openTasks.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="shrink-0 rounded-xl text-muted-foreground">
                <ListTodo /> Chọn việc
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="thin-scroll max-h-72 w-64 overflow-y-auto">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Gắn phiên với một việc</DropdownMenuLabel>
              {taskId && (
                <>
                  <DropdownMenuItem onSelect={() => setTaskId(null)}>Không gắn việc</DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {openTasks.slice(0, 40).map((t) => (
                <DropdownMenuItem key={t.id} onSelect={() => setTaskId(t.id)}>
                  <span className="truncate">{t.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Hạt giống */}
      <div className="w-full">
        <div className="mb-2 flex items-baseline justify-between px-1">
          <span className="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">Hạt giống</span>
          <span className="text-xs text-muted-foreground">{PLANTS.find((p) => p.id === prefs.plant)?.hint}</span>
        </div>
        <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Loại cây">
          {PLANTS.map((pl) => {
            const on = prefs.plant === pl.id
            return (
              <button
                key={pl.id}
                role="radio"
                aria-checked={on}
                onClick={() => setPrefs({ plant: pl.id })}
                title={`${pl.name} — ${pl.hint}`}
                className={cn(
                  'group flex flex-col items-center gap-1 rounded-2xl border px-1 pt-2 pb-1.5 transition-all',
                  on ? 'border-ink/50 bg-ink-soft shadow-[0_8px_20px_-12px_var(--ink)]' : 'border-transparent bg-muted/50 hover:-translate-y-0.5 hover:bg-muted',
                )}
              >
                <Plant kind={pl.id} p={1} ground={false} tight className={cn('h-11 w-auto transition-transform group-hover:scale-105', on && 'scale-110')} />
                <span className={cn('max-w-full truncate text-[10.5px]', on ? 'font-medium text-ink' : 'text-muted-foreground')}>{pl.name}</span>
              </button>
            )
          })}
        </div>
      </div>

      <label className="flex w-full cursor-pointer items-center justify-between gap-3 px-1 text-sm">
        <span>
          <span className="font-medium">Chế độ nghiêm</span>
          <span className="block text-xs text-muted-foreground">Rời Mực quá 15 giây thì cây héo</span>
        </span>
        <Switch checked={prefs.strict} onCheckedChange={(v) => setPrefs({ strict: v })} />
      </label>

      <button
        onClick={onStart}
        className="group relative h-14 w-full overflow-hidden rounded-full bg-ink text-[15px] font-medium text-white shadow-[0_14px_34px_-14px_var(--ink)] transition active:scale-[.99] dark:text-background"
      >
        <span className="absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgba(255,255,255,.28)_50%,transparent_70%)] bg-[length:250%_100%] bg-[position:120%_0] transition-[background-position] duration-700 group-hover:bg-[position:-20%_0]" />
        <span className="relative flex items-center justify-center gap-2">
          <Sprout className="size-5" /> Gieo hạt {plantName.toLowerCase()}
          <span className="opacity-70">· {prefs.mode === 'timer' ? `${prefs.minutes} phút` : 'bấm giờ'}</span>
        </span>
      </button>
      {!notificationsAllowed() && (
        <button onClick={askNotifications} className="-mt-2 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <BellRing className="size-3.5" /> Bật thông báo để được báo khi hết giờ dù đang ở tab khác
        </button>
      )}
    </div>
  )
}

/* ---------- Toàn màn hình: chỉ còn khu vườn và đồng hồ ---------- */

function Zen({ scene, clock, controls, onExit, fg }: { scene: React.ReactNode; clock: React.ReactNode; controls: React.ReactNode; onExit: () => void; fg: string }) {
  const exitRef = useRef(onExit)
  exitRef.current = onExit
  useEffect(() => {
    const onExit = () => exitRef.current()
    const el = document.documentElement
    el.requestFullscreen?.().catch(() => {})
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onExit()
    const onFs = () => !document.fullscreenElement && onExit()
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFs)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-[80] animate-in duration-500 fade-in-0">
      {scene}
      <div className="pointer-events-none absolute inset-x-0 top-[16%] flex flex-col items-center" style={{ color: fg }}>
        <div className="pointer-events-auto [text-shadow:0_2px_30px_rgba(0,0,0,.12)]">{clock}</div>
      </div>
      <div className="absolute inset-x-0 bottom-6 flex flex-wrap items-center justify-center gap-2 [&_button]:backdrop-blur-md">{controls}</div>
    </div>,
    document.body,
  )
}

/* ---------- Cài đặt ---------- */

function FocusSettings() {
  const { prefs } = useFocus()
  const row = 'flex items-center justify-between gap-3 text-sm'
  const num = (v: number, on: (n: number) => void, min: number, max: number) => (
    <input
      type="number"
      min={min}
      max={max}
      value={v}
      onChange={(e) => on(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
      className="h-8 w-16 rounded-md border bg-background px-2 text-right text-sm tabular-nums"
    />
  )
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm">
          <Settings2 /> Tuỳ chỉnh
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <div className={row}>Mục tiêu mỗi ngày (phút) {num(prefs.goal, (n) => setPrefs({ goal: n }), 10, 720)}</div>
        <div className={row}>Nghỉ ngắn (phút) {num(prefs.breakMinutes, (n) => setPrefs({ breakMinutes: n }), 1, 30)}</div>
        <div className={row}>Nghỉ dài sau 4 phiên {num(prefs.longBreakMinutes, (n) => setPrefs({ longBreakMinutes: n }), 5, 60)}</div>
        <label className={row}>
          Tự chuyển sang giờ nghỉ
          <Switch checked={prefs.autoBreak} onCheckedChange={(v) => setPrefs({ autoBreak: v })} />
        </label>
        <label className={row}>
          Chuông khi hết giờ
          <Switch checked={prefs.sound} onCheckedChange={(v) => setPrefs({ sound: v })} />
        </label>
      </PopoverContent>
    </Popover>
  )
}

/* ---------- Thống kê ---------- */

const mins = (s: FocusSession) => Math.max(0, Math.round((s.end - s.start) / 60000))
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`)

function FocusStats({ sessions, tasks, goal, live, now }: { sessions?: FocusSession[]; tasks?: Task[]; goal: number; live: FocusState | null; now: number }) {
  const pages = usePages()
  const [range, setRange] = useState<'week' | 'month'>('week')
  const grown = useMemo(() => (sessions ?? []).filter((s) => s.result === 'grown'), [sessions])

  const today = startOfDay(Date.now()).getTime()
  const liveMin = live ? Math.floor(elapsed(live, now) / 60000) : 0
  const doneMin = grown.filter((s) => s.end >= today).reduce((n, s) => n + mins(s), 0)
  const todayMin = doneMin + liveMin
  const todayTrees = grown.filter((s) => s.end >= today).length
  const goalP = Math.min(1, todayMin / Math.max(1, goal))

  const streak = useMemo(() => {
    const days = new Set(grown.map((s) => dayKey(s.end)))
    let n = 0
    let d = new Date()
    if (!days.has(dayKey(d))) d = addDays(d, -1)
    while (days.has(dayKey(d))) {
      n++
      d = addDays(d, -1)
    }
    return n
  }, [grown])

  const week = useMemo(() => {
    const ws = startOfWeek(Date.now())
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(ws, i)
      const k = dayKey(d)
      return { label: WEEKDAYS[d.getDay()], k, min: grown.filter((s) => dayKey(s.end) === k).reduce((n, s) => n + mins(s), 0), today: k === dayKey(Date.now()) }
    })
  }, [grown])
  const maxMin = Math.max(goal, ...week.map((d) => d.min)) * 1.08
  const weekTotal = week.reduce((n, d) => n + d.min, 0)

  const from = range === 'week' ? startOfWeek(Date.now()).getTime() : new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
  const garden = useMemo(() => (sessions ?? []).filter((s) => s.end >= from).sort((a, b) => a.end - b.end), [sessions, from])
  const gardenGrown = garden.filter((g) => g.result === 'grown').length

  const byLabel = useMemo(() => {
    const m = new Map<string, number>()
    const ws = startOfWeek(Date.now()).getTime()
    for (const s of grown) {
      if (s.end < ws) continue
      const t = s.taskId ? tasks?.find((x) => x.id === s.taskId)?.title : null
      const k = t ?? s.label ?? 'Không ghi nội dung'
      m.set(k, (m.get(k) ?? 0) + mins(s))
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  }, [grown, tasks])

  const recent = (sessions ?? []).slice().sort((a, b) => b.end - a.end).slice(0, 5)
  const card = 'focus-rise rounded-3xl border bg-card p-5'

  return (
    <aside className="space-y-4">
      {/* Hôm nay: vòng mục tiêu */}
      <div className={cn(card, 'relative overflow-hidden bg-[radial-gradient(120%_80%_at_100%_0%,var(--ink-soft),transparent_60%)]')}>
        <div className="flex items-center gap-4">
          <GoalRing p={goalP}>
            <div className="text-center leading-none">
              <div className="text-2xl font-semibold tabular-nums">{todayMin}</div>
              <div className="mt-1 text-[10px] text-muted-foreground">/ {goal} phút</div>
            </div>
          </GoalRing>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">Hôm nay</div>
            <div className="mt-1 font-heading text-lg leading-snug">
              {goalP >= 1 ? 'Đạt mục tiêu rồi! 🎉' : todayMin === 0 ? 'Gieo hạt đầu tiên nào' : `Còn ${hm(goal - todayMin)} nữa`}
            </div>
            <div className="mt-2.5 flex gap-1.5 text-xs">
              <Pill icon={<Trees className="size-3.5 text-emerald-600" />}>{todayTrees} cây</Pill>
              <Pill icon={<Flame className={cn('size-3.5', streak ? 'text-orange-500' : 'text-muted-foreground')} />}>{streak} ngày liền</Pill>
            </div>
          </div>
        </div>
      </div>

      {/* Tuần này */}
      <div className={card} style={{ animationDelay: '60ms' }}>
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-medium">Tuần này</h3>
          <span className="text-xs text-muted-foreground tabular-nums">{hm(weekTotal)}</span>
        </div>
        <div className="relative mt-4" role="img" aria-label="Số phút tập trung mỗi ngày trong tuần">
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/30" style={{ bottom: `calc(${(goal / maxMin) * 112}px + 20px)` }}>
            <span className="absolute -top-2 right-0 bg-card pl-1 text-[10px] text-ink/70">mục tiêu</span>
          </div>
          <div className="flex items-end gap-2">
            {week.map((d) => (
              <div key={d.k} className="group flex flex-1 flex-col items-center gap-1.5">
                <div className="relative flex h-28 w-full items-end justify-center">
                  {d.min > 0 && (
                    <span className={cn('absolute text-[10px] tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100', d.today && 'opacity-100 font-medium text-ink')} style={{ bottom: Math.max(6, (d.min / maxMin) * 112) + 4 }}>
                      {d.min}
                    </span>
                  )}
                  <div
                    className={cn(
                      'w-full max-w-7 rounded-full transition-[height] duration-700',
                      d.min >= goal ? 'bg-gradient-to-t from-emerald-500 to-emerald-300' : d.today ? 'bg-gradient-to-t from-ink to-ink/60' : d.min ? 'bg-ink/25' : 'bg-muted',
                    )}
                    style={{ height: Math.max(6, (d.min / maxMin) * 112) }}
                    title={`${d.min} phút`}
                  />
                </div>
                <span className={cn('text-[11px] text-muted-foreground', d.today && 'font-semibold text-foreground')}>{d.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Khu vườn */}
      <div className={card} style={{ animationDelay: '120ms' }}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium">Khu vườn</h3>
            <p className="text-xs text-muted-foreground">{gardenGrown ? `${gardenGrown} cây đã lớn${garden.length > gardenGrown ? ` · ${garden.length - gardenGrown} héo` : ''}` : 'Chưa có cây nào'}</p>
          </div>
          <div className="inline-flex rounded-full bg-muted p-0.5 text-xs">
            {(['week', 'month'] as const).map((r) => (
              <button key={r} onClick={() => setRange(r)} className={cn('rounded-full px-2.5 py-1 transition-all', range === r ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground')}>
                {r === 'week' ? 'Tuần' : 'Tháng'}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <Garden
            sessions={garden}
            empty={<span className="rounded-full bg-background/85 px-3 py-1.5 text-center text-xs text-muted-foreground shadow-sm backdrop-blur">Mảnh đất còn trống — phiên đầu tiên sẽ gieo cây đầu tiên 🌱</span>}
          />
        </div>
      </div>

      {byLabel.length > 0 && (
        <div className={card} style={{ animationDelay: '180ms' }}>
          <h3 className="text-sm font-medium">Tuần này bạn dành thời gian cho</h3>
          <ul className="mt-3 space-y-2.5">
            {byLabel.map(([k, m], i) => (
              <li key={k} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{k}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{hm(m)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-muted">
                  <div className="h-full rounded-full bg-ink transition-[width] duration-700" style={{ width: `${(m / byLabel[0][1]) * 100}%`, opacity: 1 - i * 0.15 }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {recent.length > 0 && (
        <div className={card} style={{ animationDelay: '240ms' }}>
          <h3 className="text-sm font-medium">Gần đây</h3>
          <ol className="relative mt-3 space-y-3 before:absolute before:top-3 before:bottom-3 before:left-4 before:w-px before:bg-border">
            {recent.map((r) => {
              const page = r.pageId ? pages?.find((p) => p.id === r.pageId) : null
              return (
                <li key={r.id} className="relative flex items-center gap-3 text-sm">
                  <span className="relative grid size-8 shrink-0 place-items-center rounded-full border bg-card">
                    <Plant kind={r.plant} p={r.result === 'grown' ? 1 : 0.5} withered={r.result === 'withered'} ground={false} tight className="h-6 w-auto" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={cn('truncate', r.result === 'withered' && 'text-muted-foreground line-through decoration-muted-foreground/40')}>{r.label || (r.result === 'grown' ? 'Phiên tập trung' : 'Bỏ dở')}</div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(r.start).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })} · {mins(r)} phút
                    </div>
                  </div>
                  {page && (
                    <button onClick={() => openPage(page.id)} className="max-w-24 truncate text-xs text-ink hover:underline">
                      {pageTitle(page)}
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </aside>
  )
}

function Pill({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border bg-background/70 px-2 py-0.5 tabular-nums">
      {icon}
      {children}
    </span>
  )
}

function GoalRing({ p, children }: { p: number; children: React.ReactNode }) {
  const size = 92
  const st = 8
  const r = (size - st) / 2
  const len = 2 * Math.PI * r
  const done = p >= 1
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <defs>
          <linearGradient id="goal-g" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor={done ? '#34d399' : 'var(--ink)'} stopOpacity={done ? 1 : 0.55} />
            <stop offset="1" stopColor={done ? '#059669' : 'var(--ink)'} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={st} className="stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#goal-g)"
          strokeWidth={st}
          strokeLinecap="round"
          strokeDasharray={len}
          strokeDashoffset={len * (1 - Math.max(p, 0.001))}
          style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      {children}
    </div>
  )
}
