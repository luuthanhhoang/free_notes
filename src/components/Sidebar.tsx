import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'

import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  HardDrive,
  LogIn,
  Palette,
  UserPlus,
  UserRound,
  Copy,
  FilePlus2,
  FileInput,
  FileUp,
  FolderPlus,
  LayoutTemplate,
  Layers,
  Link2,
  CalendarDays,
  AudioLines,
  Mic,
  CheckCheck,
  Sprout,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
  ChartNoAxesColumn,
  Share2,
  Zap,
  ArrowUpRight,
  FolderInput,
  Pencil,
  Target,
} from 'lucide-react'
import { collectDescendants, createPage, db, duplicatePage, trashPage, type PageKind, type PageMeta } from '@/db'
import { importPdf } from '@/ink/pdf'
import { goCalendar, goFocus, goGoals, goRecap, goReview, goRecordings, goHome, goTasks, goTrash, isMac, modKey, navigate, openPage, pageTitle, pickFile, readLocal, restoreAndOpen, toast, usePages, writeLocal, type Route } from '@/lib/app'
import { cloudEnabled } from '@/lib/supabase'
import { useDueCount } from '@/review/due'
import { elapsed, remaining, useFocus, useNow } from '@/focus/store'
import { fmtClock } from '@/focus/fmt'
import { hhmm, occurrences, startOfDay, todayKey, useItems } from '@/lib/planner'
import { useAuth } from '@/sync/auth'
import { Avatar } from './Avatar'
import { SyncBadge } from './SyncBadge'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { PageIcon, useShell } from './shell'
import { canShare } from './SharePopover'
import { ItemDialogs, menuKeys, toggleFavorite, trashWithUndo, type ItemDialog } from './ItemActions'
import { SpaceIcon } from './concepts'
import { consumeLaunch } from '@/pwa/launch'
import { SidebarSubjects } from '@/subjects/SidebarSubjects'
import { goSubject, useSubjects } from '@/subjects/store'
import { subjectIdFor } from '@/subjects/model'
import { useMakeSpace } from '@/subjects/MakeSpace'
import { PAGE_MIME } from '@/subjects/move'
import { LinkMenuItems } from '@/links/LinkMenu'

const SidebarGoals = lazy(() => import('@/goals/SidebarGoals').then((m) => ({ default: m.SidebarGoals })))

/** 'link': giữ ⌥/Alt khi thả lên thư mục / trang → liên kết (trang không di chuyển) */
type DropZone = 'before' | 'inside' | 'after' | 'link'

export async function newPage(kind: PageKind, parentId: string | null = null) {
  const id = await createPage(kind, parentId)
  openPage(id)
  return id
}

/** Nhập tệp: PDF → sổ để chú thích, Markdown → trang văn bản */
export async function newPdf(parentId: string | null = null) {
  const f = await pickFile('application/pdf,.md,.markdown,text/markdown')
  if (!f) return
  if (/\.(md|markdown)$/i.test(f.name) || f.type === 'text/markdown') {
    try {
      const { importMarkdownFile } = await import('@/editor/markdown')
      openPage(await importMarkdownFile(f, parentId))
    } catch (err) {
      console.error(err)
      toast('Không đọc được tệp Markdown này.')
    }
    return
  }
  toast(`Đang nhập “${f.name}”…`)
  try {
    const id = await importPdf(f, parentId)
    openPage(id)
  } catch {
    toast('Không mở được tệp PDF này. Tệp có thể bị hỏng hoặc có mật khẩu.')
  }
}

