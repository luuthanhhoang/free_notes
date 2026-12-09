import { memo, useMemo, useState } from 'react'
import { CalendarDays, Check, Clock, FileText, Flag, Link2, Play, Timer, Trash2, X } from 'lucide-react'
import type { PageMeta } from '@/db'
import { normalize, openPage, pageTitle, toast, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PageIcon } from '@/components/shell'
import {
  dayKey,
  dayLabel,
  patchItem,
  PRIORITY,
  putItem,
  removeItem,
  restoreItem,
  todayKey,
  type Priority,
  type Task,
  type TaskList,
} from '@/lib/planner'
import { getFocus, startFocus } from '@/focus/store'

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
        <input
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

export function CheckCircle({ done, priority, onToggle }: { done: boolean; priority: Priority; onToggle: () => void }) {
  return (
    <button
      role="checkbox"
      aria-checked={done}
      aria-label={done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      className={cn(
        'group/check grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-[background,border-color,transform] active:scale-90',
        done
          ? 'border-ink bg-ink text-primary-foreground'
          : priority === 3
            ? 'border-red-500 bg-red-500/8'
            : priority === 2
              ? 'border-amber-500 bg-amber-500/8'
              : priority === 1
                ? 'border-sky-500 bg-sky-500/8'
                : 'border-muted-foreground/45 hover:border-ink',
      )}
    >
      <Check className={cn('size-3 transition-opacity', done ? 'opacity-100' : 'opacity-0 group-hover/check:opacity-40')} strokeWidth={3} />
    </button>
  )
}

export async function toggleTask(t: Task) {
  const done = t.status !== 'done'
  await patchItem('task', t.id, { status: done ? 'done' : 'todo', doneAt: done ? Date.now() : null })
  if (done) toast(`Xong: ${t.title}`, { label: 'Hoàn tác', run: () => patchItem('task', t.id, { status: t.status, doneAt: null }) })
}

export async function deleteTask(t: Task) {
  await removeItem(t.id)
  toast(`Đã xoá “${t.title}”.`, { label: 'Hoàn tác', run: () => restoreItem('task', t) })
}

export function focusOnTask(t: Task) {
  const running = getFocus().phase === 'focus'
  startFocus({ label: t.title, taskId: t.id, pageId: t.pageId ?? null })
  if (t.status === 'todo') patchItem('task', t.id, { status: 'doing' })
  if (!running) toast(`Bắt đầu tập trung: ${t.title}`)
}

/** “Hôm nay 9:00”, quá hạn tô đỏ */
export function DueChip({ t }: { t: Task }) {
  if (!t.due) return null
  const overdue = t.status !== 'done' && (t.due < todayKey() || (t.due === todayKey() && !!t.dueTime && t.dueTime < new Date().toTimeString().slice(0, 5)))
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11.5px]', overdue ? 'font-medium text-red-600 dark:text-red-400' : t.due === todayKey() ? 'text-ink' : 'text-muted-foreground')}>
      <CalendarDays className="size-3" />
      {dayLabel(t.due)}
      {t.dueTime && ` ${t.dueTime}`}
    </span>
  )
}

/* ---------- Một dòng việc ---------- */

export const TaskRow = memo(function TaskRow({
  t,
  list,
  page,
  pomos,
  onOpen,
  compact,
}: {
  t: Task
  list?: TaskList
  page?: PageMeta | null
  pomos?: number
  onOpen: (t: Task) => void
  compact?: boolean
}) {
  const done = t.status === 'done'
  return (
    <div
      onClick={() => onOpen(t)}
      className={cn(
        'group/task flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-accent/60',
        done && 'opacity-60',
      )}
    >
      <div className="pt-0.5">
        <CheckCircle done={done} priority={t.priority} onToggle={() => toggleTask(t)} />
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn('text-[14.5px] leading-snug', done && 'text-muted-foreground line-through decoration-muted-foreground/50')}>
          {t.status === 'doing' && !done && <span className="mr-1.5 inline-block size-1.5 -translate-y-0.5 rounded-full bg-emerald-500" title="Đang làm" />}
          {t.title || <span className="text-muted-foreground">Chưa đặt tên</span>}
        </div>
        {!compact && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <DueChip t={t} />
            {!!t.notes && <span className="max-w-60 truncate text-[11.5px] text-muted-foreground">{t.notes}</span>}
            {(pomos || t.estimate) ? (
              <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground" title="Phiên tập trung đã làm / dự kiến">
                <Timer className="size-3" />
                {pomos ?? 0}
                {t.estimate ? `/${t.estimate}` : ''}
              </span>
            ) : null}
            {t.tags?.map((tag) => (
              <span key={tag} className="text-[11.5px] text-ink/80">
                #{tag}
              </span>
            ))}
            <PageChip page={page} />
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
        <button
          onClick={(e) => {
            e.stopPropagation()
            focusOnTask(t)
          }}
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground opacity-0 transition-[opacity,background] group-hover/task:opacity-100 hover:bg-ink hover:text-primary-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          aria-label="Tập trung với việc này"
          title="Tập trung với việc này"
        >
          <Play className="size-3.5 fill-current" />
        </button>
      )}
    </div>
  )
})

/* ---------- Chi tiết việc ---------- */

