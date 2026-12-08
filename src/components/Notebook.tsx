import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, FilePlus2, Hand, Minus, Plus, Trash2 } from 'lucide-react'
import { db, newSheet, type NotebookData, type PageMeta, type Paper, type Stroke } from '@/db'
import { InkSurface } from '@/ink/InkSurface'
import { PdfLayer } from '@/ink/pdf'
import { PAPERS } from '@/ink/render'
import { ToolDock, useInkTools } from '@/ink/tools'
import { toast } from '@/lib/app'
import { onRemoteContent } from '@/sync/engine'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Topbar } from './Topbar'

const ZOOM_MIN = 0.4
const ZOOM_MAX = 3

export function NotebookView({ meta }: { meta: PageMeta }) {
  const pageId = meta.id
  const [nb, setNb] = useState<NotebookData | null>(null)
  const nbRef = useRef<NotebookData | null>(null)
  const past = useRef<NotebookData[]>([])
  const future = useRef<NotebookData[]>([])
  const [, setHistTick] = useState(0)
  const tools = useInkTools()
  const { settings, update: updateTools } = tools

  /* ---------- Tải & lưu ---------- */
  useEffect(() => {
    let alive = true
    setNb(null)
    past.current = []
    future.current = []
    db.contents.get(pageId).then((c) => {
      if (!alive) return
      const data = c?.notebook ?? { paper: 'lined' as Paper, sheets: [newSheet()] }
      nbRef.current = data
      setNb(data)
    })
    return () => {
      alive = false
    }
  }, [pageId])

  // Thiết bị khác vừa sửa sổ này → nạp bản mới
  useEffect(
    () =>
      onRemoteContent(async (ids) => {
        if (!ids.has(pageId) || dirty.current) return
        const c = await db.contents.get(pageId)
        if (!c?.notebook) return
        nbRef.current = c.notebook
        setNb(c.notebook)
      }),
    [pageId],
  )

  const saveTimer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const flush = useCallback(() => {
    if (!dirty.current || !nbRef.current) return
    dirty.current = false
    clearTimeout(saveTimer.current)
    const data = nbRef.current
    db.contents.update(pageId, { notebook: data })
    db.pages.update(pageId, { updatedAt: Date.now() })
  }, [pageId])

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      flush()
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [flush])

  const commit = useCallback(
    (fn: (cur: NotebookData) => NotebookData) => {
      const cur = nbRef.current
      if (!cur) return
      const next = fn(cur)
      past.current.push(cur)
      if (past.current.length > 200) past.current.shift()
      future.current = []
      nbRef.current = next
      setNb(next)
      setHistTick((t) => t + 1)
      dirty.current = true
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(flush, 600)
    },
    [flush],
  )

  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev || !nbRef.current) return
    future.current.push(nbRef.current)
    nbRef.current = prev
    setNb(prev)
    setHistTick((t) => t + 1)
    dirty.current = true
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flush, 600)
  }, [flush])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next || !nbRef.current) return
    past.current.push(nbRef.current)
    nbRef.current = next
    setNb(next)
    setHistTick((t) => t + 1)
    dirty.current = true
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flush, 600)
  }, [flush])

  // Callback ổn định cho từng trang → trang không đổi thì không render lại
  const sheetHandlers = useRef(new Map<string, (s: Stroke[]) => void>())
  const handlerFor = useCallback(
    (sheetId: string) => {
      let h = sheetHandlers.current.get(sheetId)
      if (!h) {
        h = (strokes) => commit((cur) => ({ ...cur, sheets: cur.sheets.map((s) => (s.id === sheetId ? { ...s, strokes } : s)) }))
        sheetHandlers.current.set(sheetId, h)
      }
      return h
    },
    [commit],
  )

  const addSheetAfter = (index: number) =>
    commit((cur) => {
      const sheets = cur.sheets.slice()
      sheets.splice(index + 1, 0, newSheet())
      return { ...cur, sheets }
    })

  const removeSheet = (id: string) => {
    commit((cur) => ({ ...cur, sheets: cur.sheets.filter((s) => s.id !== id) }))
    toast('Đã xoá trang.', { label: 'Hoàn tác', run: undo })
  }

  const setPaper = (paper: Paper) => commit((cur) => ({ ...cur, paper }))

  /* ---------- Thu phóng ---------- */
  const deskRef = useRef<HTMLDivElement>(null)
  const [deskW, setDeskW] = useState(900)
  const [zoom, setZoom] = useState(1)
  const anchor = useRef<{ rx: number; ry: number; mx: number; my: number } | null>(null)

  useLayoutEffect(() => {
    const el = deskRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setDeskW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const zoomTo = useCallback((z: number, mx?: number, my?: number) => {
    const el = deskRef.current
    if (!el) return
    const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
    const px = mx ?? el.clientWidth / 2
    const py = my ?? el.clientHeight / 2
    anchor.current = {
      rx: (el.scrollLeft + px) / Math.max(1, el.scrollWidth),
      ry: (el.scrollTop + py) / Math.max(1, el.scrollHeight),
      mx: px,
      my: py,
    }
    setZoom(nz)
  }, [])

  // Giữ nguyên điểm dưới con trỏ khi thu phóng
  useLayoutEffect(() => {
    const el = deskRef.current
    const a = anchor.current
    if (!el || !a) return
    anchor.current = null
    el.scrollLeft = a.rx * el.scrollWidth - a.mx
    el.scrollTop = a.ry * el.scrollHeight - a.my
  }, [zoom])

  useEffect(() => {
    const el = deskRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      setZoom((z) => {
        const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * Math.exp(-e.deltaY * 0.008)))
        anchor.current = {
          rx: (el.scrollLeft + e.clientX - r.left) / el.scrollWidth,
          ry: (el.scrollTop + e.clientY - r.top) / el.scrollHeight,
          mx: e.clientX - r.left,
          my: e.clientY - r.top,
        }
        return nz
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [nb === null])

  const baseW = Math.max(280, Math.min(deskW - 48, 860))
  const displayW = Math.round(baseW * zoom)

  /* ---------- Phím tắt ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable="true"]')) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        zoomTo(zoom * 1.15)
      } else if (mod && e.key === '-') {
        e.preventDefault()
        zoomTo(zoom / 1.15)
      } else if (mod && e.key === '0') {
        e.preventDefault()
        zoomTo(1)
      } else if (!mod && !e.altKey) {
        const k = e.key.toLowerCase()
        if (k === 'p') updateTools((s) => ({ ...s, tool: 'pen' }))
        else if (k === 'h') updateTools((s) => ({ ...s, tool: 'highlighter' }))
        else if (k === 'e') updateTools((s) => ({ ...s, tool: 'eraser' }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, zoom, zoomTo, updateTools])

  const onPenDetected = useCallback(() => {
    if (tools.st.penOnly) return
    updateTools((s) => ({ ...s, penOnly: true }))
    toast('Đã nhận bút cảm ứng: bút để viết, ngón tay để cuộn.', {
      label: 'Tắt',
      run: () => updateTools((s) => ({ ...s, penOnly: false })),
    })
  }, [tools.st.penOnly, updateTools])

  const paperLabel = useMemo(() => PAPERS.find((p) => p.id === nb?.paper)?.label, [nb?.paper])

  return (
    <div className="relative flex h-full min-w-0 flex-col bg-desk">
      <Topbar
        meta={meta}
        right={
          nb && (
            <>
              {!nb.pdfId && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="hidden text-muted-foreground sm:inline-flex">
                      Giấy {paperLabel?.toLowerCase()} <ChevronDown className="opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    {PAPERS.map((p) => (
                      <DropdownMenuItem key={p.id} onSelect={() => setPaper(p.id)}>
                        <PaperSwatch paper={p.id} />
                        {p.label}
                        {nb.paper === p.id && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <div className="flex items-center rounded-lg" role="group" aria-label="Thu phóng">
                <Button variant="ghost" size="icon-sm" onClick={() => zoomTo(zoom / 1.2)} aria-label="Thu nhỏ">
                  <Minus />
                </Button>
                <button
                  onClick={() => zoomTo(1)}
                  className="h-7 min-w-12 rounded-md px-1 text-xs tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Về 100%"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <Button variant="ghost" size="icon-sm" onClick={() => zoomTo(zoom * 1.2)} aria-label="Phóng to">
                  <Plus />
                </Button>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={tools.st.penOnly}
                    aria-label="Chỉ vẽ bằng bút"
                    className={cn(tools.st.penOnly && 'bg-ink-soft text-ink hover:bg-ink-soft hover:text-ink')}
                    onClick={() => updateTools((s) => ({ ...s, penOnly: !s.penOnly }))}
                  >
                    <Hand />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-60">
                  {tools.st.penOnly
                    ? 'Đang bật: chỉ bút mới vẽ, ngón tay dùng để cuộn.'
                    : 'Đang tắt: ngón tay cũng vẽ được. Bật khi dùng Apple Pencil hoặc S Pen.'}
                </TooltipContent>
              </Tooltip>
            </>
          )
        }
      />

      <div ref={deskRef} className="thin-scroll relative min-h-0 flex-1 overflow-auto overscroll-contain">
        {nb ? (
          <div className="mx-auto flex flex-col items-center gap-2 px-6 pt-6 pb-36" style={{ width: displayW + 48 }}>
            {nb.sheets.map((s, i) => (
              <section key={s.id} aria-label={`Trang ${i + 1}`} className="group/sheet flex w-full flex-col items-center">
                <div className="overflow-hidden rounded-[3px] shadow-sheet" style={{ width: displayW }}>
                  <InkSurface
                    width={s.width}
                    height={s.height}
                    displayWidth={displayW}
                    strokes={s.strokes}
                    onChange={handlerFor(s.id)}
                    settings={settings}
                    paper={s.pdfPage ? undefined : (s.paper ?? nb.paper)}
                    onPenDetected={onPenDetected}
                    background={
                      nb.pdfId && s.pdfPage ? (
                        <PdfLayer pdfId={nb.pdfId} pageNum={s.pdfPage} displayWidth={displayW} />
                      ) : undefined
                    }
                  />
                </div>
                <div className="flex h-9 w-full items-center justify-between px-1 text-xs text-muted-foreground" style={{ maxWidth: displayW }}>
                  <span className="tabular-nums">
                    {i + 1} / {nb.sheets.length}
                  </span>
                  <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/sheet:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                    <Button variant="ghost" size="xs" onClick={() => addSheetAfter(i)}>
                      <FilePlus2 /> Chèn trang sau
                    </Button>
                    {nb.sheets.length > 1 && (
                      <Button variant="ghost" size="icon-xs" onClick={() => removeSheet(s.id)} aria-label={`Xoá trang ${i + 1}`}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </div>
              </section>
            ))}
            <button
              onClick={() => addSheetAfter(nb.sheets.length - 1)}
              className="mt-2 flex h-24 items-center justify-center gap-2 rounded-md border-2 border-dashed border-foreground/10 text-sm text-muted-foreground transition-colors hover:border-ink/40 hover:bg-ink-soft hover:text-ink"
              style={{ width: displayW }}
            >
              <Plus className="size-4" /> Thêm trang
            </button>
          </div>
        ) : (
          <div className="mx-auto mt-6 animate-pulse rounded-[3px] bg-paper/60 shadow-sheet" style={{ width: displayW, height: displayW * 1.414 }} />
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="pointer-events-auto max-w-full animate-in fade-in slide-in-from-bottom-3 duration-300">
          <ToolDock
            tools={tools}
            onUndo={undo}
            onRedo={redo}
            canUndo={past.current.length > 0}
            canRedo={future.current.length > 0}
          />
        </div>
      </div>
    </div>
  )
}

function PaperSwatch({ paper }: { paper: Paper }) {
  const bg =
    paper === 'lined'
      ? 'repeating-linear-gradient(#fff 0 5px, #c9d3e6 5px 6px)'
      : paper === 'grid'
        ? 'linear-gradient(#c9d3e6 1px, transparent 1px) 0 0/6px 6px, linear-gradient(90deg, #c9d3e6 1px, #fff 1px) 0 0/6px 6px'
        : paper === 'dotted'
          ? 'radial-gradient(#9aa1b1 0.9px, #fff 1px) 0 0/6px 6px'
          : '#fff'
  return <span className="size-5 rounded-sm border border-black/10" style={{ background: bg }} />
}