export function Sidebar({ route }: { route: Route }) {
  const pages = usePages()
  const { toggleSidebar, openPalette, openSettings, openTemplates } = useShell()
  const activeId = route.name === 'page' ? route.id : null

  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => readLocal('fn:expanded', {}))
  const toggle = (id: string, open?: boolean) =>
    setExpanded((e) => {
      const n = { ...e, [id]: open ?? !e[id] }
      writeLocal('fn:expanded', n)
      return n
    })

  const { children, favorites } = useMemo(() => {
    const live = (pages ?? []).filter((p) => !p.trashed)
    const children = new Map<string | null, PageMeta[]>()
    for (const p of live) {
      const k = p.parentId ?? null
      const arr = children.get(k) ?? []
      arr.push(p)
      children.set(k, arr)
    }
    for (const arr of children.values()) arr.sort((a, b) => a.order - b.order)
    const favorites = live.filter((p) => p.favorite).sort((a, b) => a.title.localeCompare(b.title, 'vi'))
    return { children, favorites }
  }, [pages])

  // Thư mục môn chỉ hiện ở mục "Môn học" (mở rộng ra cây trang con) → không lặp lại trong "Trang của tôi"
  const subjects = useSubjects()
  const spaceColors = useMemo(() => new Map((subjects ?? []).map((s) => [s.folderId, s.color])), [subjects])
  const treeChildren = useMemo(() => {
    const marked = new Set((subjects ?? []).map((s) => s.folderId))
    if (!marked.size) return children
    const m = new Map<string | null, PageMeta[]>()
    for (const [k, arr] of children) m.set(k, arr.filter((p) => !marked.has(p.id)))
    return m
  }, [children, subjects])

  /* ---------- Thu gọn tất cả (theo từng mục: Không gian / Trang của tôi) ---------- */
  const inSpace = useMemo(() => {
    const marked = new Set((subjects ?? []).map((s) => s.folderId))
    const parent = new Map((pages ?? []).map((p) => [p.id, p.parentId ?? null]))
    return (id: string) => {
      for (let cur: string | null | undefined = id, i = 0; cur && i < 64; cur = parent.get(cur), i++) if (marked.has(cur)) return true
      return false
    }
  }, [subjects, pages])
  const openIn = (space: boolean) => Object.keys(expanded).some((id) => expanded[id] && inSpace(id) === space)
  const collapseAll = (space: boolean) =>
    setExpanded((e) => {
      const n = Object.fromEntries(Object.entries(e).filter(([id, v]) => v && inSpace(id) !== space))
      writeLocal('fn:expanded', n)
      return n
    })

  /* ---------- Kéo thả ---------- */
  const [drag, setDrag] = useState<{ id: string; over?: string; zone?: DropZone } | null>(null)

  const onDrop = async (targetId: string, zone: DropZone) => {
    const dragged = drag?.id
    setDrag(null)
    if (dragged && zone === 'link') return void (dragged !== targetId && (await import('@/links/store')).linkDeck(targetId, dragged))
    if (dragged) await movePage(dragged, targetId, zone)
  }
  /** Bàn phím thay kéo thả: Alt + ↑/↓ đổi thứ tự, Alt + → lồng vào trang phía trên, Alt + ← đưa ra ngoài một cấp */
  const keyMove = (byParent: Map<string | null, PageMeta[]>) => async (id: string, dir: 'up' | 'down' | 'in' | 'out') => {
    const me = pages?.find((p) => p.id === id)
    if (!me || !pages) return
    const sibs = byParent.get(me.parentId ?? null) ?? []
    const i = sibs.findIndex((p) => p.id === id)
    if (dir === 'up' && i > 0) await movePage(id, sibs[i - 1].id, 'before')
    else if (dir === 'down' && i < sibs.length - 1) await movePage(id, sibs[i + 1].id, 'after')
    else if (dir === 'in' && i > 0) await movePage(id, sibs[i - 1].id, 'inside')
    else if (dir === 'out' && me.parentId && pages.some((p) => p.id === me.parentId)) await movePage(id, me.parentId, 'after')
    else return
    setTimeout(() => document.querySelector<HTMLElement>(`[role="treeitem"][data-page-id="${id}"]`)?.focus(), 60)
  }
  const movePage = async (dragged: string, targetId: string, zone: DropZone) => {
    if (!pages || dragged === targetId) return
    if (collectDescendants(dragged, pages).includes(targetId)) return // không thả vào chính con của nó
    const target = pages.find((p) => p.id === targetId)
    if (!target) return
    if (zone === 'link') return
    if (zone === 'inside') {
      await db.pages.update(dragged, { parentId: targetId, order: Date.now() })
      toggle(targetId, true)
      return
    }
    const sibs = (children.get(target.parentId ?? null) ?? []).filter((p) => p.id !== dragged)
    const i = sibs.findIndex((p) => p.id === targetId)
    const neighbor = zone === 'before' ? sibs[i - 1] : sibs[i + 1]
    const order = neighbor ? (neighbor.order + target.order) / 2 : target.order + (zone === 'before' ? -1000 : 1000)
    await db.pages.update(dragged, { parentId: target.parentId ?? null, order })
  }

  /** Thả vào thùng rác: chuyển trang (cùng các trang con) vào thùng rác, có Hoàn tác */
  const [overTrash, setOverTrash] = useState(false)
  const onDropTrash = async () => {
    const id = drag?.id
    setDrag(null)
    setOverTrash(false)
    const meta = id && pages?.find((p) => p.id === id)
    if (!meta) return
    await trashPage(meta.id)
    if (location.pathname.includes(meta.id)) goHome()
    toast(`Đã chuyển “${pageTitle(meta)}” vào thùng rác.`, { label: 'Hoàn tác', run: () => restoreAndOpen(meta.id) })
  }

  return (
    <aside className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground" aria-label="Thanh bên">
      <div className="flex h-12 shrink-0 items-center gap-1 px-2">
        <button
          onClick={goHome}
          className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left transition-colors hover:bg-sidebar-accent"
          aria-label="Mực, về trang chủ"
        >
          <Logo />
          <span className="truncate font-heading text-[1.1rem] font-semibold tracking-tight text-foreground">Mực</span>
        </button>
        <button
          onClick={toggleSidebar}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          aria-label="Thu gọn thanh bên"
          title={`Thu gọn (${modKey}\\)`}
        >
          <ChevronsLeft className="size-4" />
        </button>
      </div>

      <div className="space-y-0.5 px-2 pb-2">
        <CreateMenu>
          <button className="mb-2 flex h-9 w-full items-center gap-2 rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground shadow-card transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] data-[state=open]:opacity-90">
            <Plus className="size-4" strokeWidth={2.2} />
            Tạo mới
            <ChevronDown className="ml-auto size-3.5 opacity-70" />
          </button>
        </CreateMenu>
        <SideButton onClick={openPalette} icon={<Search className="size-4" />}>
          Tìm kiếm
          <Kbd className="ml-auto">{modKey} K</Kbd>
        </SideButton>
        <SideButton onClick={() => openTemplates()} icon={<LayoutTemplate className="size-4" />}>
          Mẫu ghi chú
        </SideButton>
        <ReviewButton active={route.name === 'review'} />
        <SideButton onClick={goRecordings} active={route.name === 'recordings'} icon={<AudioLines className="size-4" />}>
          Ghi âm
        </SideButton>
        <StudyNav route={route} />
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4" onDragEnd={() => setDrag(null)}>
        <SidebarSubjects
          route={route}
          pages={pages}
          expanded={expanded}
          toggle={toggle}
          onCollapseAll={openIn(true) ? () => collapseAll(true) : undefined}
          onDropped={() => setDrag(null)}
          renderTree={(folderId) => (
            <Tree
              parentId={folderId}
              depth={1}
              byParent={children}
              expanded={expanded}
              toggle={toggle}
              activeId={activeId}
              drag={drag}
              setDrag={setDrag}
              onDrop={onDrop}
              onKeyMove={keyMove(children)}
              focusId={null}
              spaces={spaceColors}
            />
          )}
        />
        {favorites.length > 0 && (
          <Section title="Yêu thích">
            <div role="tree" aria-label="Yêu thích">
              {favorites.map((p, i) => (
                <div
                  key={'f' + p.id}
                  role="treeitem"
                  aria-selected={p.id === activeId}
                  aria-label={pageTitle(p)}
                  tabIndex={i === 0 ? 0 : -1}
                  onKeyDown={(e) => treeKey(e, p, false, false, toggle, () => {})}
                  onContextMenu={menuKeys.onContextMenu}
                  className="rounded-md outline-none [&:focus-visible>[data-tree-row]]:ring-2 [&:focus-visible>[data-tree-row]]:ring-ring"
                >
                  <Row meta={p} depth={0} active={p.id === activeId} hasChildren={false} expanded={false} />
                </div>
              ))}
            </div>
          </Section>
        )}
        <Section
          title="Trang của tôi"
          action={
            <span className="flex items-center gap-0.5">
            {openIn(false) && <CollapseAllButton onClick={() => collapseAll(false)} />}
            <CreateMenu align="end">
              <button
                className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                aria-label="Tạo trang, sổ hoặc thư mục"
              >
                <Plus className="size-3.5" />
              </button>
            </CreateMenu>
            </span>
          }
        >
          {pages && !treeChildren.get(null)?.length && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">Chưa có trang nào. Tạo trang đầu tiên ở trên.</p>
          )}
          <Tree
            parentId={null}
            depth={0}
            byParent={treeChildren}
            expanded={expanded}
            toggle={toggle}
            activeId={activeId}
            drag={drag}
            setDrag={setDrag}
            onDrop={onDrop}
            onKeyMove={keyMove(treeChildren)}
            focusId={activeId && treeChildren.get(null)?.some((p) => p.id === activeId) ? activeId : (treeChildren.get(null)?.[0]?.id ?? null)}
          />
        </Section>
      </div>

      <div className="shrink-0 space-y-0.5 border-t border-sidebar-border px-2 py-2">
        <div
          onDragOver={(e) => {
            if (!drag) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            if (!overTrash) setOverTrash(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverTrash(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            onDropTrash()
          }}
          className={cn(
            'rounded-md transition-[background-color,box-shadow,transform] duration-150',
            drag && 'outline-1 outline-offset-[-1px] outline-muted-foreground/40 outline-dashed',
            overTrash && 'scale-[1.02] bg-destructive/10 outline-destructive/60 [&_*]:text-destructive',
          )}
        >
          <SideButton onClick={goTrash} active={route.name === 'trash' && !drag} icon={<Trash2 className={cn('size-4', overTrash && 'animate-bounce')} />}>
            {overTrash ? 'Thả để bỏ vào thùng rác' : 'Thùng rác'}
          </SideButton>
        </div>
        <SideButton onClick={() => openSettings('sync')} icon={<Settings2 className="size-4" />}>
          Cài đặt
        </SideButton>
      </div>
      <div className="shrink-0 border-t border-sidebar-border p-2">
        <AccountMenu />
      </div>
    </aside>
  )
}

