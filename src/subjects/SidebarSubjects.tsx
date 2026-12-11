import { useMemo, useState } from 'react'
import { ChevronRight, FolderClosed, GraduationCap, Plus } from 'lucide-react'
import type { PageMeta } from '@/db'
import { pageTitle, type Route } from '@/lib/app'
import { todayKey, useItems } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { resolver, summarize, taskStats, type Subject, type SubjectSummary } from './model'
import { dropOnSubject, isFileDrag, isPageDrag } from './move'
import { goSubject, markSubject, useSubjects } from './store'
import { SubjectDialog } from './SubjectDialog'

/** Thanh bên → "Môn học": mỗi môn một dòng, kèm số việc quá hạn hoặc đếm ngược thi gần */
export function SidebarSubjects({
  route,
  pages,
  expanded,
  toggle,
  renderTree,
  onDropped,
}: {
  route: Route
  pages: PageMeta[] | undefined
  expanded: Record<string, boolean>
  toggle: (id: string, open?: boolean) => void
  /** cây trang con của thư mục môn (dùng chung cây trang của thanh bên: kéo thả, phím tắt) */
  renderTree: (folderId: string) => React.ReactNode
  /** vừa thả xong (để thanh bên xoá trạng thái kéo) */
  onDropped: () => void
}) {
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
        <div role="tree" aria-label="Môn học" aria-describedby="subject-tree-hint">
          <p id="subject-tree-hint" className="sr-only">
            Enter để mở trang môn, mũi tên phải để xem ghi chú của môn. Kéo trang hoặc thả tệp lên một môn để đưa vào môn; dùng bàn phím thì mở menu thao tác của trang (Shift F10) và chọn Chuyển vào môn.
          </p>
          {rows.map(({ s, folder, sum, due }, i) => (
            <SubjectRow
              key={s.id}
              s={s}
              folder={folder}
              sum={sum}
              due={due}
              hasKids={!!pages?.some((p) => p.parentId === s.folderId && !p.trashed && !p.deleted)}
              open={!!expanded[s.folderId]}
              active={activeId === s.folderId}
              tabStop={activeId ? activeId === s.folderId : i === 0}
              toggle={toggle}
              onDropped={onDropped}
            >
              {renderTree(s.folderId)}
            </SubjectRow>
          ))}
        </div>
      )}
      <SubjectDialog open={create} onOpenChange={setCreate} />
    </div>
  )
}

/** Một môn: một mục cây (Enter mở trang môn, → mở ra ghi chú của môn), đồng thời là vùng thả trang / tệp */
function SubjectRow({
  s,
  folder,
  sum,
  due,
  hasKids,
  open,
  active,
  tabStop,
  toggle,
  onDropped,
  children,
}: {
  s: Subject
  folder: PageMeta
  sum: SubjectSummary
  due: number
  hasKids: boolean
  open: boolean
  active: boolean
  tabStop: boolean
  toggle: (id: string, open?: boolean) => void
  onDropped: () => void
  children: React.ReactNode
}) {
  const [over, setOver] = useState<'page' | 'file' | null>(null)
  const exam = sum.nextExam && sum.nextExam.days <= 14 ? sum.nextExam : null
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const all = [...(e.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])]
    const i = all.indexOf(e.currentTarget)
    const k = e.key
    if (k === 'ArrowDown') all[i + 1]?.focus()
    else if (k === 'ArrowUp') all[i - 1]?.focus()
    else if (k === 'Home') all[0]?.focus()
    else if (k === 'End') all[all.length - 1]?.focus()
    else if (k === 'ArrowRight') {
      if (hasKids && !open) toggle(s.folderId, true)
      else if (hasKids) e.currentTarget.querySelector<HTMLElement>('[role="treeitem"]')?.focus()
    } else if (k === 'ArrowLeft') {
      if (open) toggle(s.folderId, false)
    } else if (k === 'Enter' || k === ' ') goSubject(s.folderId)
    else return
    e.preventDefault()
  }
  return (
    <div
      role="treeitem"
      aria-expanded={hasKids ? open : undefined}
      aria-selected={active}
      aria-label={`Môn ${pageTitle(folder)}`}
      data-page-id={s.folderId}
      tabIndex={tabStop ? 0 : -1}
      onKeyDown={onKey}
      className="rounded-md outline-none [&:focus-visible>[data-subject-row]]:ring-2 [&:focus-visible>[data-subject-row]]:ring-ring"
    >
      <div
        data-subject-row
        onClick={() => goSubject(s.folderId)}
        onDragOver={(e) => {
          const kind = isPageDrag(e.dataTransfer) ? 'page' : isFileDrag(e.dataTransfer) ? 'file' : null
          if (!kind) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = kind === 'page' ? (e.altKey ? 'link' : 'move') : 'copy'
          if (over !== kind) setOver(kind)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
        }}
        onDrop={(e) => {
          if (!over) return
          e.preventDefault()
          e.stopPropagation()
          setOver(null)
          onDropped()
          void dropOnSubject(e.dataTransfer, s.folderId, e.altKey).then(() => toggle(s.folderId, true))
        }}
        className={cn(
          'relative flex h-8 w-full cursor-pointer items-center gap-1 rounded-md pr-2 text-left text-sm transition-[background-color,box-shadow] select-none hover:bg-sidebar-accent',
          active ? 'bg-sidebar-accent font-medium text-foreground' : 'text-sidebar-foreground/85',
          over && 'bg-ink-soft ring-1 ring-ink/50',
        )}
        style={over ? { boxShadow: `inset 3px 0 0 ${s.color}` } : undefined}
      >
        <button
          onClick={(e) => {
            e.stopPropagation()
            toggle(s.folderId)
          }}
          className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-foreground/10"
          aria-label={open ? 'Thu gọn' : 'Xem ghi chú của môn'}
          tabIndex={-1}
        >
          <ChevronRight className={cn('size-3.5 transition-transform duration-150', open && 'rotate-90', !hasKids && 'opacity-40')} />
        </button>
        <span className="grid size-4 shrink-0 place-items-center">
          {folder.icon ? <span className="text-[13px] leading-none">{folder.icon}</span> : <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />}
        </span>
        <span className="ml-1 min-w-0 flex-1 truncate">{pageTitle(folder)}</span>
        {over ? (
          <span className="shrink-0 text-[11px] font-medium text-ink">{over === 'page' ? 'Thả để chuyển vào' : 'Thả để nhập'}</span>
        ) : exam ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums" style={{ color: `color-mix(in oklab, ${s.color} 55%, var(--foreground))` }} title={`Thi: ${exam.e.title} — ${exam.label}`}>
            <GraduationCap className="size-3" />
            {exam.days === 0 ? 'hôm nay' : `${exam.days} ngày`}
          </span>
        ) : sum.overdue + due > 0 ? (
          <span className={cn('shrink-0 text-xs tabular-nums', sum.overdue ? 'text-destructive' : 'text-muted-foreground')} title={sum.overdue ? `${sum.overdue} việc quá hạn` : `${due} việc hôm nay`}>
            {sum.overdue + due}
          </span>
        ) : null}
      </div>
      {open && (hasKids ? children : <div className="py-1 pl-11 text-xs text-muted-foreground">Chưa có ghi chú. Kéo trang vào đây.</div>)}
    </div>
  )
}
