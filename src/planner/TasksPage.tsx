import { useMemo, useRef, useState, type DragEvent } from 'react'
import {
  CalendarDays,
  CalendarRange,
  CheckCheck,
  Columns3,
  Inbox,
  List as ListIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Sun,
  Trash2,
} from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { goTasks, toast, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  addDays,
  dayKey,
  dayLabel,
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
import { createTaskFrom, TaskDialog, TaskRow } from './shared'

type View = 'today' | 'upcoming' | 'all' | 'important' | 'done' | 'inbox'
const VIEWS: { id: View; label: string; Icon: typeof Sun }[] = [
  { id: 'today', label: 'Hôm nay', Icon: Sun },
  { id: 'upcoming', label: '7 ngày tới', Icon: CalendarRange },
  { id: 'important', label: 'Quan trọng', Icon: Star },
  { id: 'inbox', label: 'Hộp thư', Icon: Inbox },
  { id: 'all', label: 'Tất cả', Icon: ListIcon },
  { id: 'done', label: 'Đã xong', Icon: CheckCheck },
]

export default function TasksPage({ list: routeList }: { list?: string }) {
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const pages = usePages()
  const [layout, setLayout] = useState<'list' | 'board'>(() => (localStorage.getItem('fn:tasks-layout') as 'list' | 'board') || 'list')
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const sortedLists = useMemo(() => (lists ?? []).slice().sort((a, b) => a.order - b.order), [lists])
  const view: View | null = routeList && VIEWS.some((v) => v.id === routeList) ? (routeList as View) : routeList ? null : 'today'
  const currentList = view ? undefined : sortedLists.find((l) => l.id === routeList)

  const pomos = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions ?? []) if (s.taskId && s.result === 'grown') m.set(s.taskId, (m.get(s.taskId) ?? 0) + 1)
    return m
  }, [sessions])
  const pageById = useMemo(() => new Map((pages ?? []).filter((p) => !p.trashed).map((p) => [p.id, p])), [pages])
  const listById = useMemo(() => new Map(sortedLists.map((l) => [l.id, l])), [sortedLists])

  const today = todayKey()
  const in7 = dayKey(addDays(Date.now(), 7))
  const filtered = useMemo(() => {
    const all = tasks ?? []
    const open = all.filter((t) => t.status !== 'done')
    let out: Task[]
    if (currentList) out = all.filter((t) => t.listId === currentList.id && (layout === 'board' || t.status !== 'done' || isRecentDone(t)))
    else if (view === 'today') out = open.filter((t) => t.due && t.due <= today).concat(all.filter((t) => t.status === 'done' && t.doneAt && dayKey(t.doneAt) === today))
    else if (view === 'upcoming') out = open.filter((t) => t.due && t.due <= in7)
    else if (view === 'important') out = open.filter((t) => t.priority === 3)
    else if (view === 'inbox') out = open.filter((t) => !t.listId)
    else if (view === 'done') out = all.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    else out = layout === 'board' ? all : open
    if (view !== 'done') out.sort(byDue)
    return out
  }, [tasks, view, currentList, layout, today, in7])

  const counts = useMemo(() => {
    const open = (tasks ?? []).filter((t) => t.status !== 'done')
    return {
      today: open.filter((t) => t.due && t.due <= today).length,
      upcoming: open.filter((t) => t.due && t.due <= in7).length,
      important: open.filter((t) => t.priority === 3).length,
      inbox: open.filter((t) => !t.listId).length,
      all: open.length,
      done: 0,
      list: (id: string) => open.filter((t) => t.listId === id).length,
    }
  }, [tasks, today, in7])

  const setL = (l: 'list' | 'board') => {
    setLayout(l)
    localStorage.setItem('fn:tasks-layout', l)
  }

  const title = currentList?.name ?? VIEWS.find((v) => v.id === view)?.label ?? 'Việc cần làm'
  const opened = openId ? tasks?.find((t) => t.id === openId) ?? null : null
  const defaults: Partial<Task> = {
    due: view === 'today' ? today : null,
    priority: view === 'important' ? 3 : 0,
    listId: currentList?.id ?? null,
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="text-sm font-medium">Việc cần làm</h1>
        <div className="ml-auto inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Kiểu hiển thị">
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
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ---------- Cột chọn danh sách ---------- */}
        <nav aria-label="Danh sách việc" className="thin-scroll hidden w-56 shrink-0 overflow-y-auto border-r px-2 py-3 md:block">
          {VIEWS.map(({ id, label, Icon }) => (
            <RailItem key={id} active={view === id} onClick={() => goTasks(id === 'today' ? undefined : id)} icon={<Icon className="size-4" />} count={counts[id] || undefined}>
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
            <ListRailItem key={l.id} l={l} active={currentList?.id === l.id} count={counts.list(l.id)} />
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
        </nav>

        <div className="thin-scroll min-w-0 flex-1 overflow-auto">
          {/* Danh sách dạng chip trên màn hình hẹp */}
          <div className="thin-scroll flex gap-1.5 overflow-x-auto px-4 pt-3 md:hidden">
            {VIEWS.map(({ id, label }) => (
              <button key={id} onClick={() => goTasks(id === 'today' ? undefined : id)} className={cn('h-8 shrink-0 rounded-full border px-3 text-sm', view === id ? 'border-ink bg-ink-soft text-ink' : '')}>
                {label}
              </button>
            ))}
            {sortedLists.map((l) => (
              <button key={l.id} onClick={() => goTasks(l.id)} className={cn('h-8 shrink-0 rounded-full border px-3 text-sm', currentList?.id === l.id ? 'border-ink bg-ink-soft text-ink' : '')}>
                {l.name}
              </button>
            ))}
          </div>

          <div className={cn('mx-auto px-4 pt-6 pb-24 sm:px-8', layout === 'list' ? 'max-w-3xl' : 'max-w-6xl')}>
            <div className="flex items-baseline gap-3">
              <h2 className="font-heading text-2xl font-semibold tracking-tight">{title}</h2>
              {view === 'today' && <span className="text-sm text-muted-foreground">{new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
            </div>

            {view !== 'done' && <QuickAdd defaults={defaults} lists={sortedLists} />}

            {tasks === undefined ? null : layout === 'board' ? (
              <Board tasks={filtered} lists={listById} pages={pageById} pomos={pomos} onOpen={(t) => setOpenId(t.id)} />
            ) : filtered.length ? (
              <Grouped tasks={filtered} view={view} lists={currentList ? undefined : listById} pages={pageById} pomos={pomos} onOpen={(t) => setOpenId(t.id)} />
            ) : (
              <EmptyState view={view} />
            )}
          </div>
        </div>
      </div>
      {opened && <TaskDialog key={opened.id} task={opened} lists={sortedLists} pomos={pomos.get(opened.id)} onClose={() => setOpenId(null)} />}
    </div>
  )
}

const isRecentDone = (t: Task) => !!t.doneAt && Date.now() - t.doneAt < 86_400_000
const PRIO_ORDER = (t: Task) => -t.priority
function byDue(a: Task, b: Task) {
  if (a.status === 'done' !== (b.status === 'done')) return a.status === 'done' ? 1 : -1
  const da = a.due ? a.due + (a.dueTime ?? '99') : '9999'
  const db_ = b.due ? b.due + (b.dueTime ?? '99') : '9999'
  return da.localeCompare(db_) || PRIO_ORDER(a) - PRIO_ORDER(b) || a.order - b.order
}

async function newList(name: string, n: number) {
  const id = await putItem('tasklist', { name, color: LIST_COLORS[n % LIST_COLORS.length], order: Date.now() })
  goTasks(id)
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
      className="h-8 w-full rounded-md border border-ink/40 bg-background px-2 text-sm outline-none ring-2 ring-ring/30"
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

export function QuickAdd({ defaults, lists, className, autoFocus }: { defaults: Partial<Task>; lists: TaskList[]; className?: string; autoFocus?: boolean }) {
  const [v, setV] = useState('')
  const ref = useRef<HTMLInputElement>(null)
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
  const hasMeta = parsed.due || parsed.dueTime || parsed.priority !== undefined || parsed.tags.length || parsed.listName
  return (
    <div className={cn('mt-4 mb-3', className)}>
      <div className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2 shadow-card transition-shadow focus-within:shadow-pop focus-within:ring-2 focus-within:ring-ring/40">
        <Plus className="size-[18px] shrink-0 text-ink" />
        <input
          ref={ref}
          autoFocus={autoFocus}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
            if (e.key === 'Escape') setV('')
          }}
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
        <div className="mt-1.5 flex flex-wrap gap-1.5 px-1 text-[11.5px] text-muted-foreground">
          {parsed.due && (
            <span className="inline-flex items-center gap-1 rounded-md bg-ink-soft px-1.5 py-0.5 text-ink">
              <CalendarDays className="size-3" />
              {dayLabel(parsed.due)}
              {parsed.dueTime && ` ${parsed.dueTime}`}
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

/* ---------- Danh sách nhóm theo ngày ---------- */

function Grouped({
  tasks,
  view,
  lists,
  pages,
  pomos,
  onOpen,
}: {
  tasks: Task[]
  view: View | null
  lists?: Map<string, TaskList>
  pages: Map<string, import('@/db').PageMeta>
  pomos: Map<string, number>
  onOpen: (t: Task) => void
}) {
  const today = todayKey()
  const groups = useMemo(() => {
    if (view === 'done' || view === 'today') return [{ key: 'x', label: '', items: tasks }]
    const m = new Map<string, Task[]>()
    for (const t of tasks) {
      const k = t.status === 'done' ? 'done' : !t.due ? 'none' : t.due < today ? 'overdue' : t.due
      m.set(k, [...(m.get(k) ?? []), t])
    }
    const order = (k: string) => (k === 'overdue' ? '0' : k === 'none' ? 'z' : k === 'done' ? 'zz' : k)
    return [...m.entries()]
      .sort((a, b) => order(a[0]).localeCompare(order(b[0])))
      .map(([k, items]) => ({ key: k, label: k === 'overdue' ? 'Quá hạn' : k === 'none' ? 'Chưa có hạn' : k === 'done' ? 'Vừa xong' : dayLabel(k), items }))
  }, [tasks, view, today])

  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.key}>
          {g.label && (
            <h3 className={cn('mb-1 flex items-center gap-2 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase', g.key === 'overdue' && 'text-red-600 dark:text-red-400')}>
              {g.label}
              <span className="font-normal">{g.items.length}</span>
            </h3>
          )}
          <div className="-mx-1">
            {g.items.map((t) => (
              <TaskRow key={t.id} t={t} list={t.listId ? lists?.get(t.listId) : undefined} page={t.pageId ? pages.get(t.pageId) : null} pomos={pomos.get(t.id)} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/* ---------- Bảng: kéo thẻ giữa các cột ---------- */

const COLS: { id: TaskStatus; label: string; tone: string }[] = [
  { id: 'todo', label: 'Cần làm', tone: 'bg-slate-400' },
  { id: 'doing', label: 'Đang làm', tone: 'bg-emerald-500' },
  { id: 'done', label: 'Xong', tone: 'bg-ink' },
]

function Board({
  tasks,
  lists,
  pages,
  pomos,
  onOpen,
}: {
  tasks: Task[]
  lists: Map<string, TaskList>
  pages: Map<string, import('@/db').PageMeta>
  pomos: Map<string, number>
  onOpen: (t: Task) => void
}) {
  const [over, setOver] = useState<TaskStatus | null>(null)
  const dragId = useRef<string | null>(null)
  const drop = async (e: DragEvent, status: TaskStatus) => {
    e.preventDefault()
    setOver(null)
    const id = dragId.current ?? e.dataTransfer.getData('text/plain')
    dragId.current = null
    const t = tasks.find((x) => x.id === id)
    if (!t || t.status === status) return
    await patchItem('task', t.id, { status, doneAt: status === 'done' ? Date.now() : null, order: Date.now() })
  }
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {COLS.map((c) => {
        const items = tasks.filter((t) => t.status === c.id && (c.id !== 'done' || isRecentDone(t) || tasks.length < 60)).slice(0, 100)
        return (
          <section
            key={c.id}
            onDragOver={(e) => {
              e.preventDefault()
              if (over !== c.id) setOver(c.id)
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
            onDrop={(e) => drop(e, c.id)}
            className={cn('flex min-h-40 flex-col rounded-2xl border bg-muted/35 p-2 transition-colors', over === c.id && 'border-ink/50 bg-ink-soft')}
          >
            <h3 className="flex items-center gap-2 px-2 pt-1 pb-2 text-sm font-medium">
              <span className={cn('size-2 rounded-full', c.tone)} />
              {c.label}
              <span className="text-xs font-normal text-muted-foreground">{items.length}</span>
            </h3>
            <div className="space-y-1.5">
              {items.map((t) => (
                <div
                  key={t.id}
                  draggable
                  onDragStart={(e) => {
                    dragId.current = t.id
                    e.dataTransfer.setData('text/plain', t.id)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  className="rounded-xl border bg-card shadow-card transition-shadow hover:shadow-pop active:cursor-grabbing"
                >
                  <TaskRow t={t} list={t.listId ? lists.get(t.listId) : undefined} page={t.pageId ? pages.get(t.pageId) : null} pomos={pomos.get(t.id)} onOpen={onOpen} />
                </div>
              ))}
              {!items.length && <p className="px-2 py-6 text-center text-xs text-muted-foreground">Kéo thẻ vào đây</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function EmptyState({ view }: { view: View | null }) {
  const msg =
    view === 'today'
      ? ['Hôm nay trống trơn ✨', 'Thêm việc ở ô trên — gõ “mai”, “9h”, “#môn” hay “!1” để đặt hạn, giờ, nhãn và mức ưu tiên.']
      : view === 'done'
        ? ['Chưa xong việc nào', 'Tích vào vòng tròn bên trái mỗi việc khi làm xong.']
        : ['Không có việc nào ở đây', 'Thêm việc mới ở ô phía trên.']
  return (
    <div className="mt-10 flex flex-col items-center text-center">
      <div className="grid size-16 place-items-center rounded-2xl bg-ink-soft">
        <CheckCheck className="size-7 text-ink" />
      </div>
      <h3 className="mt-4 font-medium">{msg[0]}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{msg[1]}</p>
    </div>
  )
}
