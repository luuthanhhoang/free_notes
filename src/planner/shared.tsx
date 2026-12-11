import { memo, useMemo, useState } from 'react'
import {
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Check,
  Clock,
  FileText,
  Flag,
  GripVertical,
  Hourglass,
  Link2,
  ListChecks,
  MoreHorizontal,
  Play,
  Plus,
  Repeat as RepeatIcon,
  Sun,
  Sunrise,
  Target,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import { nanoid } from 'nanoid'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type PageMeta } from '@/db'
import { goCalendar, goGoals, normalize, openPage, pageTitle, toast, usePages } from '@/lib/app'
import { toast as sonner } from '@/lib/toast'
import { SHEET, timeWords, WhenPanel, whenLabel } from './WhenPicker'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PageIcon } from '@/components/shell'
import {
  addDays,
  dayKey,
  dayLabel,
  dayPhrase,
  getItems,
  hhmm,
  occurrences,
  pad,
  patchItem,
  PRIORITY,
  putItem,
  removeItem,
  restoreItem,
  startOfWeek,
  todayKey,
  WEEKDAYS,
  type Priority,
  type QuickParse,
  type Subtask,
  type Task,
  type TaskList,
  type TaskRepeat,
} from '@/lib/planner'
import { completeTask, repeatLabel, subtaskProgress } from '@/lib/tasks'
import { REMIND_OFF } from '@/lib/reminders'
import { findFreeSlot, taskMinutes, taskStart, type Span } from '@/lib/schedule'
import { getFocus, startFocus } from '@/focus/store'
import './planner.css'

/* ---------- Chọn trang ghi chú để gắn ---------- */

export function PagePicker({ value, onChange, children }: { value?: string | null; onChange: (id: string | null) => void; children: React.ReactNode }) {
  const pages = usePages()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const list = useMemo(() => {
    const n = normalize(q)
    return (pages ?? [])
      .filter((p) => !p.trashed && p.kind !== 'folder' && (!n || normalize(pageTitle(p)).includes(n)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 30)
  }, [pages, q])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1.5">
        <input aria-label="Tìm trang ghi chú"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm trang hoặc sổ…"
          className="mb-1 h-8 w-full rounded-md bg-muted/60 px-2.5 text-sm outline-none"
        />
        <div className="thin-scroll max-h-64 overflow-y-auto">
          {value && (
            <button
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent"
              onClick={() => {
                onChange(null)
                setOpen(false)
              }}
            >
              <X className="size-4" /> Bỏ gắn trang
            </button>
          )}
          {list.map((p) => (
            <button
              key={p.id}
              className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent', p.id === value && 'bg-ink-soft text-ink')}
              onClick={() => {
                onChange(p.id)
                setOpen(false)
              }}
            >
              <PageIcon meta={p} size={14} />
              <span className="truncate">{pageTitle(p)}</span>
            </button>
          ))}
          {!list.length && <p className="px-2 py-4 text-center text-xs text-muted-foreground">Không có trang nào khớp.</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function PageChip({ page, className }: { page?: PageMeta | null; className?: string }) {
  if (!page) return null
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        openPage(page.id)
      }}
      className={cn('inline-flex max-w-40 items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', className)}
      title="Mở trang ghi chú"
    >
      <PageIcon meta={page} size={11} />
      <span className="truncate">{pageTitle(page)}</span>
    </button>
  )
}

/* ---------- Ô tích hoàn thành ---------- */

