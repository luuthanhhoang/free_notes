import { useMemo, useState } from 'react'
import { CheckCheck, ChevronRight, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useItems } from '@/lib/planner'
import { QuickAdd } from './TasksPage'
import { TaskDialog, TaskRow } from './shared'

/** Cuối trang ghi chú: các việc gắn với trang này + ô thêm nhanh (việc mới tự gắn trang) */
export default function PageTasks({ pageId }: { pageId: string }) {
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const sessions = useItems('focus')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const mine = useMemo(
    () =>
      (tasks ?? [])
        .filter((t) => t.pageId === pageId && (t.status !== 'done' || (t.doneAt && Date.now() - t.doneAt < 3 * 86_400_000)))
        .sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || b.priority - a.priority),
    [tasks, pageId],
  )
  const minutes = (sessions ?? []).filter((s) => s.pageId === pageId && s.result === 'grown').reduce((n, s) => n + Math.round((s.end - s.start) / 60000), 0)
  const opened = openId ? tasks?.find((t) => t.id === openId) ?? null : null

  if (!tasks) return null
  if (!mine.length && !adding)
    return (
      <div className="mt-8 flex items-center gap-3 text-sm text-muted-foreground">
        <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-md px-1 py-0.5 hover:text-foreground">
          <Plus className="size-3.5" /> Thêm việc cho trang này
        </button>
        {minutes > 0 && <span className="text-xs">· đã tập trung {minutes} phút với trang này</span>}
      </div>
    )
  return (
    <section aria-label="Việc của trang này" className="mt-8 border-t pt-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen((o) => !o)} className="-ml-1 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm font-medium text-muted-foreground hover:text-foreground" aria-expanded={open}>
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          <CheckCheck className="size-3.5" />
          Việc của trang này
          <span className="font-normal tabular-nums">{mine.filter((t) => t.status !== 'done').length}</span>
        </button>
        {minutes > 0 && <span className="text-xs text-muted-foreground">· đã tập trung {minutes} phút</span>}
      </div>
      {open && (
        <>
          <QuickAdd defaults={{ pageId }} lists={lists ?? []} className="mt-2 mb-1" autoFocus={adding && !mine.length} />
          <div className="-mx-1">
            {mine.map((t) => (
              <TaskRow key={t.id} t={t} onOpen={(x) => setOpenId(x.id)} />
            ))}
          </div>
        </>
      )}
      {opened && <TaskDialog key={opened.id} task={opened} lists={lists ?? []} onClose={() => setOpenId(null)} />}
    </section>
  )
}
