import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  AudioLines,
  CalendarDays,
  CalendarPlus,
  CheckCheck,
  ChevronDown,
  FilePlus2,
  FileUp,
  FolderOpen,
  GraduationCap,
  Layers,
  Link2,
  MapPin,
  Mic,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  Sprout,
  Target,
  UserRound,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type PageMeta } from '@/db'
import { goReview, navigate, openPage, pageTitle, relativeTime, usePages } from '@/lib/app'
import { addDays, DAY, dayKey, dayLabel, hhmm, startOfDay, startOfWeek, todayKey, useItems, type StudyEvent, type Task, type TaskList } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PageIcon } from '@/components/shell'
import { SidebarToggle } from '@/components/Topbar'
import { newPage, newPdf } from '@/components/Sidebar'
import { QuickAdd } from '@/planner/QuickAdd'
import { TaskDialog, TaskRow } from '@/planner/shared'
import { EventDialog, type EventDraft } from '@/planner/EventDialog'
import { startFocus, useFocus } from '@/focus/store'
import { focusByTask, hm } from '@/focus/stats'
import { Counts } from '@/review/ui'
import { fmtTime } from '@/audio/logic'
import type { Memo } from '@/audio/memos'
import { exams, focusMinutes, gather, nextClass, openTasks, resolver, taskStats, upcoming, weekBars, whenLabel, type Subject } from './model'
import { useSubjects } from './store'
import { containerOf } from './model'
import { useMakeSpace } from './MakeSpace'
import { SpaceIcon, SPACE_IS_LABEL } from '@/components/concepts'
import { dropOnSubject, isFileDrag, isPageDrag, PAGE_MIME } from './move'
import { SubjectDialog } from './SubjectDialog'
import { useSubjectCards } from './useSubjectCards'
import { SpaceGoals } from '@/goals/SpaceGoals'
import DeckPanel from '@/links/DeckPanel'

type Tab = 'overview' | 'notes' | 'cards' | 'audio' | 'tasks' | 'calendar'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'notes', label: 'Ghi chú' },
  { id: 'cards', label: 'Thẻ' },
  { id: 'audio', label: 'Ghi âm' },
  { id: 'tasks', label: 'Việc' },
  { id: 'calendar', label: 'Lịch' },
]
const TASK_INPUT = 'subject-quick-add'

/** /subject/<folderId> — mọi thứ của một môn ở một chỗ */
export default function SubjectPage({ folderId }: { folderId: string }) {
  const subjects = useSubjects()
  const pages = usePages()
  const folder = pages?.find((p) => p.id === folderId)
  const subject = subjects?.find((s) => s.folderId === folderId)

  if (!subjects || !pages) return null
  if (!folder || folder.trashed || folder.deleted) return <NotFound />
  if (!subject) return <NotSubject folder={folder} />
  return <SubjectView key={subject.id} subject={subject} folder={folder} pages={pages} subjects={subjects} />
}

