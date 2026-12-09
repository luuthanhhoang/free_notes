import { useMemo, useState } from 'react'
import { BellRing, Coffee, Flame, Pause, Play, Plus, Settings2, Sprout, Square, Timer, Trees, X } from 'lucide-react'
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
import { fmtClock, GiveUpDialog, ProgressRing } from './FocusWidget'
import {
  addMinutes,
  elapsed,
  nextFocus,
  pauseFocus,
  progress,
  remaining,
  resumeFocus,
  setPrefs,
  skipBreak,
  startFocus,
  stopStopwatch,
  useFocus,
  useNow,
  STOPWATCH_MIN,
} from './store'

const PRESETS = [15, 25, 45, 60, 90]

export default function FocusPage() {
  const { s, prefs } = useFocus()
  const active = s.phase !== 'idle'
  const now = useNow(active)
  const sessions = useItems('focus')
  const tasks = useItems('task')
  const [label, setLabel] = useState(s.label)
  const [taskId, setTaskId] = useState<string | null>(s.taskId)
  const [confirm, setConfirm] = useState(false)

  const openTasks = useMemo(() => (tasks ?? []).filter((t) => t.status !== 'done').sort((a, b) => b.priority - a.priority || a.order - b.order), [tasks])
  const task = openTasks.find((t) => t.id === taskId)

  const isBreak = s.phase === 'break'
  const stopwatch = s.mode === 'stopwatch' && !isBreak
  const p = active ? progress(s, now) : 0
  const shown = !active ? (prefs.mode === 'timer' ? prefs.minutes * 60_000 : 0) : stopwatch ? elapsed(s, now) : remaining(s, now)
  const paused = !!s.pausedAt

  const start = () =>
    startFocus({
      label: task?.title ?? label.trim(),
      taskId: task?.id ?? null,
      pageId: task?.pageId ?? null,
    })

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
        <div className="mx-auto grid max-w-6xl gap-8 px-5 pt-4 pb-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-10">
          {/* ---------- Cây và đồng hồ ---------- */}
          <section className="flex flex-col items-center rounded-3xl border bg-gradient-to-b from-emerald-50/70 to-card px-5 py-8 dark:from-emerald-950/20">
            <div className="mb-2 h-6 text-sm text-muted-foreground">
              {isBreak ? 'Nghỉ ngơi một chút ☕' : active ? (paused ? 'Đang tạm dừng' : s.label ? `Đang làm: ${s.label}` : 'Cây đang lớn…') : 'Trồng một cây, tập trung tới khi cây lớn'}
            </div>
            <ProgressRing p={p} size={260} stroke={8} tone={isBreak ? 'break' : paused ? 'paused' : 'focus'}>
              {isBreak ? (
                <Coffee className="size-24 text-amber-500" strokeWidth={1.3} />
              ) : (
                <Plant kind={active ? s.plant : prefs.plant} p={active ? p : 1} className={cn('size-[210px]', !active && 'opacity-90')} />
              )}
            </ProgressRing>
            <div className={cn('mt-5 font-mono text-6xl font-semibold tracking-tight tabular-nums sm:text-7xl', paused && 'text-muted-foreground')}>{fmtClock(shown)}</div>

            {!active ? (
              <div className="mt-6 flex w-full max-w-md flex-col items-center gap-4">
                <div className="inline-flex rounded-full bg-muted p-1 text-sm" role="tablist" aria-label="Kiểu đếm giờ">
                  {(['timer', 'stopwatch'] as const).map((m) => (
                    <button
                      key={m}
                      role="tab"
                      aria-selected={prefs.mode === m}
                      onClick={() => setPrefs({ mode: m })}
                      className={cn('rounded-full px-4 py-1.5 transition-colors', prefs.mode === m ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground hover:text-foreground')}
                    >
                      {m === 'timer' ? 'Hẹn giờ' : 'Bấm giờ'}
                    </button>
                  ))}
                </div>
                {prefs.mode === 'timer' ? (
                  <div className="w-full">
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {PRESETS.map((m) => (
                        <button
                          key={m}
                          onClick={() => setPrefs({ minutes: m })}
                          className={cn(
                            'h-8 rounded-full border px-3 text-sm tabular-nums transition-colors',
                            prefs.minutes === m ? 'border-ink bg-ink-soft font-medium text-ink' : 'hover:bg-accent',
                          )}
                        >
                          {m} phút
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={180}
                      step={5}
                      value={prefs.minutes}
                      onChange={(e) => setPrefs({ minutes: Number(e.target.value) })}
                      className="mt-3 w-full accent-[var(--ink)]"
                      aria-label="Số phút tập trung"
                    />
                  </div>
                ) : (
                  <p className="text-center text-sm text-muted-foreground">Đếm lên tới khi bạn bấm Xong. Cần ít nhất 10 phút để cây lớn.</p>
                )}

                <div className="flex w-full items-center gap-2">
                  {openTasks.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" className="max-w-[45%] shrink-0">
                          <span className="truncate">{task ? task.title : 'Chọn việc'}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="thin-scroll max-h-72 w-64 overflow-y-auto">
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
                  {!task && (
                    <input
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && start()}
                      placeholder="Bạn sẽ học gì? (không bắt buộc)"
                      className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  )}
                </div>

                <div className="flex w-full flex-wrap items-center justify-center gap-1.5" role="radiogroup" aria-label="Loại cây">
                  {PLANTS.map((pl) => (
                    <button
                      key={pl.id}
                      role="radio"
                      aria-checked={prefs.plant === pl.id}
                      onClick={() => setPrefs({ plant: pl.id })}
                      title={`${pl.name} — ${pl.hint}`}
                      className={cn(
                        'grid size-14 place-items-center rounded-2xl border transition-[transform,border-color] hover:-translate-y-0.5',
                        prefs.plant === pl.id ? 'border-ink bg-ink-soft' : 'bg-background',
                      )}
                    >
                      <Plant kind={pl.id} p={1} ground={false} tight className="size-11" />
                      <span className="sr-only">{pl.name}</span>
                    </button>
                  ))}
                </div>

                <label className="flex w-full items-center justify-between gap-3 rounded-xl border bg-background px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">Chế độ nghiêm</span>
                    <span className="block text-xs text-muted-foreground">Rời Mực quá 15 giây thì cây héo</span>
                  </span>
                  <Switch checked={prefs.strict} onCheckedChange={(v) => setPrefs({ strict: v })} />
                </label>

                <Button size="lg" className="h-12 w-full rounded-full text-base" onClick={start}>
                  <Play className="fill-current" /> Bắt đầu trồng cây
                </Button>
                {!notificationsAllowed() && (
                  <button onClick={askNotifications} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                    <BellRing className="size-3.5" /> Bật thông báo để được báo khi hết giờ dù đang ở tab khác
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {isBreak ? (
                  <>
                    <Button size="lg" className="rounded-full" onClick={nextFocus}>
                      <Play className="fill-current" /> Vào phiên mới
                    </Button>
                    <Button size="lg" variant="outline" className="rounded-full" onClick={skipBreak}>
                      Kết thúc
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="lg" className="min-w-36 rounded-full" variant={paused ? 'default' : 'outline'} onClick={paused ? resumeFocus : pauseFocus}>
                      {paused ? <Play className="fill-current" /> : <Pause className="fill-current" />} {paused ? 'Tiếp tục' : 'Tạm dừng'}
                    </Button>
                    {stopwatch ? (
                      <Button size="lg" variant="outline" className="rounded-full" onClick={stopStopwatch}>
                        <Square className="fill-current" /> Xong
                      </Button>
                    ) : (
                      <Button size="lg" variant="outline" className="rounded-full" onClick={() => addMinutes(5)}>
                        <Plus /> 5 phút
                      </Button>
                    )}
                    <Button size="lg" variant="ghost" className="rounded-full text-muted-foreground hover:text-destructive" onClick={() => setConfirm(true)}>
                      <X /> Bỏ cuộc
                    </Button>
                  </>
                )}
              </div>
            )}
            {active && stopwatch && elapsed(s, now) < STOPWATCH_MIN && <p className="mt-3 text-xs text-muted-foreground">Cần ít nhất 10 phút để cây lớn</p>}
          </section>

          {/* ---------- Thống kê ---------- */}
          <FocusStats sessions={sessions} tasks={tasks} />
        </div>
      </div>
      <GiveUpDialog open={confirm} onOpenChange={setConfirm} />
    </div>
  )
}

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
        <div className={row}>
          Nghỉ ngắn (phút) {num(prefs.breakMinutes, (n) => setPrefs({ breakMinutes: n }), 1, 30)}
        </div>
        <div className={row}>
          Nghỉ dài sau 4 phiên {num(prefs.longBreakMinutes, (n) => setPrefs({ longBreakMinutes: n }), 5, 60)}
        </div>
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

const mins = (s: FocusSession) => Math.max(0, Math.round((s.end - s.start) / 60000))

function FocusStats({ sessions, tasks }: { sessions?: FocusSession[]; tasks?: Task[] }) {
  const pages = usePages()
  const [range, setRange] = useState<'week' | 'month'>('week')
  const grown = useMemo(() => (sessions ?? []).filter((s) => s.result === 'grown'), [sessions])

  const today = startOfDay(Date.now()).getTime()
  const todayMin = grown.filter((s) => s.end >= today).reduce((n, s) => n + mins(s), 0)
  const todayTrees = grown.filter((s) => s.end >= today).length

  // Chuỗi ngày liên tiếp có ít nhất một cây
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
  const maxMin = Math.max(30, ...week.map((d) => d.min))
  const weekTotal = week.reduce((n, d) => n + d.min, 0)

  const from = range === 'week' ? startOfWeek(Date.now()).getTime() : new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
  const garden = (sessions ?? []).filter((s) => s.end >= from).sort((a, b) => a.end - b.end)

  // Thời gian theo việc / nội dung trong tuần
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

  const recent = (sessions ?? []).slice().sort((a, b) => b.end - a.end).slice(0, 6)

  return (
    <aside className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <Stat icon={<Timer className="size-4" />} value={`${todayMin}`} unit="phút" label="Hôm nay" />
        <Stat icon={<Trees className="size-4" />} value={`${todayTrees}`} unit="cây" label="Hôm nay" />
        <Stat icon={<Flame className="size-4" />} value={`${streak}`} unit="ngày" label="Liên tiếp" />
      </div>

      <div className="rounded-2xl border bg-card p-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-medium">Tuần này</h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            {Math.floor(weekTotal / 60)} giờ {weekTotal % 60} phút
          </span>
        </div>
        <div className="mt-3 flex items-end gap-2" role="img" aria-label="Số phút tập trung mỗi ngày trong tuần">
          {week.map((d) => (
            <div key={d.k} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-24 w-full items-end">
                <div
                  className={cn('w-full rounded-md transition-[height] duration-500', d.today ? 'bg-ink' : d.min ? 'bg-ink/35' : 'bg-muted')}
                  style={{ height: Math.max(d.min ? 6 : 3, (d.min / maxMin) * 96) }}
                  title={`${d.min} phút`}
                />
              </div>
              <span className={cn('text-[11px] text-muted-foreground', d.today && 'font-semibold text-foreground')}>{d.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Khu vườn</h3>
          <div className="inline-flex rounded-full bg-muted p-0.5 text-xs">
            {(['week', 'month'] as const).map((r) => (
              <button key={r} onClick={() => setRange(r)} className={cn('rounded-full px-2.5 py-0.5', range === r ? 'bg-background shadow-xs' : 'text-muted-foreground')}>
                {r === 'week' ? 'Tuần' : 'Tháng'}
              </button>
            ))}
          </div>
        </div>
        {garden.length ? (
          <div className="mt-3 grid grid-cols-6 gap-1 rounded-xl bg-gradient-to-b from-lime-100/70 to-emerald-100/60 p-2 dark:from-emerald-950/40 dark:to-emerald-900/20">
            {garden.slice(-60).map((g) => (
              <div key={g.id} title={`${new Date(g.end).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })} · ${mins(g)} phút${g.label ? ' · ' + g.label : ''}${g.result === 'withered' ? ' · bỏ dở' : ''}`}>
                <Plant kind={g.plant} p={g.result === 'grown' ? 1 : 0.5} withered={g.result === 'withered'} ground={false} tight className="aspect-square w-full" />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-xl bg-muted/50 px-3 py-6 text-center text-sm text-muted-foreground">Chưa có cây nào. Phiên tập trung đầu tiên sẽ trồng cây đầu tiên 🌱</p>
        )}
      </div>

      {byLabel.length > 0 && (
        <div className="rounded-2xl border bg-card p-4">
          <h3 className="text-sm font-medium">Tuần này bạn dành thời gian cho</h3>
          <ul className="mt-2 space-y-2">
            {byLabel.map(([k, m]) => (
              <li key={k} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{k}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{m} phút</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-muted">
                  <div className="h-full rounded-full bg-ink/70" style={{ width: `${(m / byLabel[0][1]) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {recent.length > 0 && (
        <div className="rounded-2xl border bg-card p-4">
          <h3 className="text-sm font-medium">Gần đây</h3>
          <ul className="mt-2 divide-y">
            {recent.map((r) => {
              const page = r.pageId ? pages?.find((p) => p.id === r.pageId) : null
              return (
                <li key={r.id} className="flex items-center gap-2 py-2 text-sm">
                  <Plant kind={r.plant} p={r.result === 'grown' ? 1 : 0.5} withered={r.result === 'withered'} ground={false} tight className="size-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{r.label || (r.result === 'grown' ? 'Phiên tập trung' : 'Bỏ dở')}</div>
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
          </ul>
        </div>
      )}
    </aside>
  )
}

function Stat({ icon, value, unit, label }: { icon: React.ReactNode; value: string; unit: string; label: string }) {
  return (
    <div className="rounded-2xl border bg-card px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-xl font-semibold tabular-nums">
        {value} <span className="text-xs font-normal text-muted-foreground">{unit}</span>
      </div>
    </div>
  )
}
