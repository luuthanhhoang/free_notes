import { useMemo, useState } from 'react'
import { FolderClosed, GraduationCap, Plus } from 'lucide-react'
import type { PageMeta } from '@/db'
import { pageTitle, type Route } from '@/lib/app'
import { todayKey, useItems } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { resolver, summarize, taskStats } from './model'
import { goSubject, markSubject, useSubjects } from './store'
import { SubjectDialog } from './SubjectDialog'

/** Thanh bên → "Môn học": mỗi môn một dòng, kèm số việc quá hạn hoặc đếm ngược thi gần */
export function SidebarSubjects({ route, pages }: { route: Route; pages: PageMeta[] | undefined }) {
  const subjects = useSubjects()
  const tasks = useItems('task')
  const events = useItems('event')
  const [create, setCreate] = useState(false)
  const activeId = route.name === 'subject' ? route.id : null

  const rows = useMemo(() => {
    if (!subjects || !pages) return []
    const byId = new Map(pages.map((p) => [p.id, p]))
    const r = resolver(subjects, pages, tasks ?? [], events ?? [])
    const now = Date.now()
    const today = todayKey()
    return subjects.map((s) => {
      const mine = (x: { id: string } | null) => x?.id === s.id
      const t = (tasks ?? []).filter((x) => mine(r.ofTask(x)))
      const e = (events ?? []).filter((x) => mine(r.ofEvent(x)))
      const sum = summarize({ tasks: t, events: e }, now, today)
      return { s, folder: byId.get(s.folderId)!, sum, due: taskStats(t, today).dueToday }
    })
  }, [subjects, pages, tasks, events])

  // Thư mục gốc chưa là môn → gợi ý biến thành môn bằng một chạm
  const candidates = useMemo(() => {
    const marked = new Set((subjects ?? []).map((s) => s.folderId))
    return (pages ?? []).filter((p) => p.kind === 'folder' && !p.parentId && !p.trashed && !p.deleted && !marked.has(p.id)).slice(0, 8)
  }, [subjects, pages])

  if (!subjects) return null
  return (
    <div className="group/section mt-3">
      <div className="flex h-7 items-center justify-between px-2 text-xs font-medium text-muted-foreground">
        Môn học
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
              aria-label="Thêm môn học"
            >
              <Plus className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => setCreate(true)}>
              <GraduationCap /> Môn học mới…
            </DropdownMenuItem>
            {candidates.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Từ thư mục có sẵn</DropdownMenuLabel>
                {candidates.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    onSelect={async () => {
                      await markSubject(p.id)
                      goSubject(p.id)
                    }}
                  >
                    {p.icon ? <span className="w-4 text-center">{p.icon}</span> : <FolderClosed />}
                    <span className="truncate">{pageTitle(p)}</span>
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {rows.length === 0 ? (
        <button
          onClick={() => setCreate(true)}
          className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
        >
          <GraduationCap className="size-4" />
          Thêm môn đầu tiên
        </button>
      ) : (
        rows.map(({ s, folder, sum, due }) => {
          const exam = sum.nextExam && sum.nextExam.days <= 14 ? sum.nextExam : null
          return (
            <button
              key={s.id}
              onClick={() => goSubject(s.folderId)}
              className={cn(
                'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors hover:bg-sidebar-accent',
                activeId === s.folderId ? 'bg-sidebar-accent font-medium text-foreground' : 'text-sidebar-foreground/85',
              )}
            >
              <span className="grid size-4 shrink-0 place-items-center">
                {folder.icon ? <span className="text-[13px] leading-none">{folder.icon}</span> : <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />}
              </span>
              <span className="min-w-0 flex-1 truncate">{pageTitle(folder)}</span>
              {exam ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums" style={{ color: `color-mix(in oklab, ${s.color} 70%, var(--foreground))` }} title={`Thi: ${exam.e.title} — ${exam.label}`}>
                  <GraduationCap className="size-3" />
                  {exam.days === 0 ? 'hôm nay' : `${exam.days} ngày`}
                </span>
              ) : sum.overdue + due > 0 ? (
                <span className={cn('shrink-0 text-xs tabular-nums', sum.overdue ? 'text-destructive' : 'text-muted-foreground')} title={sum.overdue ? `${sum.overdue} việc quá hạn` : `${due} việc hôm nay`}>
                  {sum.overdue + due}
                </span>
              ) : null}
            </button>
          )
        })
      )}
      <SubjectDialog open={create} onOpenChange={setCreate} />
    </div>
  )
}