/** Học tập: tập trung, việc cần làm, lịch học — kèm số liệu sống */
function StudyNav({ route }: { route: Route }) {
  const { s } = useFocus()
  const running = s.phase !== 'idle'
  const now = useNow(true, running ? 1000 : 60_000)
  const events = useItems('event')
  const today = todayKey()
  // Chỉ cần con số: đếm thẳng trong truy vấn → không dựng lại mảng mọi việc, số không đổi thì không vẽ lại
  const dueToday =
    useLiveQuery(async () => {
      let n = 0
      await db.items
        .where('kind')
        .equals('task')
        .each((r) => {
          const t = r.data as { status?: string; due?: string | null }
          if (!r.deleted && t.status !== 'done' && t.due && t.due <= today) n++
        })
      return n
    }, [today]) ?? 0
  const next = useMemo(() => {
    const to = startOfDay(now).getTime() + 86_400_000
    let best: number | null = null
    for (const e of events ?? []) for (const at of occurrences(e, now, to)) if (at >= now && (best === null || at < best)) best = at
    return best
  }, [events, now])
  const badge = 'ml-auto text-xs text-muted-foreground tabular-nums'
  return (
    <div className="pt-2">
      <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">Học tập</div>
      {/* Mục tiêu đã ghim (tính tiến độ từ việc, lịch, phiên tập trung) nạp lười — nút giữ chỗ cùng cỡ nên không nhảy */}
      <Suspense
        fallback={
          <SideButton onClick={() => goGoals()} active={route.name === 'goals' && !route.id} icon={<Target className="size-4" />}>
            Mục tiêu
          </SideButton>
        }
      >
        <SidebarGoals activeId={route.name === 'goals' ? (route.id ?? null) : null} onList={route.name === 'goals' && !route.id} />
      </Suspense>
      <SideButton onClick={goFocus} active={route.name === 'focus'} icon={<Sprout className={cn('size-4', running && s.phase === 'focus' && 'text-emerald-700 dark:text-emerald-400')} />}>
        Tập trung
        {running && (
          <span className={cn(badge, 'font-mono font-medium text-foreground')}>
            {s.pausedAt ? '⏸ ' : s.phase === 'break' ? '☕ ' : ''}
            {fmtClock(s.mode === 'stopwatch' && s.phase === 'focus' ? elapsed(s, now) : remaining(s, now))}
          </span>
        )}
      </SideButton>
      <SideButton onClick={() => goTasks()} active={route.name === 'tasks'} icon={<CheckCheck className="size-4" />}>
        Việc cần làm
        {dueToday > 0 && <span className={badge}>{dueToday}</span>}
      </SideButton>
      <SideButton onClick={goCalendar} active={route.name === 'calendar'} icon={<CalendarDays className="size-4" />}>
        Lịch học
        {next !== null && <span className={badge}>{hhmm(next)}</span>}
      </SideButton>
      <SideButton onClick={() => goRecap()} active={route.name === 'recap'} icon={<ChartNoAxesColumn className="size-4" />}>
        Tổng kết
      </SideButton>
    </div>
  )
}