const REMIND_OPTS: { v: number | null; label: string }[] = [
  { v: null, label: 'Không nhắc' },
  { v: 0, label: 'Đúng giờ' },
  { v: 10, label: '10 phút trước' },
  { v: 30, label: '30 phút trước' },
  { v: 60, label: '1 giờ trước' },
  { v: 1440, label: '1 ngày trước' },
]

export function TaskDialog({ task, lists, onClose, pomos }: { task: Task | null; lists: TaskList[]; onClose: () => void; pomos?: number }) {
  const pages = usePages()
  if (!task) return null
  const page = task.pageId ? pages?.find((p) => p.id === task.pageId) : null
  const set = (patch: Partial<Task>) => patchItem('task', task.id, patch)
  const quick = [
    { k: todayKey(), label: 'Hôm nay' },
    { k: dayKey(new Date(Date.now() + 86_400_000)), label: 'Ngày mai' },
  ]
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Chi tiết việc</DialogTitle>
        <DialogDescription className="sr-only">Sửa tên, hạn, mức ưu tiên và ghi chú của việc</DialogDescription>
        <div className="flex items-start gap-3 px-5 pt-5">
          <div className="pt-1.5">
            <CheckCircle done={task.status === 'done'} priority={task.priority} onToggle={() => toggleTask(task)} />
          </div>
          <textarea
            defaultValue={task.title}
            onBlur={(e) => e.target.value.trim() !== task.title && set({ title: e.target.value.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
            rows={1}
            className="field-sizing-content min-h-8 flex-1 resize-none bg-transparent font-heading text-xl font-semibold outline-none"
            placeholder="Tên việc"
          />
        </div>
        <div className="space-y-3 px-5 pt-3 pb-4 pl-[52px]">
          <textarea
            defaultValue={task.notes ?? ''}
            onBlur={(e) => e.target.value !== (task.notes ?? '') && set({ notes: e.target.value })}
            placeholder="Ghi chú thêm…"
            className="field-sizing-content min-h-12 w-full resize-none rounded-lg bg-muted/50 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />

          <Field icon={<CalendarDays />} label="Hạn">
            <div className="flex flex-wrap items-center gap-1.5">
              {quick.map((q) => (
                <Chip key={q.k} active={task.due === q.k} onClick={() => set({ due: task.due === q.k ? null : q.k })}>
                  {q.label}
                </Chip>
              ))}
              <input
                type="date"
                value={task.due ?? ''}
                onChange={(e) => set({ due: e.target.value || null })}
                className="h-7 rounded-md border bg-background px-2 text-xs"
              />
              <input
                type="time"
                value={task.dueTime ?? ''}
                onChange={(e) => set({ dueTime: e.target.value || null, due: task.due ?? todayKey(), remind: task.remind ?? (e.target.value ? 10 : null) })}
                className="h-7 rounded-md border bg-background px-2 text-xs"
                aria-label="Giờ"
              />
            </div>
          </Field>
          {task.dueTime && (
            <Field icon={<Clock />} label="Nhắc">
              <select
                value={task.remind ?? ''}
                onChange={(e) => set({ remind: e.target.value === '' ? null : Number(e.target.value) })}
                className="h-7 rounded-md border bg-background px-2 text-xs"
              >
                {REMIND_OPTS.map((o) => (
                  <option key={String(o.v)} value={o.v ?? ''}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field icon={<Flag />} label="Ưu tiên">
            <div className="flex gap-1.5">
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
          <Field icon={<Timer />} label="Phiên">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">Đã làm {pomos ?? 0} · dự kiến</span>
              <input
                type="number"
                min={0}
                max={50}
                value={task.estimate ?? 0}
                onChange={(e) => set({ estimate: Math.max(0, Number(e.target.value) || 0) })}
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
            <input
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
        <div className="flex items-center gap-2 border-t px-5 py-3">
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
          <span className="ml-auto text-[11px] text-muted-foreground">Tạo {new Date(task.createdAt).toLocaleDateString('vi-VN')}</span>
          {task.status !== 'done' && (
            <Button
              size="sm"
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
    <div className="flex items-start gap-3 text-sm">
      <span className="flex w-20 shrink-0 items-center gap-1.5 pt-1 text-xs text-muted-foreground [&_svg]:size-3.5">
        {icon}
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
        active ? 'border-ink bg-ink-soft font-medium text-ink' : 'hover:bg-accent',
      )}
    >
      {children}
    </button>
  )
}

/** Tạo việc mới từ câu gõ nhanh */
export async function createTaskFrom(parsed: { title: string; due?: string; dueTime?: string; priority?: Priority; tags: string[]; listName?: string }, defaults: Partial<Task>, lists: TaskList[]) {
  const list = parsed.listName ? lists.find((l) => normalize(l.name) === normalize(parsed.listName!)) : undefined
  return putItem('task', {
    title: parsed.title,
    status: 'todo',
    priority: parsed.priority ?? defaults.priority ?? 0,
    due: parsed.due ?? defaults.due ?? null,
    dueTime: parsed.dueTime ?? null,
    remind: parsed.dueTime ? 10 : null,
    tags: parsed.tags,
    listId: list?.id ?? defaults.listId ?? null,
    pageId: defaults.pageId ?? null,
    order: Date.now(),
    createdAt: Date.now(),
  })
}
