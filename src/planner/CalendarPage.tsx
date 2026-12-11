import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, GraduationCap, Hourglass, MoreHorizontal, Plus, Target, Upload, X } from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { goGoals, navigate, openPage, pageTitle, pickFile, toast, usePages, useRoute } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSubjectResolver, useSubjects } from '@/subjects/store'
import { startFocus, useNow } from '@/focus/store'
import {
  addDays,
  dayKey,
  dayLabel,
  dayPhrase,
  getItems,
  hhmm,
  LIST_COLORS,
  occurrences,
  parseDay,
  patchItem,
  putItem,
  removeItem,
  restoreItem,
  startOfDay,
  startOfWeek,
  todayKey,
  useItems,
  WEEKDAYS,
  type StudyEvent,
  type Task,
} from '@/lib/planner'
import { calendarIcs, daysUntil, detachOccurrence, idFromUid, parseIcs, shiftSeries, taskMinutes } from '@/lib/schedule'
import { EventDialog, type EventDraft } from './EventDialog'
import { CheckCircle, fmtMinutes, TaskDialog, toggleTask } from './shared'
import { HOUR, TimeGrid, type DragCommit, type DragInit, type Occ } from './TimeGrid'
import { AgendaView, GoalMarkButton, MiniMonth, MonthView, WeekStrip, type GoalMark } from './CalendarViews'
import { useActiveGoals } from '@/goals/store'
import { ProgressRing } from '@/goals/ui'
import { countdownLabel } from '@/goals/model'

export type { Occ } from './TimeGrid'

type CalView = 'day' | 'week' | 'month' | 'agenda'
const VIEWS: { id: CalView; label: string; short: string }[] = [
  { id: 'day', label: 'Ngày', short: 'Ngày' },
  { id: 'week', label: 'Tuần', short: '3 ngày' },
  { id: 'month', label: 'Tháng', short: 'Tháng' },
  { id: 'agenda', label: 'Lịch trình', short: 'Lịch trình' },
]
const VIEW_KEY = 'fn:cal-view'