/** Ôn tập thẻ ghi nhớ, kèm số lượt cần ôn hôm nay */
function ReviewButton({ active }: { active: boolean }) {
  const due = useDueCount()
  // Mở thẳng khi vào từ lối tắt "Ôn tập" trên icon app
  useEffect(() => {
    if (consumeLaunch('review')) goReview()
  }, [])
  return (
    <SideButton onClick={() => goReview()} active={active} icon={<Layers className="size-4" />}>
      Ôn tập
      {due > 0 && (
        <span className="ml-auto rounded-full bg-ink px-1.5 py-px text-[11px] leading-4 font-semibold text-ink-foreground tabular-nums">{due > 99 ? '99+' : due}</span>
      )}
    </SideButton>
  )
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-6 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <path d="M9 22.5c3-1 5-5 7-9 1.5-3 3.5-4.5 5.5-4 1.5.5 1.5 2.5 0 4.5-2 3-5.5 5.5-8.5 7" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

/** Một chỗ để tạo mọi thứ: trang, sổ, thư mục, từ mẫu, nhập tệp */
function CreateMenu({ children, align = 'start' }: { children: React.ReactNode; align?: 'start' | 'end' }) {
  const { openTemplates } = useShell()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-60">
        <DropdownMenuItem onSelect={() => newPage('doc')}>
          <FilePlus2 /> Trang văn bản
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => newPage('notebook')}>
          <NotebookPen /> Sổ viết tay
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => newPage('folder')}>
          <FolderPlus /> Thư mục
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => import('@/audio/store').then((m) => m.startMemo())}>
          <Mic /> Ghi âm
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event('muc:capture'))}>
          <Zap /> Ghi nhanh <DropdownMenuShortcut>{isMac ? '⌥N' : 'Alt N'}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openTemplates()}>
          <LayoutTemplate /> Từ mẫu ghi chú…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => newPdf()}>
          <FileUp /> Nhập PDF hoặc Markdown…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void import('@/importer/open').then((m) => m.openImporter())}>
          <FileInput /> Nhập từ Anki, Notion, Obsidian…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SideButton({ children, icon, onClick, active }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-foreground',
        active && 'bg-sidebar-accent text-foreground',
      )}
    >
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </button>
  )
}