export function CheckCircle({ done, priority, onToggle, size = 18 }: { done: boolean; priority: Priority; onToggle: () => void; size?: number }) {
  return (
    <button
      role="checkbox"
      aria-checked={done}
      aria-label={done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      style={{ width: size, height: size }}
      className={cn(
        'group/check relative grid shrink-0 place-items-center rounded-full border-[1.5px] transition-[background,border-color,transform] before:absolute before:-inset-2 active:scale-90',
        done
          ? 'planner-check border-ink bg-ink text-ink-foreground'
          : priority === 3
            ? 'border-red-500 bg-red-500/8'
            : priority === 2
              ? 'border-amber-500 bg-amber-500/8'
              : priority === 1
                ? 'border-sky-500 bg-sky-500/8'
                : 'border-muted-foreground/45 hover:border-ink',
      )}
    >
      <Check className={cn('size-[65%] transition-opacity', done ? 'opacity-100' : 'opacity-0 group-hover/check:opacity-40')} strokeWidth={3} />
    </button>
  )
}

export async function toggleTask(t: Task) {
  if (t.status === 'done') {
    await patchItem('task', t.id, { status: 'todo', doneAt: null })
    return
  }
  const { patch, doneCopy } = completeTask(t, Date.now())
  const copyId = doneCopy ? await putItem('task', doneCopy) : null
  await patchItem('task', t.id, patch)
  const undo = async () => {
    if (copyId) await removeItem(copyId)
    await patchItem('task', t.id, { status: t.status, doneAt: null, due: t.due, subtasks: t.subtasks })
  }
  toast(copyId && patch.due ? `Xong: ${t.title} · lần sau ${dayPhrase(patch.due)}` : `Xong: ${t.title}`, { label: 'Hoàn tác', run: undo })
}

export async function deleteTask(t: Task) {
  await removeItem(t.id)
  toast(`Đã xoá “${t.title}”.`, { label: 'Hoàn tác', run: () => restoreItem('task', t) })
}

export function focusOnTask(t: Task) {
  const running = getFocus().phase === 'focus'
  startFocus({ label: t.title, taskId: t.id, pageId: t.pageId ?? null, goalId: t.goalId ?? null })
  if (t.status === 'todo') patchItem('task', t.id, { status: 'doing' })
  if (!running) toast(`Bắt đầu tập trung: ${t.title}`)
}

/** Đổi hạn, có nút Hoàn tác */
export async function setDue(t: Task, due: string | null, label?: string) {
  if (due === (t.due ?? null)) return
  await patchItem('task', t.id, { due, ...(due ? {} : { dueTime: null }) })
  toast(due ? `Dời “${t.title}” sang ${(label ? label.toLowerCase() : dayPhrase(due))}.` : `Bỏ hạn “${t.title}”.`, {
    label: 'Hoàn tác',
    run: () => patchItem('task', t.id, { due: t.due ?? null, dueTime: t.dueTime ?? null }),
  })
}

/** Xếp việc vào khoảng trống đầu tiên trong 7 ngày tới (tránh lịch học và các việc đã có giờ) */
export async function autoSchedule(t: Task) {
  const now = Date.now()
  const to = addDays(now, 8).getTime()
  const busy: Span[] = []
  for (const e of await getItems('event')) for (const at of occurrences(e, now, to)) busy.push({ start: at, end: at + e.minutes * 60_000 })
  for (const x of await getItems('task')) {
    if (x.id === t.id || x.status === 'done') continue
    const s = taskStart(x)
    if (s !== null && s + taskMinutes(x) * 60_000 > now) busy.push({ start: s, end: s + taskMinutes(x) * 60_000 })
  }
  const minutes = taskMinutes(t)
  // ưu tiên trước hạn: bắt đầu tìm từ bây giờ
  const at = findFreeSlot(busy, now + 5 * 60_000, minutes)
  if (at === null) {
    toast('Không còn khoảng trống nào trong 7 ngày tới.')
    return
  }
  await patchItem('task', t.id, { due: dayKey(at), dueTime: hhmm(at), minutes })
  const undo = { label: 'Hoàn tác', onClick: () => patchItem('task', t.id, { due: t.due ?? null, dueTime: t.dueTime ?? null, minutes: t.minutes ?? null }) }
  const text = `Đã xếp “${t.title}” vào ${dayPhrase(dayKey(at))} ${hhmm(at)} (${fmtMinutes(minutes)}).`
  // Đang ở Lịch thì khối hiện ngay; ở chỗ khác thì cho mở Lịch đúng ngày
  if (location.pathname.startsWith('/calendar')) sonner(text, { action: undo })
  else sonner(text, { action: { label: 'Xem trên lịch', onClick: () => goCalendar(dayKey(at), t.id) }, cancel: undo, duration: 6000 })
}

/** “Hôm nay 9:00”, quá hạn tô đỏ */
export function DueChip({ t }: { t: Task }) {
  if (!t.due) return null
  const overdue = isOverdue(t)
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11.5px]', overdue ? 'font-medium text-red-600 dark:text-red-400' : t.due === todayKey() ? 'text-ink' : 'text-muted-foreground')}>
      <CalendarDays className="size-3" />
      {dayLabel(t.due)}
      {t.dueTime && ` ${t.dueTime}`}
      {t.repeat && <RepeatIcon className="size-3" aria-label={repeatLabel(t.repeat)} />}
    </span>
  )
}

export const isOverdue = (t: Task) =>
  t.status !== 'done' && !!t.due && (t.due < todayKey() || (t.due === todayKey() && !!t.dueTime && t.dueTime < new Date().toTimeString().slice(0, 5)))

