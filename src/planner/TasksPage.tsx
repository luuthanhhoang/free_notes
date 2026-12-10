import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  ChevronRight,
  Columns3,
  Hash,
  Hourglass,
  Inbox,
  Keyboard,
  List as ListIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat as RepeatIcon,
  Search,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { goTasks, readLocal, toast, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  addDays,
  dayKey,
  dayLabel,
  dayPhrase,
  LIST_COLORS,
  parseQuick,
  patchItem,
  putItem,
  removeItem,
  restoreItem,
  todayKey,
  useItems,
  type Task,
  type TaskList,
  type TaskStatus,
} from '@/lib/planner'
import { byDue, byOrder, byOrderInDay, dueGroups, matchTask, orderForDrop, repeatLabel, tagCounts, upcomingGroups, type Group } from '@/lib/tasks'
import { createTaskFrom, deleteTask, focusOnTask, fmtMinutes, TaskDialog, TaskRow, toggleTask } from './shared'
import { useSortable, type DropAt } from './dnd'

type View = 'today' | 'upcoming' | 'all' | 'important' | 'done' | 'inbox'
const VIEWS: { id: View; label: string; Icon: typeof Sun }[] = [
  { id: 'today', label: 'Hôm nay', Icon: Sun },
  { id: 'upcoming', label: 'Sắp tới', Icon: CalendarRange },
  { id: 'important', label: 'Quan trọng', Icon: Star },
  { id: 'inbox', label: 'Hộp thư', Icon: Inbox },
  { id: 'all', label: 'Tất cả', Icon: ListIcon },
  { id: 'done', label: 'Đã xong', Icon: CheckCheck },
]
type Sort = 'due' | 'manual'
const QUICK_ID = 'tasks-quick-add'
const SEARCH_ID = 'tasks-search'

