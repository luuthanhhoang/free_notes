import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, FilePlus2, Trash2, X } from 'lucide-react'
import type { NotebookData, Paper, Sheet } from '@/db'
import './model'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { drawPaper } from './paper'
import { drawAll } from './render'
import { PdfLayer } from './pdf'
import { ItemsLayer } from './items'

const THUMB_W = 132

/** Ảnh thu nhỏ một trang: giấy + nét mực vẽ chung trên một canvas, chỉ khi nhìn thấy */
export const SheetThumb = memo(function SheetThumb({
  sheet,
  paper,
  pdfId,
  width = THUMB_W,
  ownerId,
}: {
  sheet: Sheet
  paper?: Paper
  pdfId?: string
  width?: number
  ownerId?: string
}) {
  const THUMB_W = width
  const ref = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const h = Math.round((THUMB_W * sheet.height) / sheet.width)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '300px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !visible) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    c.width = Math.round(THUMB_W * dpr)
    c.height = Math.round(h * dpr)
    const ctx = c.getContext('2d')!
    const k = c.width / sheet.width
    ctx.setTransform(k, 0, 0, k, 0, 0)
    if (!sheet.pdfPage) drawPaper(ctx, paper, sheet.width, sheet.height, 2.2)
    drawAll(ctx, sheet.strokes)
  }, [visible, sheet, paper, h, THUMB_W])

  return (
    <div className="relative overflow-hidden rounded-[2px] bg-paper" style={{ width: THUMB_W, height: h }}>
      {pdfId && sheet.pdfPage && visible && (
        <div className="absolute inset-0 [&>canvas]:size-full">
          <PdfLayer pdfId={pdfId} pageNum={sheet.pdfPage} displayWidth={THUMB_W} ownerId={ownerId} />
        </div>
      )}
      {visible && !!sheet.items?.length && (
        <div className="absolute inset-0 [&>.ink-items]:absolute [&>.ink-items]:inset-0">
          <ItemsLayer items={sheet.items} ds={THUMB_W / sheet.width} />
        </div>
      )}
      <canvas ref={ref} className="absolute inset-0 size-full mix-blend-multiply" />
    </div>
  )
})

export function PagesPanel({
  nb,
  current,
  onJump,
  onMove,
  onInsertAfter,
  onDuplicate,
  onRemove,
  onClose,
}: {
  nb: NotebookData
  current: number
  onJump: (index: number) => void
  onMove: (from: number, to: number) => void
  onInsertAfter: (index: number) => void
  onDuplicate: (index: number) => void
  onRemove: (index: number) => void
  onClose: () => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  // Giữ trang hiện tại luôn trong tầm nhìn của danh sách
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <aside
      aria-label="Danh sách trang"
      className="flex h-full w-[184px] shrink-0 flex-col border-r bg-background/70 backdrop-blur-md max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:shadow-2xl animate-in fade-in slide-in-from-left-4 duration-200"
    >
      <div className="flex h-11 shrink-0 items-center justify-between pl-4 pr-2 text-sm">
        <span className="font-medium">
          <span className="tabular-nums">{nb.sheets.length}</span> trang
        </span>
        <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Đóng danh sách trang">
          <X />
        </Button>
      </div>
      <p id="pages-move-hint" className="sr-only">
        Alt cùng mũi tên lên xuống để đổi chỗ trang.
      </p>
      <div ref={listRef} className="thin-scroll flex-1 overflow-y-auto px-2 pb-6" role="list">
        {nb.sheets.map((s, i) => (
          <ContextMenu key={s.id}>
            <ContextMenuTrigger asChild>
              <div
                role="listitem"
                data-index={i}
                draggable
                onDragStart={(e) => {
                  setDrag(i)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', String(i))
                }}
                onDragOver={(e) => {
                  if (drag === null) return
                  e.preventDefault()
                  const r = e.currentTarget.getBoundingClientRect()
                  setOver(e.clientY < r.top + r.height / 2 ? i : i + 1)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag !== null && over !== null) {
                    const to = over > drag ? over - 1 : over
                    if (to !== drag) onMove(drag, to)
                  }
                  setDrag(null)
                  setOver(null)
                }}
                onDragEnd={() => {
                  setDrag(null)
                  setOver(null)
                }}
                className="relative py-1.5"
              >
                {over === i && drag !== null && <DropLine top />}
                {over === i + 1 && drag !== null && i === nb.sheets.length - 1 && <DropLine />}
                <button
                  onClick={() => onJump(i)}
                  // Bàn phím thay kéo thả: Alt + ↑/↓ đổi chỗ trang
                  onKeyDown={(e) => {
                    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                    e.preventDefault()
                    const to = i + (e.key === 'ArrowUp' ? -1 : 1)
                    if (to < 0 || to >= nb.sheets.length) return
                    onMove(i, to)
                    setTimeout(() => listRef.current?.querySelector<HTMLElement>(`[data-index="${to}"] button`)?.focus(), 60)
                  }}
                  aria-current={current === i ? 'page' : undefined}
                  aria-label={`Tới trang ${i + 1}`}
                  aria-describedby="pages-move-hint"
                  className={cn(
                    'group/thumb flex w-full flex-col items-center gap-1.5 rounded-lg p-1.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                    drag === i && 'opacity-40',
                  )}
                >
                  <span
                    className={cn(
                      'rounded-[3px] shadow-sheet ring-offset-2 ring-offset-background transition-shadow',
                      current === i ? 'ring-2 ring-ink' : 'ring-0',
                    )}
                  >
                    <SheetThumb sheet={s} paper={s.pdfPage ? undefined : (s.paper ?? nb.paper)} pdfId={nb.pdfId} />
                  </span>
                  <span className={cn('text-xs tabular-nums', current === i ? 'font-medium text-ink' : 'text-muted-foreground')}>
                    {i + 1}
                    {s.bookmark && <span className="ml-1 text-ink" title={s.bookmark}>· {s.bookmark}</span>}
                  </span>
                </button>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-48">
              <ContextMenuItem onSelect={() => onInsertAfter(i)}>
                <FilePlus2 /> Chèn trang sau
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onDuplicate(i)}>
                <Copy /> Nhân bản trang
              </ContextMenuItem>
              {nb.sheets.length > 1 && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem variant="destructive" onSelect={() => onRemove(i)}>
                    <Trash2 /> Xoá trang
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuContent>
          </ContextMenu>
        ))}
      </div>
    </aside>
  )
}

const DropLine = ({ top }: { top?: boolean }) => (
  <span
    aria-hidden
    className={cn('absolute inset-x-2 z-10 h-0.5 rounded-full bg-ink', top ? '-top-px' : '-bottom-px')}
  />
)