/* ---------- Chọn nhanh hạn ---------- */

export function quickDays() {
  const now = new Date()
  const sat = addDays(startOfWeek(now), 5)
  const nextMon = addDays(startOfWeek(now), 7)
  return [
    { k: todayKey(), label: 'Hôm nay', Icon: Sun },
    { k: dayKey(addDays(now, 1)), label: 'Ngày mai', Icon: Sunrise },
    ...(now.getDay() >= 1 && now.getDay() <= 4 ? [{ k: dayKey(sat), label: 'Cuối tuần', Icon: CalendarDays }] : []),
    { k: dayKey(nextMon), label: 'Tuần sau', Icon: CalendarClock },
  ]
}

export function DuePicker({ t, children, align = 'end' }: { t: Task; children: React.ReactNode; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false)
  const pick = (k: string | null, label?: string) => {
    setOpen(false)
    setDue(t, k, label)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-60 p-1.5" onClick={(e) => e.stopPropagation()}>
        {quickDays().map(({ k, label, Icon }) => (
          <button key={k} onClick={() => pick(k, label)} className={cn('flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent', t.due === k && 'text-ink')}>
            <Icon className="size-4 text-muted-foreground" />
            {label}
            <span className="ml-auto text-xs text-muted-foreground">{WEEKDAYS[new Date(k + 'T00:00').getDay()]}</span>
          </button>
        ))}
        <button onClick={() => (setOpen(false), autoSchedule(t))} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent">
          <Hourglass className="size-4 text-muted-foreground" />
          Xếp vào giờ trống
        </button>
        {t.due && (
          <button onClick={() => pick(null)} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent">
            <CalendarX2 className="size-4" />
            Bỏ hạn
          </button>
        )}
        <div className="mt-1 border-t px-1 pt-1.5">
          <input
            type="date"
            value={t.due ?? ''}
            onChange={(e) => e.target.value && pick(e.target.value)}
            className="h-8 w-full rounded-md border bg-background px-2 text-sm"
            aria-label="Chọn ngày"
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}

/* ---------- Một dòng việc ---------- */

export interface RowDrag {
  onPointerDown: (e: React.PointerEvent<HTMLElement>, id: string) => void
  dragging?: boolean
}

export const TaskRow = memo(function TaskRow({
  t,
  list,
  page,
  pomos,
  onOpen,
  compact,
  selected,
  drag,
  lists,
  onTag,
}: {
  t: Task
  list?: TaskList
  page?: PageMeta | null
  pomos?: number
  onOpen: (t: Task) => void
  compact?: boolean
  selected?: boolean
  drag?: RowDrag
  /** có thì hiện menu “…” với Chuyển danh sách */
  lists?: TaskList[]
  onTag?: (tag: string) => void
}) {
  const done = t.status === 'done'
  const [expand, setExpand] = useState(false)
  const sub = subtaskProgress(t)
  return (
    <div
      data-drag-id={drag ? t.id : undefined}
      data-task-row={t.id}
      onPointerDown={drag ? (e) => drag.onPointerDown(e, t.id) : undefined}
      className={cn('group/task relative rounded-xl transition-[background,opacity]', drag && 'no-callout', drag?.dragging && 'opacity-30', selected && 'bg-accent/70 ring-1 ring-ink/25')}
    >
      {drag && (
        <span
          data-drag-handle
          className="absolute top-2.5 -left-4 hidden h-6 w-4 cursor-grab touch-none place-items-center text-muted-foreground/50 opacity-0 transition-opacity group-hover/task:opacity-100 hover:text-foreground md:grid"
          aria-hidden
        >
          <GripVertical className="size-3.5" />
        </span>
      )}
      <div onClick={() => onOpen(t)} className={cn('flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-accent/60', done && 'opacity-60')}>
        <div className="pt-0.5">
          <CheckCircle done={done} priority={t.priority} onToggle={() => toggleTask(t)} />
        </div>
        <div className="min-w-0 flex-1">
          {/* Tên việc là nút thật: Tab tới được, Enter/Space mở chi tiết (nhấp vào dòng vẫn mở như cũ nhờ nổi bọt) */}
          <button
            type="button"
            data-task-open
            aria-describedby={drag ? 'task-drag-hint' : undefined}
            className={cn('block w-full rounded-sm text-left text-[14.5px] leading-snug focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none', done && 'text-muted-foreground line-through decoration-muted-foreground/50')}
          >
            {t.status === 'doing' && !done && <span className="mr-1.5 inline-block size-1.5 -translate-y-0.5 rounded-full bg-emerald-500" title="Đang làm" />}
            {t.title || <span className="text-muted-foreground">Chưa đặt tên</span>}
            {done && <span className="sr-only">, đã xong</span>}
          </button>
          {!compact && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
              <DueChip t={t} />
              {!t.due && t.repeat && (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                  <RepeatIcon className="size-3" /> {repeatLabel(t.repeat)}
                </span>
              )}
              {sub.total > 0 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setExpand((x) => !x)
                  }}
                  className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 text-[11.5px] tabular-nums hover:bg-accent', sub.done === sub.total ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}
                  aria-expanded={expand}
                  title={expand ? 'Thu gọn việc con' : 'Xem việc con'}
                >
                  <ListChecks className="size-3" />
                  {sub.done}/{sub.total}
                </button>
              )}
              {t.minutes ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                  <Hourglass className="size-3" />
                  {fmtMinutes(t.minutes)}
                </span>
              ) : null}
              {!!t.notes && <span className="max-w-60 truncate text-[11.5px] text-muted-foreground max-sm:hidden">{t.notes}</span>}
              {pomos || t.estimate ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground" title="Phiên tập trung đã làm / dự kiến">
                  <Timer className="size-3" />
                  {pomos ?? 0}
                  {t.estimate ? `/${t.estimate}` : ''}
                </span>
              ) : null}
              {t.tags?.map((tag) =>
                onTag ? (
                  <button
                    key={tag}
                    onClick={(e) => {
                      e.stopPropagation()
                      onTag(tag)
                    }}
                    className="text-[11.5px] text-ink/80 hover:underline"
                  >
                    #{tag}
                  </button>
                ) : (
                  <span key={tag} className="text-[11.5px] text-ink/80">
                    #{tag}
                  </span>
                ),
              )}
              <PageChip page={page} />
              {t.goalId && <GoalChip id={t.goalId} />}
              {list && (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                  <span className="size-2 rounded-full" style={{ background: list.color }} />
                  {list.name}
                </span>
              )}
            </div>
          )}
        </div>
        {!done && (
          <div className="-my-0.5 flex shrink-0 items-center gap-0.5">
            <RowAction>
              <DuePicker t={t}>
                <button className={rowBtn} aria-label="Đổi hạn" title="Đổi hạn">
                  <CalendarDays className="size-3.5" />
                </button>
              </DuePicker>
            </RowAction>
            {lists && (
              <RowAction>
                <TaskMenu t={t} lists={lists} />
              </RowAction>
            )}
            <RowAction>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  focusOnTask(t)
                }}
                className={cn(rowBtn, 'hover:bg-ink hover:text-primary-foreground')}
                aria-label="Tập trung với việc này"
                title="Tập trung với việc này (F)"
              >
                <Play className="size-3.5 fill-current" />
              </button>
            </RowAction>
          </div>
        )}
      </div>
      {expand && sub.total > 0 && (
        <div className="planner-in pr-3 pb-2 pl-10">
          <SubtaskList t={t} dense />
        </div>
      )}
    </div>
  )
})