function SubjectView({ subject, folder, pages, subjects }: { subject: Subject; folder: PageMeta; pages: PageMeta[]; subjects: Subject[] }) {
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const events = useItems('event')
  const sessions = useItems('focus')
  const memos = useLiveQuery(async () => (await db.items.where('kind').equals('memo').toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as object), id: r.id }) as Memo), [])
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'overview')
  const [edit, setEdit] = useState(false)
  const [event, setEvent] = useState<EventDraft | null>(null)
  const [openTask, setOpenTask] = useState<string | null>(null)
  const { s: focus } = useFocus()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  const r = useMemo(() => resolver(subjects, pages, tasks ?? [], events ?? []), [subjects, pages, tasks, events])
  const data = useMemo(
    () => gather(subject, r, { pages, tasks: tasks ?? [], events: events ?? [], focus: sessions ?? [], memos: memos ?? [] }),
    [subject, r, pages, tasks, events, sessions, memos],
  )
  const cards = useSubjectCards(folder.id, pages)
  const name = pageTitle(folder)
  const parent = useMemo(() => containerOf(folder.id, pages), [folder.id, pages])
  const today = todayKey()
  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])
  const pomos = useMemo(() => focusByTask(data.focus), [data.focus])

  const setTabUrl = (t: Tab) => {
    setTab(t)
    history.replaceState(history.state, '', t === 'overview' ? location.pathname : `${location.pathname}?tab=${t}`)
  }

  /* ---------- Thao tác nhanh: mọi thứ tự gắn vào môn ---------- */
  const addClass = (type: 'class' | 'exam' = 'class') => {
    const start = new Date(now)
    start.setHours(start.getHours() + 1, 0, 0, 0)
    setEvent({
      start: start.getTime(),
      minutes: type === 'exam' ? 90 : 90,
      title: type === 'exam' ? `Thi ${name}` : name,
      color: subject.color,
      pageId: folder.id,
      type,
      repeat: type === 'exam' ? 'none' : 'weekly',
      days: [start.getDay()],
      place: subject.room || undefined,
    })
  }
  const record = () =>
    import('@/audio/store').then((m) => m.startMemo({ pageId: folder.id, title: `${name} · ${hhmm(Date.now())} ${new Date().getDate()}/${new Date().getMonth() + 1}` }))
  const focusNow = () => startFocus({ label: name, pageId: folder.id })
  const addTask = () => {
    setTabUrl('tasks')
    requestAnimationFrame(() => document.getElementById(TASK_INPUT)?.focus())
  }

  const exList = useMemo(() => exams(data.events, now), [data.events, now])
  const next = useMemo(() => nextClass(data.events, now), [data.events, now])
  const weekFrom = startOfWeek(now).getTime()
  const weekMin = focusMinutes(data.focus, weekFrom, weekFrom + 7 * DAY)
  const stats = taskStats(data.tasks, today)
  const dueCards = cards ? cards.counts.fresh + cards.counts.learning + cards.counts.review : 0
  const counts: Partial<Record<Tab, number>> = { notes: data.pages.filter((p) => p.kind !== 'folder').length, cards: cards?.total, audio: data.memos.length, tasks: stats.open }

  // Thả trang (từ thanh bên, thư mục) hoặc tệp từ máy lên trang môn → đưa vào môn
  const [dropKind, setDropKind] = useState<'page' | 'link' | 'file' | null>(null)
  const dragDepth = useRef(0)
  const kindOf = (dt: DataTransfer) => (isPageDrag(dt) ? 'page' : isFileDrag(dt) ? 'file' : null)

  return (
    <div
      className="thin-scroll relative h-full overflow-y-auto"
      style={{ ['--subject' as string]: subject.color }}
      onDragEnter={(e) => {
        const k = kindOf(e.dataTransfer)
        if (!k) return
        dragDepth.current++
        setDropKind(k)
      }}
      onDragOver={(e) => {
        const k = kindOf(e.dataTransfer)
        if (!k) return
        e.preventDefault()
        e.dataTransfer.dropEffect = k === 'page' ? (e.altKey ? 'link' : 'move') : 'copy'
        if (k === 'page' && (dropKind === 'link') !== e.altKey) setDropKind(e.altKey ? 'link' : 'page')
      }}
      onDragLeave={() => {
        if (--dragDepth.current <= 0) {
          dragDepth.current = 0
          setDropKind(null)
        }
      }}
      onDrop={(e) => {
        if (!kindOf(e.dataTransfer)) return
        e.preventDefault()
        dragDepth.current = 0
        setDropKind(null)
        void dropOnSubject(e.dataTransfer, folder.id, e.altKey)
      }}
    >
      {dropKind && (
        <div className="pointer-events-none sticky top-0 z-40 h-0" aria-hidden>
          <div className="absolute inset-x-0 top-0 grid h-[100dvh] place-items-center p-6">
          <div className="grid place-items-center rounded-2xl border-2 border-dashed bg-background/85 px-10 py-8 text-center shadow-float backdrop-blur-sm" style={{ borderColor: subject.color }}>
            <span className="grid size-11 place-items-center rounded-2xl text-white" style={{ background: subject.color }}>
              {dropKind === 'link' ? <Link2 className="size-5" /> : dropKind === 'page' ? <FolderOpen className="size-5" /> : <FileUp className="size-5" />}
            </span>
            <p className="mt-3 font-medium">{dropKind === 'link' ? `Thả để liên kết vào không gian ${name}` : dropKind === 'page' ? `Thả để chuyển vào không gian ${name}` : `Thả để nhập vào không gian ${name}`}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {dropKind === 'link'
                ? 'Trang vẫn ở chỗ cũ; thẻ của nó được tính vào không gian.'
                : dropKind === 'page'
                  ? 'Trang được chuyển vào thư mục của không gian. Giữ ⌥/Alt để liên kết thay vì chuyển.'
                  : 'PDF, Markdown, ảnh và tệp âm thanh.'}
            </p>
          </div>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-12 items-center gap-1 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <span className="ml-1 truncate text-sm text-muted-foreground">Không gian</span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => openPage(folder.id)} className="text-muted-foreground">
            <FolderOpen /> <span className="max-sm:hidden">Mở thư mục</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEdit(true)} className="text-muted-foreground">
            <Pencil /> <span className="max-sm:hidden">Sửa</span>
          </Button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-4 pt-4 pb-24 sm:px-8 lg:pt-8">
        {/* Đầu trang */}
        <div className="flex items-start gap-4">
          <button
            onClick={() => setEdit(true)}
            className="grid size-14 shrink-0 place-items-center rounded-2xl text-[1.75rem] leading-none shadow-card ring-1 ring-black/5 transition-transform active:scale-95 sm:size-16"
            style={{ background: `color-mix(in oklab, ${subject.color} 16%, var(--card))` }}
            aria-label="Sửa thông tin không gian"
          >
            {folder.icon || <SpaceIcon className="size-7" style={{ color: subject.color }} strokeWidth={1.6} />}
          </button>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-center gap-2 text-xs font-medium tracking-wide" style={{ color: `color-mix(in oklab, ${subject.color} 55%, var(--foreground))` }}>
              <span className="size-2 rounded-full" style={{ background: subject.color }} />
              {subject.code ? subject.code.toUpperCase() : 'Không gian'}
            </div>
            <h1 className="mt-0.5 truncate font-heading text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{name}</h1>
            {parent && (
              <p className="mt-1 text-sm text-muted-foreground">
                Nằm trong thư mục{' '}
                <button onClick={() => openPage(parent.id)} className="inline-flex items-center gap-1 font-medium text-foreground/80 underline-offset-2 hover:text-foreground hover:underline">
                  <PageIcon meta={parent} size={13} />
                  {pageTitle(parent)}
                </button>
                <span className="max-sm:hidden"> · cùng một thư mục, không phải bản sao</span>
              </p>
            )}
            {(subject.teacher || subject.room) && (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                {subject.teacher && (
                  <span className="inline-flex items-center gap-1">
                    <UserRound className="size-3.5" /> {subject.teacher}
                  </span>
                )}
                {subject.room && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" /> {subject.room}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        {/* Thao tác nhanh */}
        <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          <Quick icon={<FilePlus2 />} onClick={() => newPage('doc', folder.id)}>Trang mới</Quick>
          <Quick icon={<NotebookPen />} onClick={() => newPage('notebook', folder.id)}>Sổ mới</Quick>
          <Quick icon={<Mic />} onClick={record}>Ghi âm</Quick>
          <Quick icon={<CheckCheck />} onClick={addTask}>Thêm việc</Quick>
          <Quick icon={<CalendarPlus />} onClick={() => addClass()}>Thêm buổi học</Quick>
          <Quick icon={<Sprout />} onClick={focusNow} disabled={focus.phase !== 'idle'}>Tập trung</Quick>
          <Quick icon={<Target />} onClick={() => void import('@/goals/open').then((m) => m.openGoalDialog({ draft: { folderId: folder.id, color: subject.color, ...(exList[0] ? { eventId: exList[0].e.id, title: `Ôn thi ${name}`, measure: 'milestones' as const } : {}) }, dueMode: exList[0] ? 'event' : undefined }))}>Đặt mục tiêu</Quick>
        </div>

        {/* Tab */}
        <nav className="sticky top-12 z-10 -mx-4 mt-5 border-b bg-background/80 px-4 backdrop-blur-md sm:mx-0 sm:px-0" aria-label="Phần của không gian">
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTabUrl(t.id)}
                className={cn(
                  'relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-sm transition-colors',
                  tab === t.id ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
                {!!counts[t.id] && <span className="text-xs text-muted-foreground tabular-nums">{counts[t.id]}</span>}
                {tab === t.id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-foreground" />}
              </button>
            ))}
          </div>
        </nav>

        <div className="mt-5">
          {tab === 'overview' && (
            <div className="grid gap-3 md:grid-cols-2">
              <SpaceGoals folderId={folder.id} />
              {/* Sắp tới */}
              <Card icon={<CalendarDays />} title="Sắp tới" onMore={() => setTabUrl('calendar')}>
                {next ? (
                  <div className="flex items-center gap-3 rounded-xl bg-muted/60 p-2.5">
                    <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: next.e.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{next.e.title}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        <span className={cn(next.at <= now ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground/80')}>{whenLabel(next.at, now)}</span>
                        {' · '}
                        {hhmm(next.at)}–{hhmm(next.at + next.e.minutes * 60_000)}
                        {next.e.place && ` · ${next.e.place}`}
                      </div>
                    </div>
                    {focus.phase === 'idle' && (
                      <Button
                        size="icon-sm"
                        variant="outline"
                        className="rounded-full"
                        title="Học ngay: bắt đầu tập trung cho buổi này"
                        aria-label="Học ngay"
                        onClick={() => startFocus({ minutes: next.e.minutes, label: next.e.title, pageId: next.e.pageId ?? folder.id, eventId: next.e.id, mode: 'timer' })}
                      >
                        <Play className="fill-current" />
                      </Button>
                    )}
                  </div>
                ) : (
                  <EmptyLine onClick={() => addClass()}>Chưa có buổi học nào sắp tới. <span className="text-ink">Thêm lịch học →</span></EmptyLine>
                )}
                {exList.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {exList.slice(0, 3).map((x) => (
                      <li key={x.e.id + x.at} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                        <div
                          className={cn('grid w-12 shrink-0 place-items-center rounded-lg py-1 leading-none', x.urgent ? 'text-white' : '')}
                          style={{ background: x.urgent ? subject.color : `color-mix(in oklab, ${subject.color} 14%, transparent)` }}
                        >
                          <span className="text-lg font-semibold tabular-nums">{x.days}</span>
                          <span className="mt-0.5 text-[10px] opacity-80">ngày</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                            <GraduationCap className="size-3.5 shrink-0 text-muted-foreground" /> {x.e.title}
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {x.label} · {dayLabel(dayKey(x.at))} {hhmm(x.at)}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <button onClick={() => addClass('exam')} className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                    <GraduationCap className="size-3.5" /> Thêm lịch thi để đếm ngược
                  </button>
                )}
              </Card>

              {/* Ôn tập */}
              <Card icon={<Layers />} title="Thẻ ghi nhớ" onMore={() => setTabUrl('cards')}>
                {cards && cards.total > 0 ? (
                  <div className="flex items-center gap-3 px-1 py-1">
                    <div className="min-w-0 flex-1">
                      <div className="text-2xl font-semibold tabular-nums">
                        {dueCards}
                        <span className="ml-1.5 text-sm font-normal text-muted-foreground">lượt cần ôn hôm nay</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground">
                        <Counts {...cards.counts} className="gap-2 text-xs" />
                        <span>· {cards.total} thẻ</span>
                      </div>
                    </div>
                    <Button onClick={() => goReview(folder.id)} disabled={!dueCards} className="shrink-0 rounded-full">
                      <Play className="fill-current" /> Ôn không gian này
                    </Button>
                  </div>
                ) : (
                  <EmptyLine onClick={() => setTabUrl('cards')}>
                    {cards ? 'Chưa có thẻ nào. Gõ “/thẻ” trong một trang của không gian để tạo thẻ.' : 'Đang đếm thẻ…'}
                  </EmptyLine>
                )}
              </Card>

              {/* Việc */}
              <Card icon={<CheckCheck />} title="Việc cần làm" count={stats.open} onMore={() => setTabUrl('tasks')}>
                {stats.overdue > 0 && <p className="mb-1 px-1 text-xs text-destructive">{stats.overdue} việc quá hạn</p>}
                {data.tasks.length ? (
                  <div className="-mx-1">
                    {openTasks(data.tasks)
                      .slice(0, 5)
                      .map((t) => (
                        <TaskRow key={t.id} t={t} page={t.pageId && t.pageId !== folder.id ? pageById.get(t.pageId) : null} pomos={pomos.get(t.id)?.count} onOpen={(x) => setOpenTask(x.id)} />
                      ))}
                    {stats.open === 0 && <p className="px-2 py-3 text-center text-sm text-muted-foreground">Đã xong hết việc của không gian.</p>}
                  </div>
                ) : (
                  <EmptyLine onClick={addTask}>Chưa có việc nào. <span className="text-ink">Thêm việc đầu tiên →</span></EmptyLine>
                )}
              </Card>

              {/* Tập trung */}
              <Card icon={<Sprout />} title="Tập trung tuần này" onMore={() => navigate('/focus')}>
                <div className="flex items-end gap-4 px-1">
                  <div className="min-w-0 flex-1">
                    <div className="text-2xl font-semibold tabular-nums">{weekMin ? hm(weekMin) : '0 phút'}</div>
                    <div className="text-xs text-muted-foreground">
                      {data.focus.filter((f) => f.result === 'grown').length} phiên từ trước đến nay
                    </div>
                  </div>
                  <WeekBars bars={weekBars(data.focus, now)} color={subject.color} now={now} />
                </div>
                {focus.phase === 'idle' && (
                  <Button size="sm" variant="outline" className="mt-3 rounded-full" onClick={focusNow}>
                    <Play className="fill-current" /> Bắt đầu tập trung
                  </Button>
                )}
              </Card>

              {/* Ghi chú gần đây */}
              <Card icon={<NotebookPen />} title="Ghi chú gần đây" onMore={() => setTabUrl('notes')} className="md:col-span-2">
                {data.pages.some((p) => p.kind !== 'folder') ? (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {data.pages
                      .filter((p) => p.kind !== 'folder')
                      .sort((a, b) => b.updatedAt - a.updatedAt)
                      .slice(0, 6)
                      .map((p) => (
                        <NoteRow key={p.id} p={p} parent={p.parentId !== folder.id ? pageById.get(p.parentId ?? '') : undefined} cards={cards?.byPage.get(p.id)} />
                      ))}
                  </div>
                ) : (
                  <EmptyLine onClick={() => newPage('doc', folder.id)}>Chưa có ghi chú. <span className="text-ink">Tạo trang đầu tiên →</span></EmptyLine>
                )}
              </Card>
            </div>
          )}

          {tab === 'notes' && <NotesTab folder={folder} pages={data.pages} pageById={pageById} cards={cards?.byPage} />}

          {tab === 'cards' && (
            <div className="space-y-3">
              <DeckPanel place={folder} kind="subject" />
              <div className="flex items-center justify-between gap-3 px-1 pt-2">
                <p className="text-xs text-muted-foreground">Bộ thẻ của không gian gồm mọi thẻ trong các trang của không gian và các bộ liên kết. Giới hạn mỗi ngày chỉnh ở trang Ôn tập.</p>
                <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={() => navigate(`/review/browse?deck=${folder.id}`)}>
                  Duyệt thẻ
                </Button>
              </div>
              {cards && cards.byPage.size > 0 ? (
                <ul className="overflow-hidden rounded-2xl border bg-card shadow-card">
                  {[...cards.byPage.entries()]
                    .map(([id, c]) => ({ p: pageById.get(id), c }))
                    .filter((x) => x.p)
                    .sort((a, b) => b.c.due - a.c.due || pageTitle(a.p).localeCompare(pageTitle(b.p), 'vi'))
                    .map(({ p, c }, i) => (
                      <li key={p!.id} className={cn('flex items-center gap-3 px-3 py-2.5', i && 'border-t')}>
                        <PageIcon meta={p} size={15} />
                        <button onClick={() => openPage(p!.id)} className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline">
                          {pageTitle(p)}
                        </button>
                        <span className="text-xs text-muted-foreground tabular-nums">{c.total} thẻ</span>
                        <Button size="sm" variant={c.due ? 'secondary' : 'ghost'} disabled={!c.due} onClick={() => goReview(p!.id)} className="w-20 tabular-nums">
                          {c.due ? `Ôn ${c.due}` : 'Xong'}
                        </Button>
                      </li>
                    ))}
                </ul>
              ) : (
                cards?.decks.length === 0 && (
                  <p className="px-1 text-sm text-muted-foreground">Trong trang ghi chú của không gian, gõ “/thẻ” để tạo thẻ hỏi–đáp — thẻ gom về đây và ôn chung một bộ. Hoặc liên kết một bộ có sẵn ở trên.</p>
                )
              )}
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">Bản ghi âm gắn với không gian hoặc các trang của không gian.</p>
                <Button size="sm" onClick={record}>
                  <Mic /> Ghi âm cho không gian
                </Button>
              </div>
              {data.memos.length ? (
                <ul className="overflow-hidden rounded-2xl border bg-card shadow-card">
                  {[...data.memos]
                    .sort((a, b) => b.createdAt - a.createdAt)
                    .map((m, i) => (
                      <li key={m.id}>
                        <button onClick={() => navigate(`/recordings?m=${m.id}`)} className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/60', i && 'border-t')}>
                          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                            <AudioLines className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{m.title || 'Bản ghi'}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {relativeTime(m.createdAt)}
                              {m.pageId && m.pageId !== folder.id && pageById.get(m.pageId) ? ` · ${pageTitle(pageById.get(m.pageId))}` : ''}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">{fmtTime(m.duration)}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              ) : (
                <Empty icon={<Mic />} title="Chưa có bản ghi âm" action={<Button size="sm" onClick={record}><Mic /> Ghi âm bài giảng</Button>}>
                  Ghi lại bài giảng hoặc tự giảng lại kiến thức. Bản ghi tự gắn vào không gian, nghe lại ở đây hoặc ở mục Ghi âm.
                </Empty>
              )}
            </div>
          )}

          {tab === 'tasks' && (
            <TasksTab
              tasks={data.tasks}
              listId={subject.listId ?? null}
              lists={lists ?? []}
              onOpen={setOpenTask}
              pageById={pageById}
              folderId={folder.id}
              pomos={pomos}
            />
          )}

          {tab === 'calendar' && <CalendarTab events={data.events} now={now} onAdd={addClass} onOpen={(d) => setEvent(d)} />}
        </div>
      </div>

      <SubjectDialog open={edit} onOpenChange={setEdit} subject={subject} />
      {event && <EventDialog draft={event} onClose={() => setEvent(null)} />}
      <TaskDialog task={(tasks ?? []).find((t) => t.id === openTask) ?? null} lists={lists ?? []} onClose={() => setOpenTask(null)} pomos={openTask ? pomos.get(openTask)?.count : undefined} />
    </div>
  )
}

/* ---------- Các tab ---------- */

type NoteFilter = 'all' | 'doc' | 'notebook'

function NotesTab({ folder, pages, pageById, cards }: { folder: PageMeta; pages: PageMeta[]; pageById: Map<string, PageMeta>; cards?: Map<string, { total: number; due: number }> }) {
  const [filter, setFilter] = useState<NoteFilter>('all')
  const list = useMemo(
    () => pages.filter((p) => p.kind !== 'folder' && (filter === 'all' || p.kind === filter)).sort((a, b) => b.updatedAt - a.updatedAt),
    [pages, filter],
  )
  const docs = pages.filter((p) => p.kind === 'doc').length
  const books = pages.filter((p) => p.kind === 'notebook').length
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Loại ghi chú">
          {(
            [
              ['all', `Tất cả ${docs + books}`],
              ['doc', `Trang ${docs}`],
              ['notebook', `Sổ & PDF ${books}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={cn('h-7 rounded-md px-2.5 text-xs tabular-nums transition-colors', filter === id ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => newPdf(folder.id)}>
            <FileUp /> <span className="max-sm:hidden">Nhập PDF</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => newPage('notebook', folder.id)}>
            <NotebookPen /> <span className="max-sm:hidden">Sổ mới</span>
          </Button>
          <Button size="sm" onClick={() => newPage('doc', folder.id)}>
            <Plus /> Trang mới
          </Button>
        </div>
      </div>
      {list.length ? (
        <div className="grid gap-1 rounded-2xl border bg-card p-1.5 shadow-card sm:grid-cols-2">
          {list.map((p) => (
            <NoteRow key={p.id} p={p} parent={p.parentId !== folder.id ? pageById.get(p.parentId ?? '') : undefined} cards={cards?.get(p.id)} />
          ))}
        </div>
      ) : (
        <Empty icon={<NotebookPen />} title={filter === 'notebook' ? 'Chưa có sổ viết tay hay PDF' : 'Chưa có ghi chú nào'} action={<Button size="sm" onClick={() => newPage(filter === 'notebook' ? 'notebook' : 'doc', folder.id)}><Plus /> Tạo mới</Button>}>
          Ghi chú tạo ở đây nằm trong thư mục “{pageTitle(folder)}”. Kéo trang từ thanh bên hoặc tệp PDF, ảnh, âm thanh từ máy thả vào đây; hoặc chọn “Chuyển vào không gian…” trong menu của trang.
        </Empty>
      )}
    </div>
  )
}

function TasksTab({
  tasks,
  listId,
  lists,
  onOpen,
  pageById,
  folderId,
  pomos,
}: {
  tasks: Task[]
  listId: string | null
  lists: TaskList[]
  onOpen: (id: string) => void
  pageById: Map<string, PageMeta>
  folderId: string
  pomos: ReturnType<typeof focusByTask>
}) {
  const [showDone, setShowDone] = useState(false)
  const open = openTasks(tasks)
  const done = tasks.filter((t) => t.status === 'done' && !t.repeatOf).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
  const row = (t: Task) => (
    <TaskRow key={t.id} t={t} page={t.pageId && t.pageId !== folderId ? pageById.get(t.pageId) : null} pomos={pomos.get(t.id)?.count} onOpen={(x) => onOpen(x.id)} lists={lists} />
  )
  return (
    <div>
      <QuickAdd defaults={{ listId }} lists={lists} inputId={TASK_INPUT} className="mt-0" />
      {open.length ? (
        <div className="rounded-2xl border bg-card p-1.5 shadow-card">{open.map(row)}</div>
      ) : (
        <Empty icon={<CheckCheck />} title={done.length ? 'Đã xong hết việc của không gian' : 'Chưa có việc nào'}>
          Gõ ở ô trên, ví dụ “Làm bài tập chương 2 thứ 6 !1”. Việc thêm ở đây nằm trong danh sách “{lists.find((l) => l.id === listId)?.name ?? 'của không gian'}”.
        </Empty>
      )}
      {done.length > 0 && (
        <div className="mt-3">
          <button onClick={() => setShowDone((v) => !v)} className="flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className={cn('size-3.5 transition-transform', !showDone && '-rotate-90')} /> Đã xong {done.length}
          </button>
          {showDone && <div className="mt-1 rounded-2xl border bg-card p-1.5 opacity-80 shadow-card">{done.slice(0, 50).map(row)}</div>}
        </div>
      )}
    </div>
  )
}

function CalendarTab({ events, now, onAdd, onOpen }: { events: StudyEvent[]; now: number; onAdd: (t?: 'class' | 'exam') => void; onOpen: (d: EventDraft) => void }) {
  const from = startOfDay(now).getTime()
  const occ = useMemo(() => upcoming(events, from, addDays(from, 28).getTime()), [events, from])
  const byDay = useMemo(() => {
    const m = new Map<string, typeof occ>()
    for (const o of occ) {
      const k = dayKey(o.at)
      m.set(k, [...(m.get(k) ?? []), o])
    }
    return [...m.entries()]
  }, [occ])
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground">4 tuần tới</p>
        <Button size="sm" variant="outline" onClick={() => onAdd('exam')}>
          <GraduationCap /> Lịch thi
        </Button>
        <Button size="sm" onClick={() => onAdd('class')}>
          <CalendarPlus /> Buổi học
        </Button>
      </div>
      {byDay.length ? (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-card">
          {byDay.map(([k, list], i) => (
            <div key={k} className={cn('flex gap-3 px-3 py-2.5', i && 'border-t')}>
              <div className={cn('w-16 shrink-0 pt-1 text-xs font-medium', k === todayKey() ? 'text-ink' : 'text-muted-foreground')}>{dayLabel(k)}</div>
              <ul className="min-w-0 flex-1 space-y-1">
                {list.map((o) => (
                  <li key={o.e.id + o.at}>
                    <button
                      onClick={() => onOpen({ ...o.e, occurrence: o.at })}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/60"
                    >
                      <span className={cn('h-8 w-1 shrink-0 rounded-full', o.e.type === 'study' && 'opacity-50')} style={{ background: o.e.color }} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                          {o.e.type === 'exam' && <GraduationCap className="size-3.5 shrink-0" style={{ color: o.e.color }} />}
                          {o.e.title}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground tabular-nums">
                          {hhmm(o.at)}–{hhmm(o.at + o.e.minutes * 60_000)}
                          {o.e.place && ` · ${o.e.place}`}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <Empty icon={<CalendarDays />} title="Chưa có lịch trong 4 tuần tới" action={<Button size="sm" onClick={() => onAdd('class')}><CalendarPlus /> Thêm buổi học</Button>}>
          Thêm buổi học lặp hằng tuần và lịch thi. Lịch của không gian mang màu của không gian trên trang Lịch học, có nhắc trước giờ học.
        </Empty>
      )}
    </div>
  )
}

/* ---------- Mảnh nhỏ ---------- */

function Quick({ icon, children, onClick, disabled }: { icon: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border bg-card px-3.5 text-sm shadow-card transition-[background-color,transform] hover:bg-accent active:scale-[0.97] disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground"
    >
      {icon}
      {children}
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
            Xem tất cả <ArrowRight className="size-3" />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

function NoteRow({ p, parent, cards }: { p: PageMeta; parent?: PageMeta; cards?: { total: number; due: number } }) {
  return (
    <button
      onClick={() => openPage(p.id)}
      draggable
      onDragStart={(e) => {
        // kéo sang môn khác ở thanh bên
        e.dataTransfer.effectAllowed = 'linkMove'
        e.dataTransfer.setData('text/plain', p.id)
        e.dataTransfer.setData(PAGE_MIME, p.id)
      }}
      className="flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/60">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/70">
        <PageIcon meta={p} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{pageTitle(p)}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {parent ? `${pageTitle(parent)} · ` : ''}
          {relativeTime(p.updatedAt)}
        </span>
      </span>
      {cards && (
        <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs tabular-nums', cards.due ? 'text-ink' : 'text-muted-foreground')} title={`${cards.total} thẻ, ${cards.due} cần ôn hôm nay`}>
          <Layers className="size-3" /> {cards.due || cards.total}
        </span>
      )}
    </button>
  )
}

function WeekBars({ bars, color, now }: { bars: { day: number; min: number }[]; color: string; now: number }) {
  const max = Math.max(30, ...bars.map((b) => b.min))
  const today = startOfDay(now).getTime()
  return (
    <div className="flex h-14 shrink-0 items-end gap-1" role="img" aria-label={`Phút tập trung mỗi ngày: ${bars.map((b) => b.min).join(', ')}`}>
      {bars.map((b, i) => (
        <div key={b.day} className="flex w-4 flex-col items-center gap-1" title={`${b.min} phút`}>
          <div className="flex h-10 w-full items-end overflow-hidden rounded-[4px] bg-muted">
            <div className="w-full rounded-[4px] transition-[height] duration-500" style={{ height: `${(b.min / max) * 100}%`, background: b.day > today ? 'transparent' : color }} />
          </div>
          <span className={cn('text-[9px] leading-none', b.day === today ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'][i]}</span>
        </div>
      ))}
    </div>
  )
}

function EmptyLine({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full rounded-xl px-2 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-accent">
      {children}
    </button>
  )
}

function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-5">{icon}</span>
      <p className="mt-3 font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

function NotFound() {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <p className="font-heading text-2xl font-semibold">Không tìm thấy không gian này</p>
        <p className="mt-2 text-sm text-muted-foreground">Thư mục của không gian có thể đã bị chuyển vào thùng rác.</p>
      </div>
    </div>
  )
}

/** Thư mục chưa phải môn (vd: môn vừa bỏ đánh dấu trên máy khác) → một chạm để biến thành môn */
function NotSubject({ folder }: { folder: PageMeta }) {
  const busy = useRef(false)
  const { makeSpace, dialog } = useMakeSpace()
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-sm">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <SpaceIcon className="size-6" />
        </span>
        <p className="mt-3 font-heading text-2xl font-semibold">“{pageTitle(folder)}” chưa là không gian</p>
        <p className="mt-2 text-sm text-muted-foreground">Biến thư mục thành không gian để gom ghi chú, thẻ, việc, lịch và thời gian tập trung về một chỗ. {SPACE_IS_LABEL}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="outline" onClick={() => openPage(folder.id)}>
            Mở thư mục
          </Button>
          <Button
            onClick={async () => {
              if (busy.current) return
              busy.current = true
              await makeSpace(folder.id)
              busy.current = false
            }}
          >
            <SpaceIcon /> Biến thành không gian
          </Button>
        </div>
        {dialog}
      </div>
    </div>
  )
}
