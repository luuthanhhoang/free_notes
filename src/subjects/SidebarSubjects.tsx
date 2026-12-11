import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight, FilePlus2, FolderClosed, FolderInput, GraduationCap, MoreHorizontal, Pencil, Plus, Settings2, Share2, Star, Trash2, Undo2 } from 'lucide-react'
import { createPage, type PageMeta } from '@/db'
import { goHome, openPage, pageTitle, toast, type Route } from '@/lib/app'
import { todayKey, useItems } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { containerOf, resolver, summarize, taskStats, type Subject, type SubjectSummary } from './model'
import { dropOnSubject, isFileDrag, isPageDrag } from './move'
import { goSubject, markSubject, unmarkSubject, useSubjects } from './store'
import { SubjectDialog } from './SubjectDialog'
import { canShare } from '@/components/SharePopover'
import { ItemDialogs, menuKeys, toggleFavorite, trashWithUndo, type ItemDialog } from '@/components/ItemActions'
import { SpaceIcon } from '@/components/concepts'
import { CollapseAllButton } from '@/components/Sidebar'

/** Thanh bên → "Không gian": mỗi môn một dòng, kèm số việc quá hạn hoặc đếm ngược thi gần */
export function SidebarSubjects({
  route,
  pages,
  expanded,
  toggle,
  renderTree,
  onDropped,
  onCollapseAll,
}: {
  route: Route
  pages: PageMeta[] | undefined
  expanded: Record<string, boolean>
  toggle: (id: string, open?: boolean) => void
  /** cây trang con của thư mục môn (dùng chung cây trang của thanh bên: kéo thả, phím tắt) */
  renderTree: (folderId: string) => React.ReactNode
  /** vừa thả xong (để thanh bên xoá trạng thái kéo) */
  onDropped: () => void
  /** có mục đang mở → nút “Thu gọn tất cả” */
  onCollapseAll?: () => void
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
      const parent = containerOf(s.folderId, pages)
      return { s, folder: byId.get(s.folderId)!, parent, sum, due: taskStats(t, today).dueToday }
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
        Không gian
        <span className="flex items-center gap-0.5">
        {onCollapseAll && <CollapseAllButton onClick={onCollapseAll} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
              aria-label="Thêm không gian"
            >
              <Plus className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => setCreate(true)}>
              <SpaceIcon /> Không gian mới…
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
        </span>
      </div>
      {rows.length === 0 ? (
        <button
          onClick={() => setCreate(true)}
          className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
        >
          <SpaceIcon className="size-4" />
          Thêm không gian đầu tiên
        </button>
      ) : (
        <div role="tree" aria-label="Không gian" aria-describedby="subject-tree-hint">
          <p id="subject-tree-hint" className="sr-only">
            Enter để mở trang không gian, mũi tên phải để xem ghi chú của không gian, Shift F10 để mở menu thao tác của không gian. Kéo trang hoặc thả tệp lên một không gian để đưa vào không gian; dùng bàn phím thì mở menu thao tác của trang (Shift F10) và chọn Chuyển vào không gian.
          </p>
          {rows.map(({ s, folder, parent, sum, due }, i) => (
            <SubjectRow
              key={s.id}
              s={s}
              folder={folder}
              parent={parent}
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
  parent,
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
  /** thư mục cha khi không gian nằm trong thư mục khác → dòng ghi rõ "trong …" để không ai tưởng là bản sao */
  parent: PageMeta | null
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
    if (k === 'ContextMenu' || (e.shiftKey && k === 'F10')) {
      e.preventDefault()
      const trigger = e.currentTarget.querySelector<HTMLElement>('[data-row-menu]')
      trigger?.focus()
      trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      return
    }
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
      aria-label={`Không gian ${pageTitle(folder)}${parent ? `, nằm trong thư mục ${pageTitle(parent)}` : ''}`}
      data-page-id={s.folderId}
      tabIndex={tabStop ? 0 : -1}
      onKeyDown={onKey}
      onContextMenu={(e) => {
        // chuột phải trên dòng không gian (không phải trên cây trang con bên dưới)
        if ((e.target as HTMLElement).closest('[role="treeitem"]') !== e.currentTarget) return
        menuKeys.onContextMenu(e)
      }}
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
          'group/row relative flex h-8 w-full cursor-pointer items-center gap-1 rounded-md pr-2 text-left text-sm transition-[background-color,box-shadow] select-none hover:bg-sidebar-accent',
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
          aria-label={open ? 'Thu gọn' : 'Xem ghi chú của không gian'}
          tabIndex={-1}
        >
          <ChevronRight className={cn('size-3.5 transition-transform duration-150', open && 'rotate-90', !hasKids && 'opacity-40')} />
        </button>
        <span className="grid size-4 shrink-0 place-items-center">
          {folder.icon ? <span className="text-[13px] leading-none">{folder.icon}</span> : <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />}
        </span>
        <span className="ml-1 flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="truncate">{pageTitle(folder)}</span>
          {parent && (
            <span className="min-w-0 shrink-[2] truncate text-[11px] text-muted-foreground" title={`Nằm trong thư mục “${pageTitle(parent)}” — cùng một thư mục, không phải bản sao`}>
              trong {pageTitle(parent)}
            </span>
          )}
        </span>
        <span className="contents group-hover/row:hidden group-focus-within/row:hidden group-has-data-[state=open]/row:hidden [@media(hover:none)]:hidden">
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
        </span>
        {!over && (
          <div data-menu-wrap className="hidden shrink-0 items-center group-hover/row:flex group-focus-within/row:flex group-has-data-[state=open]/row:flex [@media(hover:none)]:flex">
            <SubjectMenu s={s} folder={folder} onOpenFolder={() => toggle(s.folderId, true)} />
          </div>
        )}
      </div>
      {open && (hasKids ? children : <div className="py-1 pl-11 text-xs text-muted-foreground">Chưa có ghi chú. Kéo trang vào đây.</div>)}
    </div>
  )
}

/** Menu “…” của một không gian: mở, đổi tên, yêu thích, chia sẻ, sửa, thêm trang, chuyển, bỏ nhãn, thùng rác */
function SubjectMenu({ s, folder, onOpenFolder }: { s: Subject; folder: PageMeta; onOpenFolder: () => void }) {
  const [edit, setEdit] = useState(false)
  const [dialog, setDialog] = useState<ItemDialog>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const name = pageTitle(folder)
  const leave = () => {
    if (location.pathname.includes(s.folderId)) goHome()
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            ref={triggerRef}
            data-row-menu
            onClick={(e) => e.stopPropagation()}
            tabIndex={-1}
            className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            aria-label={`Thao tác với không gian ${name}`}
          >
            <MoreHorizontal className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-60"
          onClick={(e) => e.stopPropagation()}
          onCloseAutoFocus={(e) => {
            const item = triggerRef.current?.closest<HTMLElement>('[role="treeitem"]')
            if (item && !edit && !dialog) {
              e.preventDefault()
              item.focus()
            }
          }}
        >
          <DropdownMenuItem onSelect={() => goSubject(s.folderId)}>
            <ArrowUpRight /> Mở
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('rename')}>
            <Pencil /> Đổi tên…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => toggleFavorite(folder)}>
            <Star /> {folder.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
          </DropdownMenuItem>
          {canShare && (
            <DropdownMenuItem onSelect={() => setDialog('share')}>
              <Share2 /> Chia sẻ…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={async () => {
              const id = await createPage('doc', s.folderId)
              onOpenFolder()
              openPage(id)
            }}
          >
            <FilePlus2 /> Thêm trang vào không gian
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setEdit(true)}>
            <Settings2 /> Màu, mã, giảng viên…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('move')}>
            <FolderInput /> Chuyển thư mục đến…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={async () => {
              await unmarkSubject(s)
              leave()
              toast(`Đã bỏ “${name}” khỏi mục Không gian. Thư mục và ghi chú vẫn nguyên chỗ cũ.`, { label: 'Hoàn tác', run: () => void markSubject(s.folderId) })
            }}
          >
            <Undo2 /> Bỏ khỏi mục Không gian (giữ thư mục)
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => void trashWithUndo(folder, 'không gian ')}>
            <Trash2 /> Chuyển vào thùng rác
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* hộp thoại nằm trong dòng môn (cây React): chặn click lan lên dòng → không mở trang môn */}
      <span className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <SubjectDialog open={edit} onOpenChange={setEdit} subject={s} />
      </span>
      <ItemDialogs meta={folder} open={dialog} onClose={() => setDialog(null)} />
    </>
  )
}
