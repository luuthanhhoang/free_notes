import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ClipboardPaste, FileDown, FilePlus2, GalleryVerticalEnd, Hand, Loader2, Minus, Plus, Trash2 } from 'lucide-react'
import { nanoid } from 'nanoid'
import { db, newSheet, type NotebookData, type PageMeta, type Paper, type Recording, type Sheet, type SheetItem, type Stroke } from '@/db'
import { InkSurface, selectAfterInsert } from '@/ink/InkSurface'
import { makeImageItem, storeImage } from '@/ink/items'
import { cloneClip, getInkClip, useInkClip } from '@/ink/clipboard'
import { PdfLayer } from '@/ink/pdf'
import { PAPERS } from '@/ink/render'
import { PagesPanel } from '@/ink/PagesPanel'
import { ToolDock, useInkTools } from '@/ink/tools'
import { useDeskGestures } from '@/ink/useDeskGestures'
import { pageTitle, readLocal, toast, writeLocal } from '@/lib/app'
import { onRemoteContent } from '@/sync/engine'
import { onContentReplaced, saveWithHistory } from '@/lib/versions'
import { PlayerBar, RecordButton, fmtTime, useRecorder } from '@/ink/audio'
import { scheduleOcr } from '@/ink/ocr'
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
      {
        const reload = async () => {
          const c = await db.contents.get(pageId)
          if (!c?.notebook) return
          nbRef.current = c.notebook
          setNb(c.notebook)
        }
        const offRemote = onRemoteContent((ids) => ids.has(pageId) && !dirty.current && reload())
        const offReplaced = onContentReplaced((id) => {
          if (id !== pageId) return
          dirty.current = false
          clearTimeout(saveTimer.current)
          reload()
        })
        return () => {
          offRemote()
          offReplaced()
        }
      },
    [pageId],
  )

  const saveTimer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const flush = useCallback(() => {
    if (!dirty.current || !nbRef.current) return
    dirty.current = false
    clearTimeout(saveTimer.current)
    const data = nbRef.current
    saveWithHistory(pageId, () => db.contents.update(pageId, { notebook: data }))
    scheduleOcr()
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
  const sheetHandlers = useRef(new Map<string, (s: Stroke[], items?: SheetItem[]) => void>())
  const handlerFor = useCallback(
    (sheetId: string) => {
      let h = sheetHandlers.current.get(sheetId)
      if (!h) {
        h = (strokes, items) =>
          commit((cur) => ({
            ...cur,
            sheets: cur.sheets.map((s) => (s.id === sheetId ? { ...s, strokes, ...(items ? { items } : null) } : s)),
          }))
        sheetHandlers.current.set(sheetId, h)
      }
      return h
    },
    [commit],
  )

  /** Chèn trang mới; mặc định dùng cùng mẫu giấy với trang đứng trước */
  const addSheetAfter = (index: number, paper?: Paper) =>
    commit((cur) => {
      const sheets = cur.sheets.slice()
      const prev = cur.sheets[index]
      const inherit = prev && !prev.pdfPage ? prev.paper : undefined
      sheets.splice(index + 1, 0, newSheet(paper ?? inherit))
      return { ...cur, sheets }
    })

  const duplicateSheet = (index: number) =>
    commit((cur) => {
      const src = cur.sheets[index]
      const copy: Sheet = {
        ...src,
        id: nanoid(10),
        strokes: src.strokes.map((st) => ({ ...st, id: nanoid(10) })),
        items: src.items?.map((it) => ({ ...it, id: nanoid(10) })),
      }
      const sheets = cur.sheets.slice()
      sheets.splice(index + 1, 0, copy)
      return { ...cur, sheets }
    })

  const moveSheet = (from: number, to: number) =>
    commit((cur) => {
      const sheets = cur.sheets.slice()
      const [it] = sheets.splice(from, 1)
      sheets.splice(to, 0, it)
      return { ...cur, sheets }
    })

  const removeSheet = (id: string) => {
    commit((cur) => ({ ...cur, sheets: cur.sheets.filter((s) => s.id !== id) }))
    toast('Đã xoá trang.', { label: 'Hoàn tác', run: undo })
  }

  /** Đổi mẫu giấy cho cả sổ (bỏ lựa chọn riêng của từng trang) */
  const setPaper = (paper: Paper) =>
    commit((cur) => ({ ...cur, paper, sheets: cur.sheets.map((s) => (s.paper && !s.pdfPage ? { ...s, paper: undefined } : s)) }))

  /* ---------- Danh sách trang & trang hiện tại ---------- */
  // Màn hình hẹp: bảng trang đè lên nội dung nên luôn đóng khi mở sổ
  const [pagesOpen, setPagesOpen] = useState(
    () => window.innerWidth >= 768 && readLocal('fn:pages-panel', { open: window.innerWidth >= 1100 }).open,
  )
  const togglePages = () =>
    setPagesOpen((o) => {
      writeLocal('fn:pages-panel', { open: !o })
      return !o
    })
  const [current, setCurrent] = useState(0)
  const scrollRaf = useRef(0)
  const onDeskScroll = () => {
    if (scrollRaf.current) return
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0
      const el = deskRef.current
      if (!el) return
      const mid = el.scrollTop + el.clientHeight * 0.4
      const secs = el.querySelectorAll<HTMLElement>('[data-sheet]')
      let idx = 0
      for (let i = 0; i < secs.length; i++) {
        if (secs[i].offsetTop <= mid) idx = i
        else break
      }
      setCurrent(idx)
    })
  }
  const jumpTo = (i: number) => {
    const el = deskRef.current?.querySelector<HTMLElement>(`[data-sheet="${i}"]`)
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    if (window.innerWidth < 768) setPagesOpen(false)
  }

  /* ---------- Chèn ảnh: nút, dán (⌘V), kéo thả ---------- */
  const imageInput = useRef<HTMLInputElement>(null)
  const insertImages = async (files: File[], sheetIndex?: number, at?: { x: number; y: number }) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    const data = nbRef.current
    if (!imgs.length || !data) return
    const idx = Math.min(sheetIndex ?? current, data.sheets.length - 1)
    const sheet = data.sheets[idx]
    // Mặc định đặt ảnh giữa phần trang đang nhìn thấy
    let cx = sheet.width / 2
    let cy = sheet.height / 3
    if (!at) {
      const surf = deskRef.current?.querySelector<HTMLElement>(`[data-sheet="${idx}"] .ink-surface`)
      const desk = deskRef.current?.getBoundingClientRect()
      if (surf && desk) {
        const r = surf.getBoundingClientRect()
        const mid = (Math.max(r.top, desk.top) + Math.min(r.bottom, desk.bottom)) / 2
        cy = ((mid - r.top) * sheet.height) / r.height
      }
    } else {
      cx = at.x
      cy = at.y
    }
    try {
      const made: ReturnType<typeof makeImageItem>[] = []
      for (let i = 0; i < imgs.length; i++) {
        const stored = await storeImage(imgs[i], imgs[i].name)
        made.push(makeImageItem(stored, sheet.width, sheet.height, cx + i * 24, cy + i * 24))
      }
      selectAfterInsert(made.map((m) => m.id))
      updateTools((s) => ({ ...s, tool: 'lasso' }))
      commit((cur) => ({
        ...cur,
        sheets: cur.sheets.map((s) => (s.id === sheet.id ? { ...s, items: [...(s.items ?? []), ...made] } : s)),
      }))
    } catch (err) {
      console.error(err)
      toast('Không đọc được ảnh này. Thử ảnh JPG hoặc PNG nhé.')
    }
  }
  /* ---------- Dán vùng chọn đã chép (có thể từ trang khác) ---------- */
  const lastSheet = useRef<number | null>(null)
  const inkClip = useInkClip()
  const pasteInk = () => {
    const c = getInkClip()
    const data = nbRef.current
    if (!c || !data) return
    // Trang vừa chạm nếu vẫn đang hiện trên màn hình, không thì trang đang xem
    let idx = current
    const last = lastSheet.current
    if (last !== null) {
      const sec = deskRef.current?.querySelector<HTMLElement>(`[data-sheet="${last}"]`)
      const desk = deskRef.current?.getBoundingClientRect()
      const r = sec?.getBoundingClientRect()
      if (r && desk && r.bottom > desk.top + 40 && r.top < desk.bottom - 40) idx = last
    }
    idx = Math.min(idx, data.sheets.length - 1)
    const sheet = data.sheets[idx]
    const { strokes, items } = cloneClip(c, c.sheetId === sheet.id ? 24 : 0)
    selectAfterInsert([...strokes.map((s) => s.id), ...items.map((it) => it.id)])
    updateTools((s) => ({ ...s, tool: 'lasso' }))
    commit((cur) => ({
      ...cur,
      sheets: cur.sheets.map((s) =>
        s.id === sheet.id
          ? { ...s, strokes: [...s.strokes, ...strokes], ...(items.length ? { items: [...(s.items ?? []), ...items] } : null) }
          : s,
      ),
    }))
  }

  const insertRef = useRef({ insertImages, pasteInk })
  insertRef.current = { insertImages, pasteInk }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
      if (files.length) {
        e.preventDefault()
        insertRef.current.insertImages(files)
        return
      }
      // Bộ nhớ tạm hệ thống còn đúng "dấu" của vùng chọn đã chép → dán nét/hộp chữ/ảnh
      const c = getInkClip()
      if (c && e.clipboardData?.getData('text/plain') === c.stamp) {
        e.preventDefault()
        insertRef.current.pasteInk()
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const [dropping, setDropping] = useState(false)
  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!dropping) setDropping(true)
  }
  const onDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    setDropping(false)
    const files = Array.from(e.dataTransfer.files)
    const sec = (e.target as HTMLElement).closest<HTMLElement>('[data-sheet]')
    const surf = sec?.querySelector<HTMLElement>('.ink-surface')
    const idx = sec ? Number(sec.dataset.sheet) : undefined
    const sheet = idx !== undefined ? nbRef.current?.sheets[idx] : undefined
    if (surf && sheet) {
      const r = surf.getBoundingClientRect()
      insertImages(files, idx, {
        x: ((e.clientX - r.left) * sheet.width) / r.width,
        y: ((e.clientY - r.top) * sheet.height) / r.height,
      })
    } else insertImages(files)
  }

  /* ---------- Xuất PDF ---------- */
  const [exporting, setExporting] = useState(false)
  const exportPdf = async () => {
    flush()
    const data = nbRef.current
    if (!data || exporting) return
    setExporting(true)
    try {
      const { exportNotebookPdf, downloadBlob } = await import('@/ink/exportPdf')
      const blob = await exportNotebookPdf(data, pageTitle(meta))
      const name = (pageTitle(meta).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'So tay') + '.pdf'
      downloadBlob(blob, name)
      toast(`Đã xuất “${name}”.`)
    } catch (err) {
      console.error(err)
      toast('Không xuất được PDF. Thử lại sau nhé.')
    } finally {
      setExporting(false)
    }
  }

  /* ---------- Thu phóng ---------- */
  const deskRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [deskW, setDeskW] = useState(900)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  /** điểm neo khi thu phóng: một vị trí trên một trang giấy, và chỗ nó phải nằm trên màn hình sau khi phóng */
  const anchor = useRef<{ sheet: string; fx: number; fy: number; mx: number; my: number } | null>(null)

  /** Neo theo trang giấy nằm dưới điểm (clientX, clientY); sau khi phóng, điểm đó sẽ nằm ở (toX, toY) */
  const anchorAt = (clientX: number, clientY: number, toX = clientX, toY = clientY) => {
    const el = deskRef.current
    if (!el) return
    const d = el.getBoundingClientRect()
    let best: { sheet: string; r: DOMRect } | null = null
    let bestDist = Infinity
    for (const sec of el.querySelectorAll<HTMLElement>('[data-sheet]')) {
      const surf = sec.querySelector<HTMLElement>('.ink-surface')
      if (!surf) continue
      const r = surf.getBoundingClientRect()
      const dist = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0
      if (dist < bestDist) {
        bestDist = dist
        best = { sheet: sec.dataset.sheet!, r }
      }
    }
    if (!best) return
    anchor.current = {
      sheet: best.sheet,
      fx: (clientX - best.r.left) / best.r.width,
      fy: (clientY - best.r.top) / best.r.height,
      mx: toX - d.left,
      my: toY - d.top,
    }
  }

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
    const d = el.getBoundingClientRect()
    anchorAtRef.current(d.left + (mx ?? el.clientWidth / 2), d.top + (my ?? el.clientHeight / 2))
    setZoom(nz)
  }, [])
  const anchorAtRef = useRef(anchorAt)
  anchorAtRef.current = anchorAt

  // Giữ nguyên điểm dưới con trỏ/ngón tay khi thu phóng; gỡ bản xem trước của cử chỉ chụm
  useLayoutEffect(() => {
    const el = deskRef.current
    if (contentRef.current) contentRef.current.style.transform = ''
    const a = anchor.current
    if (!el || !a) return
    anchor.current = null
    const surf = el.querySelector<HTMLElement>(`[data-sheet="${a.sheet}"] .ink-surface`)
    if (!surf) return
    const r = surf.getBoundingClientRect()
    const d = el.getBoundingClientRect()
    el.scrollLeft += r.left + a.fx * r.width - (d.left + a.mx)
    el.scrollTop += r.top + a.fy * r.height - (d.top + a.my)
  }, [zoom])

  /* Cử chỉ ngón tay: chụm để phóng, chạm hai/ba ngón để hoàn tác/làm lại, chạm đúp để đổi công cụ */
  useDeskGestures({
    deskRef,
    contentRef,
    enabled: nb !== null,
    clampScale: (s) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomRef.current * s)) / zoomRef.current,
    onPinchEnd: ({ scale, from, to }) => {
      const z = zoomRef.current
      const nz = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * scale)) * 100) / 100
      if (nz === z) {
        // không đổi mức phóng: chỉ kéo trang theo hai ngón
        if (contentRef.current) contentRef.current.style.transform = ''
        deskRef.current?.scrollBy(from.x - to.x, from.y - to.y)
        return
      }
      anchorAtRef.current(from.x, from.y, to.x, to.y)
      setZoom(nz)
    },
    onUndo: () => undoRef.current(),
    onRedo: () => redoRef.current(),
    onDoubleTap: () => {
      const st = toolsRef.current.st
      if (!st.penOnly || !st.fingerSwap) return
      toolsRef.current.swap()
      toast(`Đã đổi sang ${TOOL_NAMES[st.prevTool] ?? 'công cụ trước'}`)
    },
  })

  useEffect(() => {
    const el = deskRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      anchorAtRef.current(e.clientX, e.clientY)
      setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * Math.exp(-e.deltaY * 0.008))))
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
        else if (k === 'l') updateTools((s) => ({ ...s, tool: 'lasso' }))
        else if (k === 't') updateTools((s) => ({ ...s, tool: 'text' }))
        else if (k === 'k') updateTools((s) => ({ ...s, tool: 'laser' }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, zoom, zoomTo, updateTools])

  const undoRef = useRef(undo)
  undoRef.current = undo
  const redoRef = useRef(redo)
  redoRef.current = redo
  const toolsRef = useRef(tools)
  toolsRef.current = tools

  const onPenDetected = useCallback(() => {
    if (tools.st.penOnly) return
    updateTools((s) => ({ ...s, penOnly: true }))
    toast('Đã nhận bút cảm ứng: bút để viết, ngón tay để cuộn.', {
      label: 'Tắt',
      run: () => updateTools((s) => ({ ...s, penOnly: false })),
    })
  }, [tools.st.penOnly, updateTools])

  /* ---------- Ghi âm & nghe lại ---------- */
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const recorder = useRecorder(async (r) => {
    if (mounted.current) commit((cur) => ({ ...cur, recordings: [...(cur.recordings ?? []), r] }))
    else {
      // Đã rời sổ trong lúc ghi → gắn thẳng vào dữ liệu đã lưu
      const c = await db.contents.get(pageId)
      if (c?.notebook) await db.contents.update(pageId, { notebook: { ...c.notebook, recordings: [...(c.notebook.recordings ?? []), r] } })
    }
    toast(`Đã lưu bản ghi ${fmtTime(r.duration)}. Mở lại ở nút micro để nghe cùng nét chữ.`)
  })
  const [playing, setPlaying] = useState<Recording | null>(null)
  const [replayNow, setReplayNow] = useState(0)
  const [seekReq, setSeekReq] = useState<{ ms: number; n: number } | null>(null)
  const replay = useMemo(
    () => (playing ? { from: playing.startedAt, to: playing.startedAt + playing.duration, now: replayNow } : null),
    [playing, replayNow],
  )
  const onSeekStroke = useCallback(
    (st: Stroke) => {
      if (!playing || st.at === undefined) return
      const ms = st.at - playing.startedAt
      if (ms < 0 || ms > playing.duration) {
        toast('Nét này không được viết trong lúc ghi bản này.')
        return
      }
      // Lùi 2 giây để nghe trọn câu đang nói khi viết
      setSeekReq((p) => ({ ms: Math.max(0, ms - 2000), n: (p?.n ?? 0) + 1 }))
    },
    [playing],
  )
  const startPlay = (r: Recording) => {
    if (recorder.recording) return
    setSeekReq(null)
    setReplayNow(r.startedAt)
    setPlaying(r)
  }
  const deleteRecording = (r: Recording) => {
    setPlaying(null)
    commit((cur) => ({ ...cur, recordings: (cur.recordings ?? []).filter((x) => x.id !== r.id) }))
    toast('Đã xoá bản ghi.', { label: 'Hoàn tác', run: undo })
  }

  const paperLabel = useMemo(() => PAPERS.find((p) => p.id === nb?.paper)?.label, [nb?.paper])

  return (
    <div className="relative flex h-full min-w-0 flex-col bg-desk">
      <Topbar
        meta={meta}
        right={
          nb && (
            <>
              <RecordButton
                recordings={nb.recordings ?? []}
                recording={recorder.recording}
                elapsed={recorder.elapsed}
                onStart={() => {
                  setPlaying(null)
                  recorder.start()
                }}
                onStop={recorder.stop}
                onPlay={startPlay}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={pagesOpen}
                    aria-label="Danh sách trang"
                    className={cn(pagesOpen && 'bg-accent text-foreground')}
                    onClick={togglePages}
                  >
                    <GalleryVerticalEnd />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Danh sách trang</TooltipContent>
              </Tooltip>
              {!nb.pdfId && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="hidden text-muted-foreground sm:inline-flex">
                      Giấy {paperLabel?.toLowerCase()} <ChevronDown className="opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Mẫu giấy cho cả sổ</DropdownMenuLabel>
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
                  className="h-7 min-w-12 rounded-md px-1 text-xs tabular-nums max-sm:hidden text-muted-foreground hover:bg-muted hover:text-foreground"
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
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Xuất PDF" onClick={exportPdf} disabled={exporting}>
                    {exporting ? <Loader2 className="animate-spin" /> : <FileDown />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Xuất PDF kèm nét viết</TooltipContent>
              </Tooltip>
            </>
          )
        }
      />

      <div className="relative flex min-h-0 flex-1">
      {nb && pagesOpen && (
        <>
          <div className="absolute inset-0 z-20 bg-black/20 md:hidden" onClick={togglePages} aria-hidden />
          <PagesPanel
            nb={nb}
            current={current}
            onJump={jumpTo}
            onMove={moveSheet}
            onInsertAfter={(i) => addSheetAfter(i)}
            onDuplicate={duplicateSheet}
            onRemove={(i) => removeSheet(nb.sheets[i].id)}
            onClose={togglePages}
          />
        </>
      )}
      <div className="relative min-w-0 flex-1">
      {playing && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center">
          <PlayerBar
            key={playing.id}
            rec={playing}
            seekTo={seekReq}
            onTime={setReplayNow}
            onClose={() => setPlaying(null)}
            onDelete={() => deleteRecording(playing)}
          />
        </div>
      )}
      <div
        ref={deskRef}
        onScroll={onDeskScroll}
        onDragOver={onDragOver}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
        onDrop={onDrop}
        style={{ touchAction: 'pan-x pan-y' }}
        className={cn(
          'ink-desk thin-scroll absolute inset-0 overflow-auto overscroll-contain transition-[box-shadow]',
          dropping && 'shadow-[inset_0_0_0_2px_var(--ink)]',
        )}
      >
        {nb ? (
          <div ref={contentRef} className="ink-desk-content mx-auto flex flex-col items-center gap-2 px-6 pt-6 pb-36" style={{ width: displayW + 48 }}>
            {nb.sheets.map((s, i) => (
              <section key={s.id} data-sheet={i} onPointerDownCapture={() => (lastSheet.current = i)} aria-label={`Trang ${i + 1}`} className="group/sheet flex w-full scroll-mt-4 flex-col items-center">
                <div className="overflow-hidden rounded-[3px] shadow-sheet" style={{ width: displayW }}>
                  <InkSurface
                    width={s.width}
                    height={s.height}
                    displayWidth={displayW}
                    strokes={s.strokes}
                    items={s.items ?? NO_ITEMS}
                    onChange={handlerFor(s.id)}
                    clipId={s.id}
                    settings={settings}
                    paper={s.pdfPage ? undefined : (s.paper ?? nb.paper)}
                    onPenDetected={onPenDetected}
                    replay={replay}
                    onSeekStroke={playing ? onSeekStroke : undefined}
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
                    <div className="flex items-center">
                      <Button variant="ghost" size="xs" className="rounded-r-none" onClick={() => addSheetAfter(i)}>
                        <FilePlus2 /> Chèn trang sau
                      </Button>
                      {!nb.pdfId && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-xs" className="rounded-l-none" aria-label="Chèn trang với mẫu giấy khác">
                              <ChevronDown />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Chèn trang giấy…</DropdownMenuLabel>
                            {PAPERS.map((p) => (
                              <DropdownMenuItem key={p.id} onSelect={() => addSheetAfter(i, p.id)}>
                                <PaperSwatch paper={p.id} />
                                {p.label}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => duplicateSheet(i)}>Nhân bản trang này</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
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
            allowText
            narrow={deskW < 760}
            extra={
              inkClip && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={pasteInk}
                      aria-label="Dán vùng đã chép"
                      className="grid size-10 shrink-0 place-items-center rounded-xl text-ink transition-colors hover:bg-ink-soft active:scale-95"
                    >
                      <ClipboardPaste size={19} strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">Dán vùng đã chép vào trang đang xem (⌘V)</TooltipContent>
                </Tooltip>
              )
            }
            onInsertImage={() => imageInput.current?.click()}
          />
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              insertImages(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
        </div>
      </div>
      </div>
      </div>
    </div>
  )
}

const NO_ITEMS: SheetItem[] = []
const TOOL_NAMES: Record<string, string> = {
  pen: 'bút mực',
  highlighter: 'bút dạ quang',
  eraser: 'tẩy',
  lasso: 'chọn vùng',
  text: 'hộp chữ',
  laser: 'bút tạm',
}

function PaperSwatch({ paper }: { paper: Paper }) {
  const bg =
    paper === 'lined'
      ? 'repeating-linear-gradient(#fff 0 5px, #c9d3e6 5px 6px)'
      : paper === 'grid'
        ? 'linear-gradient(#c9d3e6 1px, transparent 1px) 0 0/6px 6px, linear-gradient(90deg, #c9d3e6 1px, #fff 1px) 0 0/6px 6px'
        : paper === 'dotted'
          ? 'radial-gradient(#9aa1b1 0.9px, #fff 1px) 0 0/6px 6px'
          : paper === 'cornell'
            ? 'linear-gradient(#9eabc4 1px, transparent 1px) 0 3px/100% 14px no-repeat, linear-gradient(90deg, transparent 5px, #9eabc4 5px 6px, transparent 6px) 0 4px/100% 10px no-repeat, linear-gradient(#9eabc4 1px, transparent 1px) 0 15px/100% 6px no-repeat, #fff'
            : paper === 'weekly'
              ? 'linear-gradient(90deg, transparent 9px, #9eabc4 9px 10px, transparent 10px), linear-gradient(transparent 6px, #9eabc4 6px 7px, transparent 7px, transparent 12px, #9eabc4 12px 13px, transparent 13px), #fff'
              : '#fff'
  return <span className="size-5 rounded-sm border border-black/10" style={{ background: bg }} />
}