/** Nút “Thu gọn tất cả” ở đầu một mục của thanh bên (hiện khi rê chuột, chỉ khi có mục đang mở) */
export function CollapseAllButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/section:opacity-100 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      aria-label="Thu gọn tất cả"
      title="Thu gọn tất cả"
    >
      <ChevronsDownUp className="size-3.5" />
    </button>
  )
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="group/section mt-3">
      <div className="flex h-7 items-center justify-between px-2 text-xs font-medium text-muted-foreground">
        {title}
        {action}
      </div>
      {children}
    </div>
  )
}

interface TreeProps {
  parentId: string | null
  depth: number
  byParent: Map<string | null, PageMeta[]>
  expanded: Record<string, boolean>
  toggle: (id: string, open?: boolean) => void
  activeId: string | null
  drag: { id: string; over?: string; zone?: DropZone } | null
  setDrag: (d: { id: string; over?: string; zone?: DropZone } | null) => void
  onDrop: (id: string, zone: DropZone) => void
  onKeyMove: (id: string, dir: 'up' | 'down' | 'in' | 'out') => void
  /** mục duy nhất nằm trong thứ tự Tab (roving tabindex) */
  focusId: string | null
  /** thư mục là không gian → màu của không gian (dấu nhận biết trên dòng) */
  spaces?: Map<string, string>
}

