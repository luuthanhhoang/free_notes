import { Fragment, lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Copy, FolderInput, History, MoreHorizontal, Sprout, PanelLeft, Star, Trash2 } from 'lucide-react'
import { db, duplicatePage, trashPage, type PageMeta } from '@/db'
import { goFocus, goHome, openPage, pageTitle, relativeTime, restoreAndOpen, toast, usePages, useRoute } from '@/lib/app'
import { canGoBack, goBack } from '@/lib/router'
import { isStandalone, isTouch } from '@/pwa/env'
import { startFocus, useFocus } from '@/focus/store'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PageIcon, useShell } from './shell'
import { SharePopover } from './SharePopover'
import { ItemDialogs, type ItemDialog } from './ItemActions'
import { LinkMenuItems } from '@/links/LinkMenu'
import { UsedIn } from '@/links/UsedIn'

const VersionHistory = lazy(() => import('./VersionHistory'))

/** Bắt đầu tập trung với trang đang mở (tên trang thành nội dung phiên) */
function FocusHere({ meta }: { meta: PageMeta }) {
  const { s } = useFocus()
  const here = s.phase === 'focus' && s.pageId === meta.id
  if (s.phase !== 'idle' && !here) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn(here && 'text-emerald-700 dark:text-emerald-400')}
          aria-label="Tập trung với trang này"
          onClick={() => (here ? goFocus() : startFocus({ label: pageTitle(meta), pageId: meta.id }))}
        >
          <Sprout />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{here ? 'Đang tập trung với trang này' : 'Tập trung với trang này'}</TooltipContent>
    </Tooltip>
  )
}

/** Khi mở từ màn hình chính không có nút Back của trình duyệt → tự có nút quay lại */
function BackButton() {
  const route = useRoute()
  if (route.name === 'home' || !isStandalone() || !isTouch()) return null
  return (
    <Button variant="ghost" size="icon-sm" onClick={goBack} aria-label={canGoBack() ? 'Quay lại' : 'Về trang chủ'}>
      <ChevronLeft />
    </Button>
  )
}

export function SidebarToggle() {
  const { sidebarOpen, toggleSidebar, isMobile } = useShell()
  return (
    <>
      <BackButton />
      {(!sidebarOpen || isMobile) && (
        <Button variant="ghost" size="icon-sm" onClick={toggleSidebar} aria-label="Mở thanh bên">
          <PanelLeft />
        </Button>
      )}
    </>
  )
}

export function Topbar({ meta, right, menuItems }: { meta: PageMeta; right?: ReactNode; menuItems?: ReactNode }) {
  const pages = usePages()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [itemDialog, setItemDialog] = useState<ItemDialog>(null)

  const crumbs = useMemo(() => {
    if (!pages) return [meta]
    const byId = new Map(pages.map((p) => [p.id, p]))
    const out: PageMeta[] = []
    let cur: PageMeta | undefined = byId.get(meta.id) ?? meta
    let guard = 0
    while (cur && guard++ < 20) {
      out.unshift(cur)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
    return out
  }, [pages, meta])

  const shown = crumbs.length > 3 ? [crumbs[0], null, ...crumbs.slice(-2)] : crumbs

  const onTrash = async () => {
    await trashPage(meta.id)
    goHome()
    toast(`Đã chuyển “${pageTitle(meta)}” vào thùng rác.`, { label: 'Hoàn tác', run: () => restoreAndOpen(meta.id) })
  }

  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-transparent bg-background/80 px-3 backdrop-blur-md">
      <SidebarToggle />
      {/* Trang văn bản có h1 riêng (ô tiêu đề); sổ viết tay và thư mục thì đặt h1 ẩn cho trình đọc màn hình */}
      {meta.kind !== 'doc' && <h1 className="sr-only">{pageTitle(meta)}</h1>}
      <nav aria-label="Vị trí trang" className="flex min-w-0 flex-1 items-center gap-0.5 text-sm">
        {shown.map((c, i) => (
          <Fragment key={c ? c.id : 'ellipsis'}>
            {i > 0 && <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground/60', 'hidden sm:block')} />}
            {c ? (
              <button
                onClick={() => openPage(c.id)}
                aria-current={c.id === meta.id ? 'page' : undefined}
                className={cn(
                  'flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-accent',
                  c.id === meta.id ? 'text-foreground' : 'hidden text-muted-foreground sm:flex',
                )}
              >
                <PageIcon meta={c} size={14} />
                <span className="truncate max-w-48">{pageTitle(c)}</span>
              </button>
            ) : (
              <span className="hidden px-1 text-muted-foreground sm:inline">…</span>
            )}
          </Fragment>
        ))}
        <span className="ml-1.5 flex min-w-0 shrink">
          <UsedIn meta={meta} pages={pages} />
        </span>
      </nav>

      {/* Màn hẹp (điện thoại dọc): nhiều nút hơn chỗ → cuộn ngang thay vì tràn khỏi màn hình */}
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto py-1">
        {right}
        <span className="hidden px-2 text-xs text-muted-foreground lg:inline">Sửa {relativeTime(meta.updatedAt)}</span>
        {meta.kind !== 'folder' && <FocusHere meta={meta} />}
        <SharePopover meta={meta} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={!!meta.favorite}
              aria-label={meta.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
              onClick={() => db.pages.update(meta.id, { favorite: meta.favorite ? 0 : 1 })}
            >
              <Star className={cn(meta.favorite && 'fill-amber-400 text-amber-400')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{meta.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Thêm thao tác">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              Tạo {new Date(meta.createdAt).toLocaleDateString('vi-VN')}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={async () => {
                const id = await duplicatePage(meta.id)
                if (id) openPage(id)
              }}
            >
              <Copy /> Nhân bản
            </DropdownMenuItem>
            {meta.kind !== 'folder' && (
              <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                <History /> Lịch sử phiên bản
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => setItemDialog('move')}>
              <FolderInput /> Chuyển đến…
            </DropdownMenuItem>
            <LinkMenuItems meta={meta} />
            {menuItems}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onTrash}>
              <Trash2 /> Chuyển vào thùng rác
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ItemDialogs meta={meta} open={itemDialog} onClose={() => setItemDialog(null)} />
      {historyOpen && (
        <Suspense fallback={null}>
          <VersionHistory meta={meta} open={historyOpen} onOpenChange={setHistoryOpen} />
        </Suspense>
      )}
    </header>
  )
}