export default function TasksPage({ list: routeList }: { list?: string }) {
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const pages = usePages()
  const [layout, setLayout] = useState<'list' | 'board'>(() => (localStorage.getItem('fn:tasks-layout') === 'board' ? 'board' : 'list'))
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [showDoneToday, setShowDoneToday] = useState(false)
  const [sorts, setSorts] = useState<Record<string, Sort>>(() => readLocal('fn:tasks-sort', {}))

  const sortedLists = useMemo(() => (lists ?? []).slice().sort((a, b) => a.order - b.order), [lists])
  const view: View | null = routeList && VIEWS.some((v) => v.id === routeList) ? (routeList as View) : routeList ? null : 'today'
  const currentList = view ? undefined : sortedLists.find((l) => l.id === routeList)
  useEffect(() => {
    setTag(null)
    setSelected(null)
  }, [routeList])

  const pomos = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions ?? []) if (s.taskId && s.result === 'grown') m.set(s.taskId, (m.get(s.taskId) ?? 0) + 1)
    return m
  }, [sessions])
  const pageById = useMemo(() => new Map((pages ?? []).filter((p) => !p.trashed).map((p) => [p.id, p])), [pages])
  const listById = useMemo(() => new Map(sortedLists.map((l) => [l.id, l])), [sortedLists])
  const tags = useMemo(() => tagCounts(tasks ?? []), [tasks])

  const today = todayKey()
  const in7 = dayKey(addDays(Date.now(), 6))
  const sortKey = tag ? `tag:${tag}` : (currentList?.id ?? view ?? 'today')
  const canManual = !tag && (view === 'inbox' || view === 'all' || !!currentList)
  const sort: Sort = canManual ? (sorts[sortKey] ?? (view === 'all' ? 'due' : 'manual')) : 'due'
  const setSort = (s: Sort) => {
    const next = { ...sorts, [sortKey]: s }
    setSorts(next)
    writeLocal('fn:tasks-sort', next)
  }

  /* ---------- Nhóm việc cần hiện ---------- */
  const groups = useMemo<Group[]>(() => {
    const all = tasks ?? []
    const open = all.filter((t) => t.status !== 'done')
    const q = query.trim()
    if (q) {
      const hit = all.filter((t) => matchTask(t, q))
      return [
        { key: 'open', label: 'Chưa xong', items: hit.filter((t) => t.status !== 'done').sort(byDue) },
        { key: 'done', label: 'Đã xong', items: hit.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 30) },
      ].filter((g) => g.items.length)
    }
    if (layout === 'board') {
      const base = tag
        ? all.filter((t) => t.tags?.some((x) => x.toLowerCase() === tag.toLowerCase()))
        : currentList
          ? all.filter((t) => t.listId === currentList.id)
          : view === 'today'
            ? all.filter((t) => (t.due && t.due <= today) || (t.status === 'done' && t.doneAt && dayKey(t.doneAt) === today))
            : view === 'upcoming'
              ? all.filter((t) => t.due && t.due <= in7)
              : view === 'important'
                ? all.filter((t) => t.priority === 3)
                : view === 'inbox'
                  ? all.filter((t) => !t.listId)
                  : all
      return COLS.map((c) => ({
        key: c.id,
        label: c.label,
        items: base
          .filter((t) => t.status === c.id && (c.id !== 'done' || isRecentDone(t)))
          .sort(c.id === 'done' ? (a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0) : byOrder)
          .slice(0, 100),
      }))
    }
    if (tag) return dueGroups(open.filter((t) => t.tags?.some((x) => x.toLowerCase() === tag.toLowerCase())), today, dayLabel)
    if (currentList || view === 'inbox' || view === 'all') {
      const base = currentList ? all.filter((t) => t.listId === currentList.id) : view === 'inbox' ? all.filter((t) => !t.listId) : all
      const items = base.filter((t) => t.status !== 'done' || (currentList && isRecentDone(t)))
      if (sort === 'manual') return [{ key: 'manual', label: '', items: items.sort(byOrder) }]
      return dueGroups(items, today, dayLabel)
    }
    if (view === 'today') {
      const overdue = open.filter((t) => t.due && t.due < today).sort(byDue)
      const todays = open.filter((t) => t.due === today).sort(byOrderInDay)
      const out: Group[] = []
      if (overdue.length) out.push({ key: 'overdue', label: 'Quá hạn', items: overdue })
      out.push({ key: today, label: overdue.length ? 'Hôm nay' : '', items: todays, due: today })
      return out
    }
    if (view === 'upcoming') return upcomingGroups(all, today, 7, dayLabel)
    if (view === 'important') return dueGroups(open.filter((t) => t.priority === 3), today, dayLabel)
    // Đã xong: nhóm theo ngày hoàn thành
    const done = all.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    const m = new Map<string, Task[]>()
    for (const t of done.slice(0, 300)) {
      const k = t.doneAt ? dayKey(t.doneAt) : 'none'
      m.set(k, [...(m.get(k) ?? []), t])
    }
    return [...m.entries()].map(([k, items]) => ({ key: k, label: k === 'none' ? 'Trước đây' : dayLabel(k), items }))
  }, [tasks, view, currentList, layout, today, in7, tag, query, sort])

  const doneToday = useMemo(
    () => (view === 'today' && !query ? (tasks ?? []).filter((t) => t.status === 'done' && t.doneAt && dayKey(t.doneAt) === today).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)) : []),
    [tasks, view, today, query],
  )
  const flat = useMemo(() => groups.flatMap((g) => g.items).concat(showDoneToday ? doneToday : []), [groups, doneToday, showDoneToday])

  const counts = useMemo(() => {
    const open = (tasks ?? []).filter((t) => t.status !== 'done')
    return {
      today: open.filter((t) => t.due && t.due <= today).length,
      upcoming: open.filter((t) => t.due && t.due > today && t.due <= in7).length,
      important: open.filter((t) => t.priority === 3).length,
      inbox: open.filter((t) => !t.listId).length,
      all: open.length,
      done: 0,
      list: (id: string) => open.filter((t) => t.listId === id).length,
    }
  }, [tasks, today, in7])

  /* ---------- Kéo thả ---------- */
  const onDrop = useCallback(
    async (id: string, at: DropAt) => {
      const t = tasks?.find((x) => x.id === id)
      const g = groups.find((x) => x.key === at.group)
      if (!t || !g) return
      if (layout === 'board') {
        const status = at.group as TaskStatus
        const order = orderForDrop(g.items, id, at.beforeId)
        if (status === t.status && order === null) return
        await patchItem('task', id, { status, ...(order !== null ? { order } : {}), doneAt: status === 'done' ? (t.doneAt ?? Date.now()) : null })
        return
      }
      const order = orderForDrop(g.items, id, at.beforeId)
      const due = g.due
      const changeDue = due !== undefined && due !== (t.due ?? null)
      if (!changeDue && order === null) return
      await patchItem('task', id, { ...(order !== null ? { order } : {}), ...(changeDue ? { due, ...(due ? {} : { dueTime: null }) } : {}) })
      if (changeDue)
        toast(due ? `Dời “${t.title}” sang ${dayPhrase(due)}.` : `Bỏ hạn “${t.title}”.`, {
          label: 'Hoàn tác',
          run: () => patchItem('task', id, { due: t.due ?? null, dueTime: t.dueTime ?? null, order: t.order }),
        })
    },
    [tasks, groups, layout],
  )
  const { dragId, over, onPointerDown } = useSortable(onDrop)
  const drag = useMemo(() => ({ onPointerDown }), [onPointerDown])
  const draggable = view !== 'done' && !query

  /* ---------- Phím tắt ---------- */
  const opened = openId ? (tasks?.find((t) => t.id === openId) ?? null) : null
  const state = useRef({ flat, selected, opened })
  state.current = { flat, selected, opened }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) {
        if (e.key === 'Escape' && el.id === SEARCH_ID) {
          setQuery('')
          el.blur()
        }
        return
      }
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      const { flat, selected, opened } = state.current
      if (opened) return
      const idx = flat.findIndex((t) => t.id === selected)
      const cur = idx >= 0 ? flat[idx] : null
      const move = (d: number) => {
        const next = flat[Math.max(0, Math.min(flat.length - 1, (idx < 0 ? (d > 0 ? -1 : flat.length) : idx) + d))]
        if (!next) return
        setSelected(next.id)
        document.querySelector(`[data-task-row="${next.id}"]`)?.scrollIntoView({ block: 'nearest' })
      }
      const k = e.key
      let handled = true
      if (k === 'n' || k === 'q') document.getElementById(QUICK_ID)?.focus()
      else if (k === '/') document.getElementById(SEARCH_ID)?.focus()
      else if (k === 'j' || k === 'ArrowDown') move(1)
      else if (k === 'k' || k === 'ArrowUp') move(-1)
      else if (k === 'Escape') setSelected(null)
      else if (!cur) handled = false
      else if (k === 'Enter' || k === 'e') setOpenId(cur.id)
      else if (k === 'x' || k === ' ') toggleTask(cur)
      else if (k === 't') patchItem('task', cur.id, { due: todayKey() })
      else if (k === 'm') patchItem('task', cur.id, { due: dayKey(addDays(Date.now(), 1)) })
      else if (k === 'f') focusOnTask(cur)
      else if (k === '1' || k === '2' || k === '3' || k === '0') patchItem('task', cur.id, { priority: (k === '0' ? 0 : 4 - Number(k)) as Task['priority'] })
      else if (k === 'Delete' || k === 'Backspace') {
        move(1)
        deleteTask(cur)
      } else handled = false
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setL = (l: 'list' | 'board') => {
    setLayout(l)
    localStorage.setItem('fn:tasks-layout', l)
  }

  const title = query ? 'Kết quả tìm' : tag ? `#${tag}` : (currentList?.name ?? VIEWS.find((v) => v.id === view)?.label ?? 'Việc cần làm')
  const defaults: Partial<Task> = {
    due: view === 'today' || view === 'upcoming' ? today : null,
    priority: view === 'important' ? 3 : 0,
    listId: currentList?.id ?? null,
    tags: tag ? [tag] : undefined,
  }
  const overdue = groups.find((g) => g.key === 'overdue')
  const total = groups.reduce((n, g) => n + g.items.length, 0)

  const rescheduleOverdue = async () => {
    if (!overdue) return
    const items = overdue.items
    await Promise.all(items.map((t) => patchItem('task', t.id, { due: today })))
    toast(`Đã dời ${items.length} việc sang hôm nay.`, { label: 'Hoàn tác', run: () => items.forEach((t) => patchItem('task', t.id, { due: t.due ?? null })) })
  }

  const row = (t: Task, g?: Group) => (
    <TaskRow
      key={t.id}
      t={t}
      list={t.listId && !currentList ? listById.get(t.listId) : undefined}
      page={t.pageId ? pageById.get(t.pageId) : null}
      pomos={pomos.get(t.id)}
      onOpen={(x) => {
        setSelected(x.id)
        setOpenId(x.id)
      }}
      selected={selected === t.id}
      drag={draggable && g ? (dragId === t.id ? { ...drag, dragging: true } : drag) : undefined}
      lists={sortedLists}
      onTag={setTag}
    />
  )

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="text-sm font-medium max-sm:sr-only">Việc cần làm</h1>
        <label className="group/search relative ml-auto flex h-8 min-w-0 items-center rounded-lg bg-muted/70 px-2 focus-within:ring-2 focus-within:ring-ring/40 sm:w-56">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            id={SEARCH_ID}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm việc…"
            className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground/70"
            aria-label="Tìm việc"
          />
          {query ? (
            <button onClick={() => setQuery('')} className="grid size-5 place-items-center rounded text-muted-foreground hover:text-foreground" aria-label="Xoá ô tìm">
              <X className="size-3.5" />
            </button>
          ) : (
            <Kbd className="max-md:hidden">/</Kbd>
          )}
        </label>
        <div className="inline-flex shrink-0 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Kiểu hiển thị">
          {(
            [
              ['list', ListIcon, 'Danh sách'],
              ['board', Columns3, 'Bảng'],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={layout === id}
              onClick={() => setL(id)}
              className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors', layout === id ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground')}
              title={label}
            >
              <Icon className="size-3.5" /> <span className="max-sm:hidden">{label}</span>
            </button>
          ))}
        </div>
        <ShortcutHelp />
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ---------- Cột chọn danh sách ---------- */}
        <nav aria-label="Danh sách việc" className="thin-scroll hidden w-56 shrink-0 overflow-y-auto border-r px-2 py-3 md:block">
          {VIEWS.map(({ id, label, Icon }) => (
            <RailItem
              key={id}
              active={view === id && !tag && !query}
              onClick={() => {
                setTag(null)
                setQuery('')
                goTasks(id === 'today' ? undefined : id)
              }}
              icon={<Icon className="size-4" />}
              count={counts[id] || undefined}
            >
              {label}
            </RailItem>
          ))}
          <div className="mt-4 flex h-7 items-center justify-between px-2 text-xs font-medium text-muted-foreground">
            Danh sách của tôi
            <button onClick={() => setCreating(true)} className="grid size-5 place-items-center rounded hover:bg-accent hover:text-foreground" aria-label="Thêm danh sách">
              <Plus className="size-3.5" />
            </button>
          </div>
          {sortedLists.map((l) => (
            <ListRailItem key={l.id} l={l} active={currentList?.id === l.id && !tag && !query} count={counts.list(l.id)} />
          ))}
          {creating ? (
            <NameInput
              onDone={(v) => {
                setCreating(false)
                if (v) newList(v, sortedLists.length)
              }}
            />
          ) : (
            !sortedLists.length && (
              <button onClick={() => setCreating(true)} className="w-full rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent">
                + Tạo danh sách (vd: Toán, Đồ án…)
              </button>
            )
          )}
          {!!tags.length && (
            <>
              <div className="mt-4 flex h-7 items-center px-2 text-xs font-medium text-muted-foreground">Nhãn</div>
              {tags.slice(0, 20).map(({ tag: x, count }) => (
                <RailItem key={x} active={tag?.toLowerCase() === x.toLowerCase()} onClick={() => setTag(x)} icon={<Hash className="size-3.5" />} count={count}>
                  {x}
                </RailItem>
              ))}
            </>
          )}
        </nav>

        <div data-drag-scroll className="thin-scroll min-w-0 flex-1 overflow-auto">
          {/* Danh sách dạng chip trên màn hình hẹp */}
          <div className="thin-scroll flex gap-1.5 overflow-x-auto px-4 pt-3 md:hidden">
            {VIEWS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => {
                  setTag(null)
                  goTasks(id === 'today' ? undefined : id)
                }}
                className={cn('h-8 shrink-0 rounded-full border px-3 text-sm', view === id && !tag ? 'border-ink bg-ink-soft text-ink' : '')}
              >
                {label}
                {!!counts[id] && <span className="ml-1 text-xs text-muted-foreground tabular-nums">{counts[id]}</span>}
              </button>
            ))}
            {sortedLists.map((l) => (
              <button key={l.id} onClick={() => goTasks(l.id)} className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm', currentList?.id === l.id && !tag ? 'border-ink bg-ink-soft text-ink' : '')}>
                <span className="size-2 rounded-full" style={{ background: l.color }} />
                {l.name}
              </button>
            ))}
            {tags.slice(0, 12).map(({ tag: x }) => (
              <button key={x} onClick={() => setTag(x)} className={cn('h-8 shrink-0 rounded-full border px-3 text-sm', tag?.toLowerCase() === x.toLowerCase() ? 'border-ink bg-ink-soft text-ink' : 'text-muted-foreground')}>
                #{x}
              </button>
            ))}
          </div>

          <div className={cn('mx-auto px-4 pt-6 pb-24 sm:px-8', layout === 'list' ? 'max-w-3xl' : 'max-w-6xl')}>
            <div className="flex items-center gap-3">
              <h2 className="min-w-0 truncate font-heading text-2xl font-semibold tracking-tight">{title}</h2>
              {view === 'today' && !tag && !query && (
                <span className="truncate text-sm text-muted-foreground first-letter:uppercase max-sm:hidden">{new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              )}
              {tag && (
                <button onClick={() => setTag(null)} className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs text-muted-foreground hover:bg-accent">
                  <X className="size-3" /> Bỏ lọc
                </button>
              )}
              {canManual && layout === 'list' && !query && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground">
                      <ArrowDownUp /> {sort === 'manual' ? 'Thủ công' : 'Theo hạn'}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setSort('manual')}>Thủ công (kéo để sắp xếp)</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSort('due')}>Theo hạn</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>

            {view !== 'done' && !query && <QuickAdd defaults={defaults} lists={sortedLists} inputId={QUICK_ID} />}

            {tasks === undefined ? null : layout === 'board' ? (
              <Board groups={groups} render={row} over={over} />
            ) : total || doneToday.length ? (
              <div className="space-y-5">
                {groups.map((g) => {
                  const isOver = over?.group === g.key
                  const canDrop = draggable && (g.due !== undefined || g.key === 'manual' || g.items.length > 0)
                  return (
                    <section
                      key={g.key}
                      data-drop-group={canDrop ? g.key : undefined}
                      className={cn('planner-in rounded-2xl transition-colors', isOver && dragId && 'bg-ink-soft/60')}
                    >
                      {g.label && (
                        <h3
                          className={cn(
                            'mb-1 flex min-h-7 items-center gap-2 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase',
                            g.key === 'overdue' && 'text-red-600 dark:text-red-400',
                            g.key === today && 'text-ink',
                          )}
                        >
                          {g.label}
                          {g.due && g.due !== today && !/\d/.test(g.label) && <span className="font-normal normal-case">{shortDate(g.due)}</span>}
                          <span className="font-normal">{g.items.length || ''}</span>
                          {g.key === 'overdue' && view === 'today' && (
                            <button onClick={rescheduleOverdue} className="ml-auto rounded-md px-2 py-0.5 font-medium tracking-normal text-ink normal-case hover:bg-ink-soft">
                              Dời sang hôm nay
                            </button>
                          )}
                        </h3>
                      )}
                      <div className="-mx-1">
                        {g.items.map((t) => (
                          <div key={t.id}>
                            {isOver && over?.beforeId === t.id && dragId !== t.id && <DropLine />}
                            {row(t, g)}
                          </div>
                        ))}
                        {isOver && over?.beforeId === null && <DropLine />}
                        {!g.items.length && g.due !== undefined && (
                          <p className={cn('mx-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground/80', view === 'today' && 'border-transparent py-4 text-center text-sm')}>
                            {view === 'today' ? 'Không còn việc nào cho hôm nay.' : 'Kéo việc vào đây để dời sang ngày này'}
                          </p>
                        )}
                      </div>
                    </section>
                  )
                })}
                {!!doneToday.length && (
                  <section>
                    <button onClick={() => setShowDoneToday((s) => !s)} className="mb-1 flex items-center gap-1.5 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase hover:text-foreground" aria-expanded={showDoneToday}>
                      <ChevronRight className={cn('size-3.5 transition-transform', showDoneToday && 'rotate-90')} />
                      Đã xong hôm nay <span className="font-normal">{doneToday.length}</span>
                    </button>
                    {showDoneToday && <div className="planner-in -mx-1">{doneToday.map((t) => row(t))}</div>}
                  </section>
                )}
              </div>
            ) : (
              <EmptyState view={query ? 'search' : tag ? 'tag' : view} />
            )}
          </div>
        </div>
      </div>
      {opened && <TaskDialog key={opened.id} task={opened} lists={sortedLists} pomos={pomos.get(opened.id)} onClose={() => setOpenId(null)} />}
    </div>
  )
}