/** Phím trên cây trang theo mẫu WAI-ARIA Tree: ↑/↓ đi, → mở/vào con, ← đóng/ra cha, Home/End, Enter mở trang */
function treeKey(e: React.KeyboardEvent<HTMLElement>, p: PageMeta, open: boolean, hasKids: boolean, toggle: (id: string, open?: boolean) => void, onKeyMove: TreeProps['onKeyMove']) {
  if (e.target !== e.currentTarget) return
  const item = e.currentTarget
  const all = [...(item.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])]
  const i = all.indexOf(item)
  const go = (el?: HTMLElement | null) => el?.focus()
  // Shift+F10 / phím Menu: mở menu thao tác của dòng (các nút trong dòng không nằm trong thứ tự Tab)
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    e.preventDefault()
    const trigger = item.querySelector<HTMLElement>('[data-row-menu]')
    trigger?.focus()
    trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    return
  }
  if (e.altKey) {
    const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'in', ArrowLeft: 'out' } as const)[e.key as 'ArrowUp']
    if (!dir) return
    e.preventDefault()
    onKeyMove(p.id, dir)
    return
  }
  switch (e.key) {
    case 'ArrowDown':
      go(all[i + 1])
      break
    case 'ArrowUp':
      go(all[i - 1])
      break
    case 'Home':
      go(all[0])
      break
    case 'End':
      go(all[all.length - 1])
      break
    case 'ArrowRight':
      if (hasKids && !open) toggle(p.id, true)
      else if (hasKids) go(item.querySelector<HTMLElement>('[role="treeitem"]'))
      break
    case 'ArrowLeft':
      if (hasKids && open) toggle(p.id, false)
      else go(item.parentElement?.closest<HTMLElement>('[role="treeitem"]'))
      break
    case 'Enter':
    case ' ':
      openPage(p.id)
      break
    default:
      return
  }
  e.preventDefault()
}

function Tree(props: TreeProps) {
  const { parentId, depth, byParent, expanded, toggle, activeId, drag, setDrag, onDrop, onKeyMove, focusId, spaces } = props
  const list = byParent.get(parentId) ?? []
  return (
    <>
    {depth === 0 && (
      <p id="page-tree-hint" className="sr-only">
        Mũi tên để đi trong cây, Enter để mở trang, Shift F10 để mở menu thao tác. Alt cùng mũi tên lên xuống để đổi thứ tự, phải để lồng vào trang phía trên, trái để đưa ra ngoài một cấp.
      </p>
    )}
    <div role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? 'Trang của tôi' : undefined} aria-describedby={depth === 0 ? 'page-tree-hint' : undefined}>
      {list.map((p, idx) => {
        const kids = byParent.get(p.id)
        const open = !!expanded[p.id]
        return (
          <div
            key={p.id}
            role="treeitem"
            data-page-id={p.id}
            aria-expanded={kids?.length ? open : undefined}
            aria-selected={p.id === activeId}
            aria-level={depth + 1}
            aria-setsize={list.length}
            aria-posinset={idx + 1}
            aria-label={pageTitle(p)}
            tabIndex={p.id === focusId ? 0 : -1}
            onKeyDown={(e) => treeKey(e, p, open, !!kids?.length, toggle, onKeyMove)}
            onContextMenu={(e) => {
              e.stopPropagation() // dòng con nằm trong dòng cha: chỉ mở menu của dòng được bấm
              menuKeys.onContextMenu(e)
            }}
            className="rounded-md outline-none [&:focus-visible>[data-tree-row]]:ring-2 [&:focus-visible>[data-tree-row]]:ring-ring"
          >
            <Row
              meta={p}
              depth={depth}
              active={p.id === activeId}
              hasChildren={!!kids?.length}
              expanded={open}
              spaceColor={spaces?.get(p.id)}
              onToggle={() => toggle(p.id)}
              onAddChild={async () => {
                toggle(p.id, true)
                await newPage('doc', p.id)
              }}
              dropZone={drag?.over === p.id && drag.id !== p.id ? drag.zone : undefined}
              dragging={drag?.id === p.id}
              onDragStart={() => setDrag({ id: p.id })}
              onDragOver={(zone) => drag && (drag.over !== p.id || drag.zone !== zone) && setDrag({ ...drag, over: p.id, zone })}
              onDrop={(zone) => onDrop(p.id, zone)}
            />
            {open && kids?.length ? <Tree {...props} parentId={p.id} depth={depth + 1} /> : null}
            {open && !kids?.length && (
              <div className="py-1 text-xs text-muted-foreground" style={{ paddingLeft: 30 + (depth + 1) * 14 }}>
                Không có trang con
              </div>
            )}
          </div>
        )
      })}
    </div>
    </>
  )
}