const rowBtn = 'grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent'
function RowAction({ children }: { children: React.ReactNode }) {
  return (
    <div onClick={(e) => e.stopPropagation()} className="opacity-0 transition-opacity group-hover/task:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:[&:not(:last-child)]:hidden">
      {children}
    </div>
  )
}

export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60}′` : ''}` : `${m} phút`)

function TaskMenu({ t, lists }: { t: Task; lists: TaskList[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={rowBtn} aria-label="Thao tác khác">
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Ưu tiên</DropdownMenuLabel>
        <div className="flex gap-1 px-2 pb-1.5">
          {([3, 2, 1, 0] as Priority[]).map((p) => (
            <button
              key={p}
              onClick={() => patchItem('task', t.id, { priority: p })}
              className={cn('grid h-7 flex-1 place-items-center rounded-md border text-xs hover:bg-accent', t.priority === p && 'border-ink bg-ink-soft')}
              title={PRIORITY[p].label}
            >
              <Flag className={cn('size-3.5', PRIORITY[p].cls)} />
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Chuyển danh sách</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            <DropdownMenuItem onSelect={() => patchItem('task', t.id, { listId: null })}>
              Hộp thư {!t.listId && <Check className="ml-auto" />}
            </DropdownMenuItem>
            {lists.map((l) => (
              <DropdownMenuItem key={l.id} onSelect={() => patchItem('task', t.id, { listId: l.id })}>
                <span className="size-2 rounded-full" style={{ background: l.color }} /> {l.name}
                {t.listId === l.id && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Target /> Góp vào mục tiêu
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-56">
            <GoalMenuItems value={t.goalId ?? null} onPick={(id) => patchItem('task', t.id, { goalId: id })} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => autoSchedule(t)}>
          <Hourglass /> Xếp vào giờ trống
        </DropdownMenuItem>
        {t.due && (
          <DropdownMenuItem onSelect={() => goCalendar(t.due!, t.id)}>
            <CalendarDays /> Xem trên lịch
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => deleteTask(t)}>
          <Trash2 /> Xoá
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ---------- Việc con ---------- */

/** Sửa việc con theo hàng đợi, đọc bản mới nhất trong DB — gõ nhanh nhiều việc con liền nhau không bị mất */
let subQueue: Promise<unknown> = Promise.resolve()
function editSubtasks(id: string, fn: (s: Subtask[]) => Subtask[]) {
  const run = async () => {
    const cur = await db.items.get(id)
    if (!cur || cur.deleted) return
    await patchItem('task', id, { subtasks: fn(((cur.data as Partial<Task>).subtasks ?? []) as Subtask[]) })
  }
  subQueue = subQueue.then(run, run)
  return subQueue
}

export function SubtaskList({ t, dense }: { t: Task; dense?: boolean }) {
  const [v, setV] = useState('')
  const subs = t.subtasks ?? []
  const edit = (fn: (s: Subtask[]) => Subtask[]) => editSubtasks(t.id, fn)
  const add = () => {
    const title = v.trim()
    if (!title) return
    setV('')
    edit((cur) => [...cur, { id: nanoid(8), title, done: false }])
  }
  return (
    <div className="space-y-0.5" onClick={(e) => e.stopPropagation()}>
      {subs.map((s) => (
        <div key={s.id} className="group/sub flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-accent/50">
          <CheckCircle size={15} done={s.done} priority={0} onToggle={() => edit((cur) => cur.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))} />
          <input
            defaultValue={s.title}
            onBlur={(e) => {
              const title = e.target.value.trim()
              if (!title) edit((cur) => cur.filter((x) => x.id !== s.id))
              else if (title !== s.title) edit((cur) => cur.map((x) => (x.id === s.id ? { ...x, title } : x)))
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey) {
                e.preventDefault()
                const d = e.key === 'ArrowUp' ? -1 : 1
                edit((cur) => {
                  const j = cur.findIndex((x) => x.id === s.id)
                  if (j < 0 || j + d < 0 || j + d >= cur.length) return cur
                  const next = cur.slice()
                  ;[next[j], next[j + d]] = [next[j + d], next[j]]
                  return next
                })
              }
            }}
            className={cn('min-w-0 flex-1 bg-transparent outline-none', dense ? 'text-[13px]' : 'text-sm', s.done && 'text-muted-foreground line-through')}
            aria-label="Tên việc con"
          />
          <button
            onClick={() => edit((cur) => cur.filter((x) => x.id !== s.id))}
            className="grid size-6 place-items-center rounded text-muted-foreground opacity-0 group-hover/sub:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
            aria-label="Xoá việc con"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2.5 px-1 py-1">
        <Plus className="size-[15px] shrink-0 text-muted-foreground" />
        <input aria-label="Thêm việc con"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add()}
          onBlur={add}
          placeholder="Thêm việc con…"
          className={cn('min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground', dense ? 'text-[13px]' : 'text-sm')}
        />
      </div>
    </div>
  )
}

/* ---------- Chi tiết việc ---------- */

const REMIND_OPTS: { v: number; label: string }[] = [
  { v: REMIND_OFF, label: 'Không nhắc' },
  { v: 0, label: 'Đúng giờ' },
  { v: 10, label: '10 phút trước' },
  { v: 30, label: '30 phút trước' },
  { v: 60, label: '1 giờ trước' },
  { v: 1440, label: '1 ngày trước' },
]
export const REPEAT_OPTS: { id: TaskRepeat['every'] | 'none'; label: string }[] = [
  { id: 'none', label: 'Không' },
  { id: 'day', label: 'Hằng ngày' },
  { id: 'weekday', label: 'T2–T6' },
  { id: 'week', label: 'Hằng tuần' },
  { id: 'month', label: 'Hằng tháng' },
  { id: 'year', label: 'Hằng năm' },
]
export const MINUTE_OPTS = [15, 30, 45, 60, 90, 120]

export function TaskDialog({ task, lists, onClose, pomos }: { task: Task | null; lists: TaskList[]; onClose: () => void; pomos?: number }) {
  const pages = usePages()
  if (!task) return null
  const page = task.pageId ? pages?.find((p) => p.id === task.pageId) : null
  const set = (patch: Partial<Task>) => patchItem('task', task.id, patch)
  const quick = quickDays().slice(0, 2)
  const setRepeat = (every: TaskRepeat['every'] | 'none') => {
    if (every === 'none') return set({ repeat: null })
    const due = task.due ?? todayKey()
    set({ repeat: { every, ...(every === 'week' ? { days: [new Date(due + 'T00:00').getDay()] } : {}) }, due })
  }
  const r = task.repeat
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn('max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-xl', SHEET)}>
        <DialogTitle className="sr-only">Chi tiết việc</DialogTitle>
        <DialogDescription className="sr-only">Sửa tên, hạn, việc con, lặp lại, mức ưu tiên và ghi chú của việc</DialogDescription>
        <div className="flex items-start gap-3 px-5 pt-5">
          <div className="pt-1.5">
            <CheckCircle done={task.status === 'done'} priority={task.priority} onToggle={() => toggleTask(task)} />
          </div>
          <textarea aria-label="Tên việc"
            defaultValue={task.title}
            onBlur={(e) => e.target.value.trim() !== task.title && set({ title: e.target.value.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
            rows={1}
            className="field-sizing-content min-h-8 flex-1 resize-none bg-transparent font-heading text-xl font-semibold outline-none"
            placeholder="Tên việc"
          />
        </div>
        <div className="space-y-3 px-5 pt-3 pb-4 sm:pl-[52px]">
          <textarea aria-label="Ghi chú thêm"
            defaultValue={task.notes ?? ''}
            onBlur={(e) => e.target.value !== (task.notes ?? '') && set({ notes: e.target.value })}
            placeholder="Ghi chú thêm…"
            className="field-sizing-content min-h-12 w-full resize-none rounded-lg bg-muted/50 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />

          <div className="rounded-lg border px-2 py-1.5">
            <div className="flex items-center gap-1.5 px-1 pb-0.5 text-xs text-muted-foreground">
              <ListChecks className="size-3.5" /> Việc con
              {!!task.subtasks?.length && (
                <span className="tabular-nums">
                  {subtaskProgress(task).done}/{task.subtasks.length}
                </span>
              )}
            </div>
            <SubtaskList t={task} />
          </div>

          <Field icon={<CalendarDays />} label="Hạn">
            <div className="flex flex-wrap items-center gap-1.5">
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] tabular-nums transition-colors hover:bg-accent',
                      task.due ? 'border-ink/50 bg-ink-soft font-medium text-ink' : 'text-muted-foreground',
                    )}
                    title={task.dueTime ? timeWords(task.dueTime) : undefined}
                  >
                    <CalendarDays className="size-3.5" />
                    {task.due ? whenLabel(task.due, task.dueTime) : 'Chọn ngày, giờ'}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-3">
                  <WhenPanel
                    due={task.due ?? null}
                    time={task.dueTime ?? null}
                    onChange={(x) => set({ due: x.due, dueTime: x.time })}
                  />
                </PopoverContent>
              </Popover>
              {!task.due &&
                quick.map((q) => (
                  <Chip key={q.k} onClick={() => set({ due: q.k })}>
                    {q.label}
                  </Chip>
                ))}
              {task.due && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    onClose()
                    goCalendar(task.due!, task.id)
                  }}
                  title="Mở Lịch đúng ngày này"
                >
                  <CalendarClock /> Xem trên lịch
                </Button>
              )}
            </div>
          </Field>
          <Field icon={<RepeatIcon />} label="Lặp lại">
            <div className="flex flex-wrap gap-1.5">
              {REPEAT_OPTS.map((o) => (
                <Chip key={o.id} active={(r?.every ?? 'none') === o.id} onClick={() => setRepeat(o.id)}>
                  {o.label}
                </Chip>
              ))}
            </div>
            {r && r.every !== 'weekday' && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                Mỗi
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={r.n ?? 1}
                  onChange={(e) => set({ repeat: { ...r, n: Math.max(1, Math.min(30, Number(e.target.value) || 1)) } })}
                  className="h-7 w-12 rounded-md border bg-background px-2 text-right text-xs text-foreground tabular-nums"
                  aria-label="Khoảng lặp"
                />
                {{ day: 'ngày', week: 'tuần', month: 'tháng', year: 'năm', weekday: '' }[r.every]}
                {r.every === 'week' && (
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                      const on = r.days?.includes(d)
                      return (
                        <button
                          key={d}
                          onClick={() => {
                            const days = on ? (r.days ?? []).filter((x) => x !== d) : [...(r.days ?? []), d]
                            set({ repeat: { ...r, days: days.length ? days : [d] } })
                          }}
                          className={cn('grid size-7 place-items-center rounded-full border text-[11px]', on ? 'border-ink bg-ink text-ink-foreground' : 'text-foreground hover:bg-accent')}
                        >
                          {WEEKDAYS[d]}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            {r && <p className="mt-1.5 text-[11px] text-muted-foreground">Tích xong thì việc tự chuyển sang lần sau ({repeatLabel(r).toLowerCase()}).</p>}
          </Field>
          {task.dueTime && (
            <Field icon={<Clock />} label="Nhắc">
              <select
                value={task.remind ?? 0}
                onChange={(e) => set({ remind: Number(e.target.value) })}
                aria-label="Nhắc trước"
                className="h-7 rounded-md border bg-background px-2 text-xs"
              >
                {REMIND_OPTS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field icon={<Hourglass />} label="Thời lượng">
            <div className="flex flex-wrap items-center gap-1.5">
              {MINUTE_OPTS.map((m) => (
                <Chip key={m} active={task.minutes === m} onClick={() => set({ minutes: task.minutes === m ? null : m })}>
                  {m >= 60 ? `${m / 60}h` : `${m}′`}
                </Chip>
              ))}
              <Button variant="ghost" size="xs" onClick={() => autoSchedule(task)} title="Tìm khoảng trống đầu tiên trên lịch, tránh giờ học">
                <Hourglass /> Xếp vào giờ trống
              </Button>
            </div>
          </Field>
          <Field icon={<Flag />} label="Ưu tiên">
            <div className="flex flex-wrap gap-1.5">
              {([3, 2, 1, 0] as Priority[]).map((p) => (
                <Chip key={p} active={task.priority === p} onClick={() => set({ priority: p })}>
                  <span className={cn('size-2 rounded-full', PRIORITY[p].dot)} /> {PRIORITY[p].label}
                </Chip>
              ))}
            </div>
          </Field>
          <Field icon={<span className="size-3 rounded-full border-2 border-current" />} label="Danh sách">
            <div className="flex flex-wrap gap-1.5">
              <Chip active={!task.listId} onClick={() => set({ listId: null })}>
                Hộp thư
              </Chip>
              {lists.map((l) => (
                <Chip key={l.id} active={task.listId === l.id} onClick={() => set({ listId: l.id })}>
                  <span className="size-2 rounded-full" style={{ background: l.color }} /> {l.name}
                </Chip>
              ))}
            </div>
          </Field>
          <GoalField value={task.goalId ?? null} onChange={(goalId) => set({ goalId })} />
          <Field icon={<Timer />} label="Phiên">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">Đã làm {pomos ?? 0} · dự kiến</span>
              <input
                type="number"
                min={0}
                max={50}
                value={task.estimate ?? 0}
                onChange={(e) => set({ estimate: Math.max(0, Number(e.target.value) || 0) })}
                aria-label="Số phiên dự kiến"
                className="h-7 w-14 rounded-md border bg-background px-2 text-right text-xs tabular-nums"
              />
            </div>
          </Field>
          <Field icon={<Link2 />} label="Ghi chú">
            <div className="flex items-center gap-1.5">
              {page && <PageChip page={page} className="text-xs" />}
              <PagePicker value={task.pageId} onChange={(id) => set({ pageId: id })}>
                <Button variant="ghost" size="xs">
                  <FileText /> {page ? 'Đổi' : 'Gắn trang ghi chú'}
                </Button>
              </PagePicker>
            </div>
          </Field>
          <Field icon={<span className="text-xs">#</span>} label="Nhãn">
            <input aria-label="Nhãn, cách nhau bằng dấu cách"
              defaultValue={task.tags?.join(' ') ?? ''}
              onBlur={(e) =>
                set({
                  tags: e.target.value
                    .split(/[\s,]+/)
                    .map((x) => x.replace(/^#/, ''))
                    .filter(Boolean),
                })
              }
              placeholder="toan ly hoa"
              className="h-7 w-full rounded-md border bg-background px-2 text-xs"
            />
          </Field>
        </div>
        <div className="sticky bottom-0 flex items-center gap-2 border-t bg-popover px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => {
              deleteTask(task)
              onClose()
            }}
          >
            <Trash2 /> Xoá
          </Button>
          <span className="ml-auto text-[11px] text-muted-foreground max-sm:hidden">Tạo {new Date(task.createdAt).toLocaleDateString('vi-VN')}</span>
          {task.status !== 'done' && (
            <Button
              size="sm"
              className="max-sm:ml-auto"
              onClick={() => {
                focusOnTask(task)
                onClose()
              }}
            >
              <Play className="fill-current" /> Tập trung
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-start gap-3 text-sm max-sm:flex-col max-sm:gap-1.5">
      <span className="flex w-24 shrink-0 items-center gap-1.5 pt-1 text-xs text-muted-foreground [&_svg]:size-3.5">
        {icon}
        {label}
      </span>
      <div className="min-w-0 flex-1 max-sm:w-full">{children}</div>
    </div>
  )
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors', active ? 'border-ink bg-ink-soft font-medium text-ink' : 'hover:bg-accent')}
    >
      {children}
    </button>
  )
}

/** Tạo việc mới từ câu gõ nhanh */
export async function createTaskFrom(parsed: QuickParse, defaults: Partial<Task>, lists: TaskList[]) {
  const list = parsed.listName ? lists.find((l) => normalize(l.name) === normalize(parsed.listName!)) : undefined
  return putItem('task', {
    title: parsed.title,
    status: 'todo',
    priority: parsed.priority ?? defaults.priority ?? 0,
    due: parsed.due ?? defaults.due ?? null,
    dueTime: parsed.dueTime ?? null,
    remind: null,
    tags: parsed.tags.length ? parsed.tags : (defaults.tags ?? []),
    listId: list?.id ?? defaults.listId ?? null,
    pageId: defaults.pageId ?? null,
    goalId: defaults.goalId ?? null,
    repeat: parsed.repeat ?? null,
    minutes: parsed.minutes ?? null,
    order: defaults.order ?? Date.now(),
    createdAt: Date.now(),
  })
}

export const fmtTime = (h: number, m: number) => `${pad(h)}:${pad(m)}`

/* ---------- Mục tiêu ---------- */

/** Mục tiêu đang theo đuổi (chỉ đọc khi phần giao diện cần — menu mở, hộp thoại mở, việc có gắn) */
function useGoalList() {
  return useLiveQuery(async () => (await db.items.where('kind').equals('goal').toArray()).filter((r) => !r.deleted).map((r) => ({ id: r.id, title: String(r.data.title ?? ''), color: String(r.data.color ?? ''), status: r.data.status as string })), [])
}

function GoalChip({ id }: { id: string }) {
  const g = useLiveQuery(async () => {
    const r = await db.items.get(id)
    return r && !r.deleted ? { title: String(r.data.title ?? ''), color: String(r.data.color ?? '') } : null
  }, [id])
  if (!g) return null
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        goGoals(id)
      }}
      className="inline-flex max-w-44 items-center gap-1 rounded text-[11.5px] text-muted-foreground hover:text-foreground"
      title={`Góp vào mục tiêu: ${g.title}`}
    >
      <Target className="size-3 shrink-0" style={{ color: g.color }} />
      <span className="truncate">{g.title}</span>
    </button>
  )
}

function GoalMenuItems({ value, onPick }: { value: string | null; onPick: (id: string | null) => void }) {
  const goals = useGoalList()?.filter((g) => g.status === 'active' || g.id === value)
  return (
    <>
      <DropdownMenuItem onSelect={() => onPick(null)}>
        Không gắn {!value && <Check className="ml-auto" />}
      </DropdownMenuItem>
      {goals?.map((g) => (
        <DropdownMenuItem key={g.id} onSelect={() => onPick(g.id)}>
          <Target style={{ color: g.color }} /> <span className="truncate">{g.title}</span>
          {value === g.id && <Check className="ml-auto" />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void import('@/goals/open').then((m) => m.openGoalDialog({ onCreated: (id) => onPick(id) }))}>
        <Plus /> Mục tiêu mới…
      </DropdownMenuItem>
    </>
  )
}

function GoalField({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const goals = useGoalList()?.filter((g) => g.status === 'active' || g.id === value)
  if (!goals?.length && !value) return null
  return (
    <Field icon={<Target />} label="Mục tiêu">
      <div className="flex flex-wrap gap-1.5">
        <Chip active={!value} onClick={() => onChange(null)}>
          Không gắn
        </Chip>
        {goals?.map((g) => (
          <Chip key={g.id} active={value === g.id} onClick={() => onChange(g.id)}>
            <Target className="size-3" style={{ color: g.color }} /> {g.title}
          </Chip>
        ))}
      </div>
    </Field>
  )
}