export default function CalendarPage() {
  const rawEvents = useItems('event')
  // Màu theo môn; lọc chỉ một môn
  const sr = useSubjectResolver()
  const subjects = useSubjects()
  const [onlySubject, setOnlySubject] = useState<string | null>(null)
  const events = useMemo(() => {
    if (!rawEvents || !sr) return rawEvents
    const out: StudyEvent[] = []
    for (const e of rawEvents) {
      const s = sr.ofEvent(e)
      if (onlySubject && s?.folderId !== onlySubject) continue
      out.push(s && s.color !== e.color ? { ...e, color: s.color } : e)
    }
    return out
  }, [rawEvents, sr, onlySubject])
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const pages = usePages()
  const now = useNow(true, 30_000)
  const [narrow, setNarrow] = useState(() => window.innerWidth < 768)
  const [wide, setWide] = useState(() => window.innerWidth >= 1280)
  const [view, setViewState] = useState<CalView>(() => {
    const v = localStorage.getItem(VIEW_KEY) as CalView | null
    return v && VIEWS.some((x) => x.id === v) ? v : window.innerWidth < 768 ? 'day' : 'week'
  })
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()))
  const [draft, setDraft] = useState<EventDraft | null>(null)
  const [taskOpen, setTaskOpen] = useState<string | null>(null)
  const [pending, setPending] = useState<{ c: DragCommit; occ: Occ } | null>(null)
  const [agendaDays, setAgendaDays] = useState(30)
  const scroller = useRef<HTMLDivElement>(null)
  const external = useRef<((e: React.PointerEvent, init: DragInit) => void) | null>(null)

  const setView = (v: CalView) => {
    setViewState(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  // Mở từ một việc: /calendar?d=YYYY-MM-DD&t=<id> → nhảy tới ngày đó, làm nổi khối của việc
  const route = useRoute()
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const d = q.get('d')
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return
    setAnchor(startOfDay(parseDay(d).getTime()))
    setViewState((v) => (v === 'month' || v === 'agenda' ? (window.innerWidth < 768 ? 'day' : 'week') : v))
    setFlash(q.get('t'))
    navigate('/calendar', { replace: true })
  }, [route])

  useEffect(() => {
    const on = () => {
      setNarrow(window.innerWidth < 768)
      setWide(window.innerWidth >= 1280)
    }
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  const timeView = view === 'day' || view === 'week'
  const days = useMemo(() => {
    const n = view === 'day' ? 1 : narrow ? 3 : 7
    const first = view === 'week' && !narrow ? startOfWeek(anchor) : anchor
    return Array.from({ length: n }, (_, i) => addDays(first, i))
  }, [anchor, narrow, view])

  // Khoảng thời gian cần tính buổi học: theo khung đang xem (+ 60 ngày cho khung bên “Sắp thi”)
  const range = useMemo(() => {
    if (view === 'month') {
      const first = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1))
      return { from: first.getTime(), to: addDays(first, 42).getTime() }
    }
    if (view === 'agenda') return { from: anchor.getTime(), to: addDays(anchor, agendaDays).getTime() }
    return { from: days[0].getTime(), to: addDays(days[days.length - 1], 1).getTime() }
  }, [view, anchor, days, agendaDays])

  const occ = useMemo(() => {
    const out: Occ[] = []
    for (const e of events ?? []) for (const at of occurrences(e, range.from, range.to)) out.push({ e, at })
    return out.sort((a, b) => a.at - b.at)
  }, [events, range])
  const occByDay = useMemo(() => {
    const m = new Map<string, Occ[]>()
    for (const o of occ) {
      const k = dayKey(o.at)
      m.set(k, [...(m.get(k) ?? []), o])
    }
    return m
  }, [occ])
  const tasksByDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of tasks ?? []) if (t.due && !t.repeatOf) m.set(t.due, [...(m.get(t.due) ?? []), t])
    for (const [, v] of m) v.sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'))
    return m
  }, [tasks])
  const studied = useMemo(() => (sessions ?? []).filter((s) => s.result === 'grown' && s.end > range.from && s.start < range.to), [sessions, range])
  const pageById = useMemo(() => new Map((pages ?? []).filter((p) => !p.trashed).map((p) => [p.id, p])), [pages])
  const timedTasks = useMemo(() => (tasks ?? []).filter((t) => t.due && t.dueTime && !t.repeatOf), [tasks])

  // Bắt đầu lưới sớm hơn 6h nếu có buổi sớm
  const h0 = useMemo(() => {
    let h = 6
    for (const o of occ) if (o.at >= range.from && o.at < range.to) h = Math.min(h, new Date(o.at).getHours())
    for (const t of timedTasks) if (t.due! >= dayKey(range.from) && t.due! < dayKey(range.to)) h = Math.min(h, Number(t.dueTime!.slice(0, 2)))
    return h
  }, [occ, timedTasks, range])

  // Cuộn tới khoảng giờ hiện tại khi mở khung giờ
  useEffect(() => {
    if (!timeView) return
    const h = new Date().getHours()
    scroller.current?.scrollTo({ top: Math.max(0, (h - h0 - 1.5) * HOUR) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeView])

  // Việc vừa mở từ trang Việc cần làm: cuộn tới khối của nó rồi tắt nổi bật
  useEffect(() => {
    if (!flash) return
    const t = timedTasks.find((x) => x.id === flash)
    if (t) scroller.current?.scrollTo({ top: Math.max(0, (Number(t.dueTime!.slice(0, 2)) - h0 - 1) * HOUR), behavior: 'smooth' })
    const id = setTimeout(() => setFlash(null), 2600)
    return () => clearTimeout(id)
  }, [flash, timedTasks, h0])

  // Khung bên: lịch thi sắp tới & việc chưa xếp giờ
  // Mục tiêu: hạn hiện trên ô ngày (mục tiêu gắn kỳ thi thì kỳ thi đã có mặt), danh sách ở khung bên
  const goals = useActiveGoals()
  const goalsByDay = useMemo(() => {
    const m = new Map<string, GoalMark[]>()
    for (const v of goals ?? []) {
      if (!v.target || v.target.event) continue
      const k = dayKey(v.target.at)
      m.set(k, [...(m.get(k) ?? []), { id: v.g.id, title: v.g.title, color: v.g.color, progress: v.progress.value !== null ? v.progress.label : undefined }])
    }
    return m
  }, [goals])
  /** kỳ thi → mục tiêu gắn với nó */
  const goalOfEvent = useMemo(() => new Map((goals ?? []).filter((v) => v.g.eventId).map((v) => [v.g.eventId!, v])), [goals])
  const exams = useMemo(() => {
    const from = startOfDay(now).getTime()
    const out: Occ[] = []
    for (const e of events ?? []) if (e.type === 'exam') for (const at of occurrences(e, from, addDays(from, 90).getTime())) out.push({ e, at })
    return out.sort((a, b) => a.at - b.at).slice(0, 6)
  }, [events, now])
  const unscheduled = useMemo(() => {
    const end = dayKey(range.to)
    return (tasks ?? [])
      .filter((t) => t.status !== 'done' && !t.dueTime && (!t.due || t.due < end))
      .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || b.priority - a.priority)
      .slice(0, 30)
  }, [tasks, range])
  const marks = useMemo(() => {
    const s = new Set<string>()
    const from = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1)).getTime()
    for (const e of events ?? []) for (const at of occurrences(e, from, addDays(from, 42).getTime())) s.add(dayKey(at))
    for (const t of tasks ?? []) if (t.due && t.status !== 'done') s.add(t.due)
    return s
  }, [events, tasks, anchor])

  const step = (n: number) => {
    if (view === 'month') setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, Math.min(anchor.getDate(), 28)))
    else if (view === 'agenda') setAnchor(addDays(anchor, 7 * n))
    else setAnchor(addDays(anchor, n * days.length))
  }
  const title =
    view === 'month'
      ? anchor.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' })
      : days.length === 1 && view === 'day'
        ? days[0].toLocaleDateString('vi-VN', { weekday: narrow ? 'short' : 'long', day: 'numeric', month: 'long' })
        : view === 'agenda'
          ? `Từ ${dayPhrase(dayKey(anchor))}`
          : `${days[0].getDate()}/${days[0].getMonth() + 1} – ${days[days.length - 1].getDate()}/${days[days.length - 1].getMonth() + 1}`

  /* ---------- Kéo thả trên lưới ---------- */
  const commit = useCallback(async (c: DragCommit) => {
    const { init } = c
    if (init.kind === 'create') {
      setDraft({ start: c.start, minutes: c.minutes })
      return
    }
    if (init.task) {
      const t = init.task
      const prev = { due: t.due ?? null, dueTime: t.dueTime ?? null, minutes: t.minutes ?? null }
      await patchItem('task', t.id, { due: dayKey(c.start), dueTime: hhmm(c.start), minutes: c.minutes })
      toast(`“${t.title}” · ${dayPhrase(dayKey(c.start))} ${hhmm(c.start)} (${fmtMinutes(c.minutes)})`, { label: 'Hoàn tác', run: () => patchItem('task', t.id, prev) })
      return
    }
    const o = init.occ!
    if (c.start === o.at && c.minutes === o.e.minutes) return
    if (o.e.repeat !== 'none') {
      setPending({ c, occ: o })
      return
    }
    await patchItem('event', o.e.id, { start: c.start, minutes: c.minutes })
    toast(`Đã dời “${o.e.title}” sang ${dayPhrase(dayKey(c.start))} ${hhmm(c.start)}.`, { label: 'Hoàn tác', run: () => patchItem('event', o.e.id, { start: o.e.start, minutes: o.e.minutes }) })
  }, [])

  const applySeries = async (mode: 'one' | 'all') => {
    if (!pending) return
    const { c, occ: o } = pending
    setPending(null)
    const e = o.e
    if (mode === 'one') {
      const { patch, single } = detachOccurrence(e, o.at, c.start, c.minutes)
      await patchItem('event', e.id, patch)
      const id = await putItem('event', single)
      toast('Đã đổi riêng buổi này.', {
        label: 'Hoàn tác',
        run: async () => {
          await removeItem(id)
          await patchItem('event', e.id, { skip: e.skip ?? [] })
        },
      })
    } else {
      await patchItem('event', e.id, { ...shiftSeries(e, c.start - o.at), minutes: c.minutes })
      toast('Đã đổi tất cả các buổi.', { label: 'Hoàn tác', run: () => patchItem('event', e.id, { start: e.start, days: e.days, skip: e.skip, minutes: e.minutes }) })
    }
  }

  /* ---------- Vuốt ngang để đổi ngày (điện thoại) ---------- */
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = swipe.current
    swipe.current = null
    if (!s || document.body.classList.contains('is-dragging')) return
    const dx = e.changedTouches[0].clientX - s.x
    const dy = e.changedTouches[0].clientY - s.y
    if (Date.now() - s.t < 600 && Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1)
  }

  /* ---------- .ics ---------- */
  const exportAll = () => {
    const list = rawEvents ?? []
    if (!list.length) return toast('Chưa có lịch học nào để xuất.')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([calendarIcs(list)], { type: 'text/calendar;charset=utf-8' }))
    a.download = 'lich-hoc-muc.ics'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const importIcs = async () => {
    const f = await pickFile('.ics,text/calendar')
    if (!f) return
    const parsed = parseIcs(await f.text())
    if (!parsed.length) return toast('Không đọc được buổi học nào trong tệp này.')
    const before = new Map((await getItems('event')).map((e) => [e.id, e]))
    const colorOf = new Map<string, string>()
    const ids: string[] = []
    for (const { uid, event } of parsed) {
      const id = idFromUid(uid)
      // cùng tên môn → cùng màu
      const key = event.title.toLowerCase()
      if (!colorOf.has(key)) colorOf.set(key, before.get(id)?.color ?? LIST_COLORS[colorOf.size % LIST_COLORS.length])
      await putItem('event', { ...event, id, color: colorOf.get(key)!, pageId: before.get(id)?.pageId ?? null })
      ids.push(id)
    }
    const first = Math.min(...parsed.map((p) => p.event.start))
    if (Number.isFinite(first) && (first < range.from || first >= range.to)) setAnchor(startOfDay(Math.max(first, Date.now() - 7 * 86_400_000)))
    toast(`Đã nhập ${parsed.length} lịch từ “${f.name}”.`, {
      label: 'Hoàn tác',
      run: async () => {
        for (const id of ids) {
          const old = before.get(id)
          if (old) await restoreItem('event', old)
          else await removeItem(id)
        }
      },
    })
  }

  const studyNow = (o: Occ) => {
    startFocus({ minutes: o.e.minutes, label: o.e.title, pageId: o.e.pageId ?? null, eventId: o.e.id, mode: 'timer' })
    if (o.e.pageId) openPage(o.e.pageId)
  }

  const opened = taskOpen ? (tasks?.find((t) => t.id === taskOpen) ?? null) : null
  const openEvent = (o: Occ) => setDraft({ ...o.e, occurrence: o.at })
  const openTask = (t: Task) => setTaskOpen(t.id)
  const registerExternal = useCallback((fn: (e: React.PointerEvent, init: DragInit) => void) => {
    external.current = fn
  }, [])

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-1.5 border-b bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex items-center gap-2 text-sm font-medium max-lg:sr-only">
          <CalendarDays className="size-4 text-ink" /> Lịch học
        </h1>
        <div className="flex items-center lg:ml-2">
          <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} aria-label="Trước">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAnchor(startOfDay(Date.now()))}>
            Hôm nay
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => step(1)} aria-label="Sau">
            <ChevronRight />
          </Button>
        </div>
        <span className="min-w-0 truncate text-sm font-medium first-letter:uppercase max-sm:hidden">{title}</span>
        {onlySubject && (
          <button
            onClick={() => setOnlySubject(null)}
            className="inline-flex h-7 max-w-40 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            title={`Chỉ hiện ${pageTitle(pages?.find((p) => p.id === onlySubject))} — bấm để bỏ lọc`}
          >
            <span className="size-2 shrink-0 rounded-full" style={{ background: subjects?.find((x) => x.folderId === onlySubject)?.color }} />
            <span className="truncate max-xl:hidden">{pageTitle(pages?.find((p) => p.id === onlySubject))}</span>
            <X className="size-3 shrink-0" />
          </button>
        )}
        <div className="ml-auto inline-flex shrink-0 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Khung xem">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={view === v.id}
              onClick={() => setView(v.id)}
              className={cn(
                'h-7 rounded-md px-2 text-xs whitespace-nowrap transition-colors sm:px-2.5',
                view === v.id ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground',
                v.id === 'agenda' && 'max-[400px]:hidden',
              )}
            >
              {narrow ? v.short : v.label}
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Thêm thao tác">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => setDraft({ start: nextHalfHour(), minutes: 120, type: 'exam', remind: 1440, repeat: 'none' })}>
              <GraduationCap /> Thêm lịch thi
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setView('agenda')} className="min-[401px]:hidden">
              <CalendarDays /> Lịch trình
            </DropdownMenuItem>
            {!!subjects?.length && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Chỉ hiện không gian</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={onlySubject ?? ''} onValueChange={(v) => setOnlySubject(v || null)}>
                  <DropdownMenuRadioItem value="">Tất cả</DropdownMenuRadioItem>
                  {subjects.map((x) => (
                    <DropdownMenuRadioItem key={x.id} value={x.folderId}>
                      <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} />
                      <span className="truncate">{pageTitle(pages?.find((p) => p.id === x.folderId))}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={importIcs}>
              <Upload /> Nhập thời khoá biểu (.ics)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={exportAll}>
              <Download /> Xuất toàn bộ lịch (.ics)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" className="shrink-0 max-sm:hidden" onClick={() => setDraft({ start: nextHalfHour(), minutes: 60 })} aria-label="Thêm lịch học">
          <Plus /> <span className="max-md:hidden">Thêm</span>
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {narrow && timeView && (
            <div className="shrink-0 border-b bg-background pt-1">
              <WeekStrip anchor={anchor} marks={marks} onPick={(d) => setAnchor(startOfDay(d))} />
            </div>
          )}
          {timeView && (
            /* Hàng tiêu đề ngày + việc không có giờ trong ngày */
            <div className="flex shrink-0 overflow-y-hidden border-b bg-background" style={{ scrollbarGutter: 'stable' }}>
              <div className="w-12 shrink-0 sm:w-14" />
              {days.map((d) => {
                const k = dayKey(d)
                const isToday = k === todayKey()
                const dayTasks = (tasksByDay.get(k) ?? []).filter((t) => !t.dueTime)
                const dayGoals = goalsByDay.get(k) ?? []
                if (narrow && view === 'day' && !dayTasks.length && !dayGoals.length) return <div key={k} className="flex-1" />
                return (
                  <div key={k} className="min-w-0 flex-1 border-l px-1.5 py-1.5">
                    {!(narrow && view === 'day') && (
                      <button onClick={() => (setAnchor(startOfDay(d)), setView('day'))} className="flex items-baseline gap-1.5 rounded-md px-1 hover:bg-accent" title="Xem ngày này">
                        <span className={cn('text-xs text-muted-foreground', isToday && 'text-ink')}>{WEEKDAYS[d.getDay()]}</span>
                        <span className={cn('grid size-7 place-items-center rounded-full text-sm font-semibold tabular-nums', isToday && 'bg-ink text-ink-foreground')}>{d.getDate()}</span>
                      </button>
                    )}
                    <div className="mt-1 space-y-0.5">
                      {dayGoals.map((g) => (
                        <GoalMarkButton key={g.id} m={g} dense />
                      ))}
                      {dayTasks.slice(0, 3).map((t) => (
                        <div key={t.id} className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[11.5px] hover:bg-accent">
                          <CheckCircle size={15} done={t.status === 'done'} priority={t.priority} onToggle={() => toggleTask(t)} />
                          <button onClick={() => setTaskOpen(t.id)} className={cn('min-w-0 flex-1 truncate text-left', t.status === 'done' && 'text-muted-foreground line-through')}>
                            {t.title}
                          </button>
                        </div>
                      ))}
                      {dayTasks.length > 3 && (
                        <button onClick={() => (setAnchor(startOfDay(d)), setView('agenda'))} className="px-1 text-[11px] text-muted-foreground hover:text-foreground">
                          +{dayTasks.length - 3} việc
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div ref={scroller} style={{ scrollbarGutter: 'stable' }} onTouchStart={narrow ? onTouchStart : undefined} onTouchEnd={narrow ? onTouchEnd : undefined} className="thin-scroll relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
            // vùng cuộn phải focus được để cuộn bằng phím (lưới có thể chưa có khối nào)
            tabIndex={0}
            role="region"
            aria-label="Lưới lịch"
          >
            {timeView ? (
              <TimeGrid
                key={view + days.length}
                days={days}
                h0={h0}
                occ={occ}
                tasks={timedTasks}
                highlight={flash}
                studied={studied}
                pages={pageById}
                now={now}
                onCreateClick={(start) => setDraft({ start, minutes: 60 })}
                onOpenEvent={openEvent}
                onOpenTask={openTask}
                onCommit={commit}
                registerExternal={registerExternal}
                scrollRef={scroller}
              />
            ) : view === 'month' ? (
              <MonthView
                anchor={anchor}
                occByDay={occByDay}
                tasksByDay={tasksByDay}
                goalsByDay={goalsByDay}
                narrow={narrow}
                onPickDay={(d, open) => {
                  setAnchor(startOfDay(d))
                  if (open) setView('day')
                }}
                onOpenEvent={openEvent}
                onOpenTask={openTask}
              />
            ) : (
              <AgendaView
                anchor={anchor}
                occByDay={occByDay}
                tasksByDay={tasksByDay}
                goalsByDay={goalsByDay}
                pages={pageById}
                now={now}
                days={agendaDays}
                onMore={() => setAgendaDays((d) => d + 30)}
                onOpenEvent={openEvent}
                onOpenTask={openTask}
                onStudy={studyNow}
              />
            )}
          </div>
        </div>

        {/* ---------- Khung bên (màn rộng) ---------- */}
        {wide && (
          <aside className="thin-scroll w-72 shrink-0 space-y-6 overflow-y-auto border-l px-4 py-4" aria-label="Lịch tháng, lịch thi và việc chưa xếp giờ">
            <MiniMonth anchor={anchor} marks={marks} onPick={(d) => setAnchor(startOfDay(d))} onShift={(n) => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1))} />

            <section>
              <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <GraduationCap className="size-3.5" /> Sắp thi
              </h3>
              {exams.length ? (
                <ul className="space-y-1">
                  {exams.map((o) => {
                    const left = daysUntil(o.at, now)
                    return (
                      <li key={o.e.id + o.at}>
                        <button onClick={() => openEvent(o)} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-accent/60">
                          <span className="grid w-10 shrink-0 place-items-center rounded-lg py-0.5 tabular-nums" style={{ background: `color-mix(in oklab, ${o.e.color} 16%, transparent)` }}>
                            <span className="text-base leading-tight font-semibold">{left <= 0 ? 'Nay' : left}</span>
                            {left > 0 && <span className="text-[9.5px] leading-tight text-muted-foreground">ngày</span>}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{o.e.title}</span>
                            <span className="block text-xs text-muted-foreground">
                              {dayLabel(dayKey(o.at))} · {hhmm(o.at)}
                              {o.e.place ? ` · ${o.e.place}` : ''}
                            </span>
                            {goalOfEvent.get(o.e.id) && (
                              <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                                <Target className="size-3 shrink-0" style={{ color: goalOfEvent.get(o.e.id)!.g.color }} />
                                <span className="truncate">
                                  {goalOfEvent.get(o.e.id)!.g.title}
                                  {goalOfEvent.get(o.e.id)!.progress.value !== null ? ` · ${Math.round(goalOfEvent.get(o.e.id)!.progress.value! * 100)}%` : ''}
                                </span>
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <button
                  onClick={() => setDraft({ start: nextHalfHour(), minutes: 120, type: 'exam', remind: 1440, repeat: 'none' })}
                  className="w-full rounded-lg border border-dashed px-3 py-2.5 text-left text-xs text-muted-foreground hover:bg-accent/50"
                >
                  Chưa có lịch thi. <span className="text-ink">Thêm lịch thi →</span>
                </button>
              )}
            </section>

            <section>
              <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Target className="size-3.5" /> Mục tiêu
              </h3>
              {goals?.length ? (
                <ul className="space-y-0.5">
                  {goals.slice(0, 5).map((v) => (
                    <li key={v.g.id}>
                      <button onClick={() => goGoals(v.g.id)} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-accent/60">
                        <ProgressRing value={v.progress.value ?? v.pace?.elapsed ?? null} color={v.g.color} size={22} stroke={2.6} className="text-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{v.g.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {v.days !== null ? countdownLabel(v.days) : 'Không đặt hạn'}
                            {v.progress.value !== null ? ` · ${v.progress.label}` : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <button
                  onClick={() => void import('@/goals/open').then((m) => m.openGoalDialog({ dueMode: exams.length ? 'event' : 'date' }))}
                  className="w-full rounded-lg border border-dashed px-3 py-2.5 text-left text-xs text-muted-foreground hover:bg-accent/50"
                >
                  Chưa có mục tiêu. <span className="text-ink">Đặt mục tiêu →</span>
                </button>
              )}
            </section>

            {timeView && (
              <section>
                <h3 className="mb-0.5 flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <Hourglass className="size-3.5" /> Chưa xếp giờ
                </h3>
                <p className="mb-1.5 px-1 text-[11px] text-muted-foreground">Kéo việc vào lịch để dành giờ làm.</p>
                {unscheduled.length ? (
                  <ul className="space-y-1">
                    {unscheduled.map((t) => (
                      <li
                        key={t.id}
                        onPointerDown={(e) => external.current?.(e, { kind: 'move', task: t, external: true, minutes: taskMinutes(t), label: t.title })}
                        className="no-callout flex cursor-grab touch-none items-center gap-2 rounded-lg border bg-card px-2 py-1.5 text-sm shadow-card transition-shadow hover:shadow-pop active:cursor-grabbing"
                      >
                        <CheckCircle size={15} done={false} priority={t.priority} onToggle={() => toggleTask(t)} />
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        <span className={cn('shrink-0 text-[11px] text-muted-foreground tabular-nums', t.due && t.due < todayKey() && 'text-red-600 dark:text-red-400')}>
                          {t.due ? dayLabel(t.due) : ''}
                          {t.minutes ? ` · ${t.minutes}′` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-1 text-xs text-muted-foreground">Mọi việc trong khoảng này đều đã có giờ.</p>
                )}
              </section>
            )}
          </aside>
        )}
      </div>

      {/* Nút thêm nổi trên điện thoại */}
      <Button
        size="icon-lg"
        className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 size-12 rounded-full shadow-float sm:hidden"
        onClick={() => setDraft({ start: timeView ? new Date(anchor).setHours(new Date().getHours() + 1, 0, 0, 0) : nextHalfHour(), minutes: 60 })}
        aria-label="Thêm lịch học"
      >
        <Plus className="size-5" />
      </Button>

      {pending && (
        <Dialog open onOpenChange={(o) => !o && setPending(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogTitle>Đổi buổi học lặp lại</DialogTitle>
            <DialogDescription>
              “{pending.occ.e.title}” sang {dayPhrase(dayKey(pending.c.start))} {hhmm(pending.c.start)} – {hhmm(pending.c.start + pending.c.minutes * 60_000)}. Áp dụng cho:
            </DialogDescription>
            <div className="flex flex-col gap-2 pt-1">
              <Button variant="outline" onClick={() => applySeries('one')}>
                Chỉ buổi này
              </Button>
              <Button onClick={() => applySeries('all')}>Tất cả các buổi</Button>
              <Button variant="ghost" onClick={() => setPending(null)}>
                Huỷ
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {draft && <EventDialog key={(draft.id ?? 'new') + (draft.occurrence ?? '') + draft.start} draft={draft} onClose={() => setDraft(null)} />}
      {opened && <TaskDialog key={opened.id} task={opened} lists={lists ?? []} onClose={() => setTaskOpen(null)} />}
    </div>
  )
}

function nextHalfHour() {
  const d = new Date()
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return d.getTime()
}