const Row = memo(function Row({
  meta,
  depth,
  active,
  hasChildren,
  expanded,
  spaceColor,
  onToggle,
  onAddChild,
  dropZone,
  dragging,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  meta: PageMeta
  depth: number
  active: boolean
  hasChildren: boolean
  expanded: boolean
  spaceColor?: string
  onToggle?: () => void
  onAddChild?: () => void
  dropZone?: DropZone
  dragging?: boolean
  onDragStart?: () => void
  onDragOver?: (z: DropZone) => void
  onDrop?: (z: DropZone) => void
}) {
  const zoneOf = (e: DragEvent<HTMLDivElement>): DropZone => {
    if (e.altKey && meta.kind !== 'notebook') return 'link'
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside'
  }
  return (
    <div
      data-tree-row
      draggable={!!onDragStart}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'linkMove'
        e.dataTransfer.setData('text/plain', meta.id)
        e.dataTransfer.setData(PAGE_MIME, meta.id)
        onDragStart?.()
      }}
      onDragOver={(e) => {
        if (!onDragOver) return
        e.preventDefault()
        const z = zoneOf(e)
        e.dataTransfer.dropEffect = z === 'link' ? 'link' : 'move'
        onDragOver(z)
      }}
      onDrop={(e) => {
        e.preventDefault()
        onDrop?.(zoneOf(e))
      }}
      onClick={() => {
        openPage(meta.id)
        // Mở thư mục thì mở rộng luôn trên cây
        if (meta.kind === 'folder' && !expanded) onToggle?.()
      }}
      className={cn(
        'group/row relative flex h-8 cursor-pointer items-center gap-1 rounded-md pr-1 text-sm transition-colors select-none',
        active ? 'bg-sidebar-accent font-medium text-foreground' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70',
        dragging && 'opacity-40',
        dropZone === 'inside' && 'bg-ink-soft ring-1 ring-ink/40',
        dropZone === 'link' && 'bg-ink-soft outline-1 outline-offset-[-1px] outline-dashed outline-ink/60',
      )}
      style={{ paddingLeft: 4 + depth * 14 }}
    >
      {dropZone === 'before' && <span className="absolute inset-x-1 -top-px h-0.5 rounded bg-ink" />}
      {dropZone === 'after' && <span className="absolute inset-x-1 -bottom-px h-0.5 rounded bg-ink" />}
      <button
        onClick={(e) => {
          e.stopPropagation()
          onToggle?.()
        }}
        className={cn(
          'grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-foreground/10',
          !onToggle && 'invisible',
        )}
        aria-label={expanded ? 'Thu gọn' : 'Mở rộng'}
        tabIndex={-1}
      >
        <ChevronRight className={cn('size-3.5 transition-transform duration-150', expanded && 'rotate-90', !hasChildren && 'opacity-40')} />
      </button>
      <PageIcon meta={meta} size={15} open={expanded} />
      <span className="ml-1 min-w-0 flex-1 truncate">{pageTitle(meta)}</span>
      {spaceColor && (
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded px-1 text-[11px] text-muted-foreground group-hover/row:hidden"
          title="Thư mục này cũng là một không gian (cùng một thư mục, không phải bản sao)"
        >
          <span className="size-2 rounded-[2px]" style={{ background: spaceColor }} />
          Không gian
        </span>
      )}
      {dropZone === 'link' && (
        <span className="pointer-events-none inline-flex shrink-0 items-center gap-1 rounded-full bg-background px-1.5 text-[11px] text-ink shadow-card">
          <Link2 className="size-3" /> Liên kết
        </span>
      )}
      <div className="flex items-center opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100">
        <RowMenu meta={meta} />
        {onAddChild && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onAddChild()
            }}
            tabIndex={-1}
            className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            aria-label="Thêm trang con"
            title="Thêm trang con"
          >
            <Plus className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
})