const DropLine = () => <div className="pointer-events-none mx-3 my-0.5 h-0.5 rounded-full bg-ink" />
const shortDate = (k: string) => {
  const [, m, d] = k.split('-').map(Number)
  return `${d}/${m}`
}
const isRecentDone = (t: Task) => !!t.doneAt && Date.now() - t.doneAt < 86_400_000

async function newList(name: string, n: number) {
  const id = await putItem('tasklist', { name, color: LIST_COLORS[n % LIST_COLORS.length], order: Date.now() })
  goTasks(id)
}

function ShortcutHelp() {
  const keys: [string, string][] = [
    ['N', 'Thêm việc'],
    ['/', 'Tìm việc'],
    ['J / K', 'Xuống / lên'],
    ['Enter', 'Mở chi tiết'],
    ['X', 'Xong / chưa xong'],
    ['T / M', 'Hạn hôm nay / ngày mai'],
    ['1 2 3 0', 'Ưu tiên cao → không'],
    ['F', 'Tập trung'],
    ['Del', 'Xoá'],
  ]
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground max-md:hidden" aria-label="Phím tắt">
          <Keyboard />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Phím tắt</div>
        <dl className="space-y-1.5 text-sm">
          {keys.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3">
              <dt>{v}</dt>
              <dd className="flex gap-1">
                {k.split(' / ').map((x) => (
                  <Kbd key={x}>{x}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2.5 text-[11px] text-muted-foreground">Kéo việc để sắp xếp hoặc dời ngày. Trên điện thoại: nhấn giữ rồi kéo.</p>
      </PopoverContent>
    </Popover>
  )
}

/** Ô nhập tên ngay trong cột (tạo mới / đổi tên) */
function NameInput({ initial = '', onDone }: { initial?: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial)
  return (
    <input
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => onDone(v.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(v.trim() || null)
        if (e.key === 'Escape') onDone(null)
      }}
      placeholder="Tên danh sách"
      className="h-8 w-full rounded-md border border-ink/40 bg-background px-2 text-sm ring-2 ring-ring/30 outline-none"
    />
  )
}

function RailItem({ active, onClick, icon, count, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; count?: number; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn('flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm transition-colors', active ? 'bg-accent font-medium text-foreground' : 'text-foreground/80 hover:bg-accent/60')}
    >
      <span className={cn('text-muted-foreground', active && 'text-ink')}>{icon}</span>
      <span className="truncate">{children}</span>
      {!!count && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
    </button>
  )
}

function ListRailItem({ l, active, count }: { l: TaskList; active: boolean; count: number }) {
  const [renaming, setRenaming] = useState(false)
  if (renaming)
    return (
      <NameInput
        initial={l.name}
        onDone={(v) => {
          setRenaming(false)
          if (v && v !== l.name) patchItem('tasklist', l.id, { name: v })
        }}
      />
    )
  return (
    <div className="group/list relative">
      <RailItem active={active} onClick={() => goTasks(l.id)} icon={<span className="block size-2.5 rounded-full" style={{ background: l.color }} />} count={count || undefined}>
        {l.name}
      </RailItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="absolute top-1.5 right-1 grid size-5 place-items-center rounded bg-sidebar opacity-0 group-hover/list:opacity-100 hover:bg-accent data-[state=open]:opacity-100" aria-label="Thao tác danh sách">
            <MoreHorizontal className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuItem onSelect={() => setTimeout(() => setRenaming(true), 0)}>
            <Pencil /> Đổi tên
          </DropdownMenuItem>
          <div className="flex flex-wrap gap-1.5 px-2 py-1.5">
            {LIST_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => patchItem('tasklist', l.id, { color: c })}
                className={cn('size-5 rounded-full ring-offset-2 ring-offset-popover', l.color === c && 'ring-2 ring-ring')}
                style={{ background: c }}
                aria-label={`Màu ${c}`}
              />
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={async () => {
              await removeItem(l.id)
              goTasks()
              toast(`Đã xoá danh sách “${l.name}”. Các việc trong đó chuyển về Hộp thư.`, { label: 'Hoàn tác', run: () => restoreItem('tasklist', l) })
            }}
          >
            <Trash2 /> Xoá danh sách
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/* ---------- Gõ nhanh: “Ôn chương 3 mai 9h #toan !1” ---------- */

export function QuickAdd({ defaults, lists, className, autoFocus, inputId }: { defaults: Partial<Task>; lists: TaskList[]; className?: string; autoFocus?: boolean; inputId?: string }) {
  const [v, setV] = useState('')
  const parsed = useMemo(() => parseQuick(v), [v])
  const submit = () => {
    if (!parsed.title) return
    // Xoá ô ngay để gõ tiếp việc sau không bị mất chữ
    setV('')
    createTaskFrom(parsed, defaults, lists).catch(() => {
      setV(v)
      toast('Chưa thêm được việc, thử lại nhé.')
    })
  }
  const hasMeta = parsed.due || parsed.dueTime || parsed.priority !== undefined || parsed.tags.length || parsed.listName || parsed.repeat || parsed.minutes
  return (
    <div className={cn('mt-4 mb-3', className)}>
      <div className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2 shadow-card transition-shadow focus-within:shadow-pop focus-within:ring-2 focus-within:ring-ring/40">
        <Plus className="size-[18px] shrink-0 text-ink" />
        <input
          id={inputId}
          autoFocus={autoFocus}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
            if (e.key === 'Escape') {
              if (v) setV('')
              else (e.target as HTMLInputElement).blur()
            }
          }}
          enterKeyHint="done"
          placeholder="Thêm việc… vd: Ôn chương 3 mai 9h #toan !1"
          className="h-7 min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground/70"
          aria-label="Thêm việc mới"
        />
        {v && (
          <Button size="xs" onClick={submit}>
            Thêm
          </Button>
        )}
      </div>
      {v && hasMeta && (
        <div className="planner-in mt-1.5 flex flex-wrap gap-1.5 px-1 text-[11.5px] text-muted-foreground">
          {parsed.due && (
            <span className="inline-flex items-center gap-1 rounded-md bg-ink-soft px-1.5 py-0.5 text-ink">
              <CalendarDays className="size-3" />
              {dayLabel(parsed.due)}
              {parsed.dueTime && ` ${parsed.dueTime}`}
            </span>
          )}
          {parsed.repeat && (
            <span className="inline-flex items-center gap-1 rounded-md bg-ink-soft px-1.5 py-0.5 text-ink">
              <RepeatIcon className="size-3" /> {repeatLabel(parsed.repeat)}
            </span>
          )}
          {parsed.minutes && (
            <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5">
              <Hourglass className="size-3" /> {fmtMinutes(parsed.minutes)}
            </span>
          )}
          {parsed.priority !== undefined && <span className="rounded-md bg-muted px-1.5 py-0.5">Ưu tiên {['không', 'thấp', 'vừa', 'cao'][parsed.priority]}</span>}
          {parsed.tags.map((t) => (
            <span key={t} className="rounded-md bg-muted px-1.5 py-0.5">
              #{t}
            </span>
          ))}
          {parsed.listName && <span className="rounded-md bg-muted px-1.5 py-0.5">Danh sách: {parsed.listName}</span>}
        </div>
      )}
    </div>
  )
}

/* ---------- Bảng: kéo thẻ giữa các cột (chuột + cảm ứng) ---------- */

const COLS: { id: TaskStatus; label: string; tone: string }[] = [
  { id: 'todo', label: 'Cần làm', tone: 'bg-muted-foreground/50' },
  { id: 'doing', label: 'Đang làm', tone: 'bg-emerald-500' },
  { id: 'done', label: 'Xong', tone: 'bg-ink' },
]

function Board({ groups, render, over }: { groups: Group[]; render: (t: Task, g: Group) => React.ReactNode; over: DropAt | null }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {groups.map((g) => {
        const c = COLS.find((x) => x.id === g.key)!
        const isOver = over?.group === g.key
        return (
          <section
            key={g.key}
            data-drop-group={g.key}
            className={cn('flex min-h-40 flex-col rounded-2xl border bg-muted/35 p-2 transition-colors', isOver && 'border-ink/50 bg-ink-soft')}
          >
            <h3 className="flex items-center gap-2 px-2 pt-1 pb-2 text-sm font-medium">
              <span className={cn('size-2 rounded-full', c.tone)} />
              {c.label}
              <span className="text-xs font-normal text-muted-foreground">{g.items.length}</span>
            </h3>
            <div className="space-y-1.5">
              {g.items.map((t) => (
                <div key={t.id}>
                  {isOver && over?.beforeId === t.id && <DropLine />}
                  <div className="rounded-xl border bg-card shadow-card transition-shadow hover:shadow-pop">{render(t, g)}</div>
                </div>
              ))}
              {isOver && over?.beforeId === null && <DropLine />}
              {!g.items.length && <p className="px-2 py-6 text-center text-xs text-muted-foreground">Kéo thẻ vào đây</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function EmptyState({ view }: { view: View | 'search' | 'tag' | null }) {
  const msg =
    view === 'today'
      ? ['Hôm nay đã gọn gàng', 'Thêm việc ở ô trên — gõ “mai”, “9h”, “#môn”, “!1” hay “mỗi T2” để đặt hạn, giờ, nhãn, ưu tiên và lặp lại.']
      : view === 'upcoming'
        ? ['Chưa có gì sắp tới', 'Việc có hạn trong tuần tới sẽ hiện ở đây, chia theo từng ngày.']
        : view === 'done'
          ? ['Chưa xong việc nào', 'Tích vào vòng tròn bên trái mỗi việc khi làm xong.']
          : view === 'search'
            ? ['Không tìm thấy việc nào', 'Thử từ khoá khác — tìm cả trong ghi chú, nhãn và việc con.']
            : ['Không có việc nào ở đây', 'Thêm việc mới ở ô phía trên.']
  const Icon = view === 'search' ? Search : view === 'upcoming' ? CalendarRange : CheckCheck
  return (
    <div className="planner-in mt-12 flex flex-col items-center text-center">
      <div className="relative grid size-16 place-items-center rounded-2xl bg-ink-soft">
        <Icon className="size-7 text-ink" />
        <span className="absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-full border bg-card shadow-card">
          <Sun className="size-3 text-muted-foreground" />
        </span>
      </div>
      <h3 className="mt-4 font-medium">{msg[0]}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{msg[1]}</p>
    </div>
  )
}