function RowMenu({ meta }: { meta: PageMeta }) {
  const { openTemplates } = useShell()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<ItemDialog>(null)
  const { makeSpace, dialog: spaceDialog } = useMakeSpace()
  const isSpace = useIsSpace(meta.id)
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          onClick={(e) => e.stopPropagation()}
          data-row-menu
          ref={triggerRef}
          // nằm trong dòng cây: không chiếm một điểm dừng Tab cho mỗi trang; mở bằng Shift+F10 / chuột phải từ dòng
          tabIndex={-1}
          className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
          aria-label={`Thao tác với ${pageTitle(meta)}`}
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-60"
        onClick={(e) => e.stopPropagation()}
        // đóng menu → trả focus về dòng cây (nút “…” không nằm trong thứ tự Tab)
        onCloseAutoFocus={(e) => {
          const item = triggerRef.current?.closest<HTMLElement>('[role="treeitem"]')
          if (item && !dialog) {
            e.preventDefault()
            item.focus()
          }
        }}
      >
        <DropdownMenuItem onSelect={() => openPage(meta.id)}>
          <ArrowUpRight /> Mở
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setDialog('rename')}>
          <Pencil /> Đổi tên…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => toggleFavorite(meta)}>
          <Star /> {meta.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
        </DropdownMenuItem>
        {canShare && (
          <DropdownMenuItem onSelect={() => setDialog('share')}>
            <Share2 /> Chia sẻ…
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {meta.kind !== 'notebook' && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Plus /> Thêm vào bên trong
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-52">
              <DropdownMenuItem onSelect={() => newPage('doc', meta.id)}>
                <FilePlus2 /> Trang
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => newPage('notebook', meta.id)}>
                <NotebookPen /> Sổ viết tay
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => newPage('folder', meta.id)}>
                <FolderPlus /> Thư mục
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openTemplates(meta.id)}>
                <LayoutTemplate /> Từ mẫu ghi chú…
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuItem onSelect={() => setDialog('move')}>
          <FolderInput /> Chuyển đến…
        </DropdownMenuItem>
        <LinkMenuItems meta={meta} />
        {meta.kind === 'folder' &&
          (isSpace ? (
            <DropdownMenuItem onSelect={() => goSubject(meta.id)}>
              <SpaceIcon /> Mở trang không gian
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => void makeSpace(meta.id)}>
              <SpaceIcon /> Biến thành không gian…
            </DropdownMenuItem>
          ))}
        <DropdownMenuItem
          onSelect={async () => {
            const id = await duplicatePage(meta.id)
            if (id) openPage(id)
          }}
        >
          <Copy /> Nhân bản
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void trashWithUndo(meta)}>
          <Trash2 /> Chuyển vào thùng rác
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <ItemDialogs meta={meta} open={dialog} onClose={() => setDialog(null)} />
    {spaceDialog}
    </>
  )
}

/** Thư mục này có đang là không gian không (đọc thẳng một bản ghi → không tốn truy vấn cho dòng trang) */
function useIsSpace(id: string) {
  const rec = useLiveQuery(() => db.items.get(subjectIdFor(id)), [id])
  return !!rec && !rec.deleted
}

/** Tài khoản ở đáy thanh bên (giống Slack, Linear, Notion…): ảnh, tên, trạng thái đồng bộ */
function AccountMenu() {
  const { user, profile } = useAuth()
  const { openSettings } = useShell()
  const name = user ? profile?.display_name || user.email || '' : 'Khách'
  const sub = user ? (profile?.display_name ? user.email : null) : cloudEnabled ? 'Chưa đăng nhập' : 'Lưu trên máy này'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex h-11 w-full min-w-0 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent">
          {user ? (
            <Avatar name={name} url={profile?.avatar_url} size={28} />
          ) : (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sidebar-accent text-muted-foreground ring-1 ring-sidebar-border">
              <UserRound className="size-4" />
            </span>
          )}
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium text-foreground">{name}</span>
            {sub && <span className="block truncate text-[11px] text-muted-foreground">{sub}</span>}
          </span>
          <SyncBadge compact />
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-(--radix-dropdown-menu-trigger-width) min-w-60">
        {user ? (
          <>
            <div className="flex items-center gap-2.5 px-2 py-2">
              <Avatar name={name} url={profile?.avatar_url} size={32} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{profile?.display_name || 'Chưa đặt tên'}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openSettings('account')}>
              <UserRound /> Tài khoản
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('sync')}>
              <Cloud /> Đồng bộ & dữ liệu
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('appearance')}>
              <Palette /> Giao diện
            </DropdownMenuItem>
          </>
        ) : (
          <>
            {cloudEnabled && (
              <>
                <div className="px-2 py-2 text-xs leading-relaxed text-muted-foreground">
                  Ghi chú đang chỉ lưu trên trình duyệt này. Đăng nhập để đồng bộ trên mọi thiết bị.
                </div>
                <DropdownMenuItem onSelect={() => navigate('/signup')}>
                  <UserPlus /> Tạo tài khoản miễn phí
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate('/login')}>
                  <LogIn /> Đăng nhập
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onSelect={() => openSettings('sync')}>
              <HardDrive /> Sao lưu dữ liệu
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('appearance')}>
              <Palette /> Giao diện
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
