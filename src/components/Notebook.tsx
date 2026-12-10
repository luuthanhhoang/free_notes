import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, BookOpen, Check, ChevronDown, ClipboardPaste, FileDown, FilePlus2, GalleryVerticalEnd, Hand, Loader2, Minus, Plus, Trash2 } from 'lucide-react'
import { nanoid } from 'nanoid'
import { db, newSheet, type NotebookData, type PageMeta, type Paper, type Recording, type Sheet, type SheetItem, type Stroke } from '@/db'
import { InkSurface, selectAfterInsert, type RulerState } from '@/ink/InkSurface'
import { ZoomWindow, zoomRegionHeight, type ZoomRegion } from '@/ink/ZoomWindow'
import { StickerGrid } from '@/ink/StickerGrid'
import { addSticker, placeSticker, type StickerData } from '@/ink/stickers'
import { PAPER_SIZES, PAPER_TINTS, asPaper, type InkLink, type InkPaper, type PaperSize, type PaperTint, type Tape } from '@/ink/model'
import { makeImageItem, storeImage } from '@/ink/items'
import { cloneClip, getInkClip, useInkClip } from '@/ink/clipboard'
import { PdfLayer } from '@/ink/pdf'
import { PAPERS } from '@/ink/render'
import { PagesPanel } from '@/ink/PagesPanel'
import { TOOL_LABEL, ToolDock, useInkTools } from '@/ink/tools'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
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
  const autoPageRef = useRef(true)
  const sheetHandlers = useRef(new Map<string, (s: Stroke[], items?: SheetItem[]) => void>())
  const handlerFor = useCallback(
    (sheetId: string) => {
      let h = sheetHandlers.current.get(sheetId)
      if (!h) {
        h = (strokes, items) => {
          let added = false
          commit((cur) => {
            const idx = cur.sheets.findIndex((s) => s.id === sheetId)
            const sheets = cur.sheets.map((s) => (s.id === sheetId ? { ...s, strokes, ...(items ? { items } : null) } : s))
            // Tự thêm trang: vừa viết gần cuối trang cuối cùng
            const sh = sheets[idx]
            if (autoPageRef.current && !cur.pdfId && sh && idx === sheets.length - 1 && strokes.length > cur.sheets[idx].strokes.length) {
              const last = strokes[strokes.length - 1]
              const maxY = Math.max(...last.points.map((p) => p[1]))
              if (maxY > sh.height * 0.82) {
                sheets.push(makeSheet(cur, sh))
                added = true
              }
            }
            return { ...cur, sheets }
          })
          if (added) toast('Đã thêm trang mới bên dưới.')
        }
        sheetHandlers.current.set(sheetId, h)
      }
      return h
    },
    [commit],
  )
  /** Sửa băng che / liên kết / dấu trang của một trang */
  const patchHandlers = useRef(new Map<string, (p: { tapes?: Tape[]; links?: InkLink[] }) => void>())
  const patchFor = useCallback(
    (sheetId: string) => {
      let h = patchHandlers.current.get(sheetId)
      if (!h) {
        h = (patch) => commit((cur) => ({ ...cur, sheets: cur.sheets.map((s) => (s.id === sheetId ? { ...s, ...patch } : s)) }))
        patchHandlers.current.set(sheetId, h)
      }
      return h
    },
    [commit],
  )
  const setBookmark = (sheetId: string, bookmark: string | undefined) =>
    commit((cur) => ({ ...cur, sheets: cur.sheets.map((s) => (s.id === sheetId ? { ...s, bookmark } : s)) }))

  /** Chèn trang mới; mặc định dùng cùng mẫu giấy và cỡ giấy với trang đứng trước */
  const addSheetAfter = (index: number, paper?: InkPaper, size?: PaperSize) =>
    commit((cur) => {
      const sheets = cur.sheets.slice()
      sheets.splice(index + 1, 0, makeSheet(cur, cur.sheets[index], paper, size))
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
  const setPaper = (paper: InkPaper) =>
    commit((cur) => ({ ...cur, paper: asPaper(paper), sheets: cur.sheets.map((s) => (s.paper && !s.pdfPage ? { ...s, paper: undefined } : s)) }))
  const setTint = (tint: PaperTint) => commit((cur) => ({ ...cur, tint: tint === 'white' ? undefined : tint }))
  const setSize = (size: PaperSize) => {
    commit((cur) => ({ ...cur, size }))
    toast(`Trang mới sẽ dùng khổ ${PAPER_SIZES[size].label}.`)
  }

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
      toast(`Đã đổi sang ${TOOL_LABEL[st.prevTool] ?? 'công cụ trước'}`)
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
        else if (k === 's') updateTools((s) => ({ ...s, tool: 'shape' }))
        else if (k === 'b') updateTools((s) => ({ ...s, tool: 'tape' }))
        else if (k === 'r') toggleRulerRef.current()
        else if (k === 'z') toggleZoomRef.current()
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
  autoPageRef.current = tools.st.autoPage

  /* ---------- Chế độ đọc, thước, khung phóng to, nhãn dán, liên kết ---------- */
  const [reading, setReading] = useState(false)
  const [ruler, setRuler] = useState<(RulerState & { sheetId: string }) | null>(null)
  const [zoomWin, setZoomWin] = useState<ZoomRegion | null>(null)

  /** Trang đang xem và điểm giữa phần đang nhìn thấy của nó (đơn vị logic) */
  const visibleSpot = () => {
    const data = nbRef.current
    if (!data) return null
    const idx = Math.min(current, data.sheets.length - 1)
    const sheet = data.sheets[idx]
    const surf = deskRef.current?.querySelector<HTMLElement>(`[data-sheet="${idx}"] .ink-surface`)
    const desk = deskRef.current?.getBoundingClientRect()
    let cy = sheet.height / 3
    let top = 0
    if (surf && desk) {
      const r = surf.getBoundingClientRect()
      const a = Math.max(r.top, desk.top)
      const b = Math.min(r.bottom, desk.bottom)
      cy = (((a + b) / 2 - r.top) * sheet.height) / r.height
      top = ((a - r.top) * sheet.height) / r.height
    }
    return { idx, sheet, cx: sheet.width / 2, cy, top: Math.max(0, top) }
  }
  const toggleRuler = () =>
    setRuler((r) => {
      if (r) return null
      const v = visibleSpot()
      return v ? { sheetId: v.sheet.id, x: v.cx, y: v.cy, angle: 0, len: Math.round(v.sheet.width * 0.78) } : null
    })
  const toggleZoom = () =>
    setZoomWin((z) => {
      if (z) return null
      const v = visibleSpot()
      if (!v) return null
      const p = (v.sheet.paper ?? nbRef.current?.paper) as InkPaper | undefined
      return { sheetId: v.sheet.id, x: p === 'lined' || p === 'oly' ? 96 : 24, y: Math.min(v.sheet.height - 120, v.top + 60), w: 300 }
    })
  const toggleRulerRef = useRef(toggleRuler)
  toggleRulerRef.current = toggleRuler
  const toggleZoomRef = useRef(toggleZoom)
  toggleZoomRef.current = toggleZoom

  // Vùng phóng ra khỏi tầm nhìn (đã xuống nhiều dòng) → cuộn trang theo
  useEffect(() => {
    if (!zoomWin) return
    const idx = nbRef.current?.sheets.findIndex((s) => s.id === zoomWin.sheetId) ?? -1
    const surf = deskRef.current?.querySelector<HTMLElement>(`[data-sheet="${idx}"] .ink-surface`)
    const desk = deskRef.current
    const sheet = nbRef.current?.sheets[idx]
    if (!surf || !desk || !sheet) return
    const r = surf.getBoundingClientRect()
    const d = desk.getBoundingClientRect()
    const k = r.height / sheet.height
    const top = r.top + zoomWin.y * k
    const bottom = top + zoomRegionHeight(zoomWin, Math.min(992, d.width - 24)) * k
    const limit = d.bottom - 300
    if (bottom > limit) desk.scrollBy({ top: bottom - limit + 40, behavior: 'smooth' })
    else if (top < d.top + 20) desk.scrollBy({ top: top - d.top - 60, behavior: 'smooth' })
  }, [zoomWin])

  const insertSticker = (st: StickerData) => {
    const v = visibleSpot()
    if (!v) return
    const { strokes, items } = placeSticker(st, v.cx, v.cy, v.sheet.width, v.sheet.height)
    selectAfterInsert([...strokes.map((x) => x.id), ...items.map((x) => x.id)])
    updateTools((t) => ({ ...t, tool: 'lasso' }))
    commit((cur) => ({
      ...cur,
      sheets: cur.sheets.map((sh) =>
        sh.id === v.sheet.id ? { ...sh, strokes: [...sh.strokes, ...strokes], ...(items.length ? { items: [...(sh.items ?? []), ...items] } : null) } : sh,
      ),
    }))
  }
  const onSaveSticker = useCallback((strokes: Stroke[], items: SheetItem[]) => {
    if (addSticker(strokes, items)) toast('Đã lưu nhãn dán. Mở ở nút + trên hộp bút để chèn lại.')
  }, [])
  const linkTargets = useMemo(() => nb?.sheets.map((s, i) => ({ id: s.id, label: s.bookmark ? `${i + 1} · ${s.bookmark}` : String(i + 1) })) ?? [], [nb?.sheets])
  const onFollowLink = useCallback((target: string) => {
    if (/^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer')
      return
    }
    const idx = nbRef.current?.sheets.findIndex((s) => s.id === target) ?? -1
    if (idx < 0) toast('Trang được liên kết đã bị xoá.')
    else jumpRef.current(idx)
  }, [])
  const jumpRef = useRef(jumpTo)
  jumpRef.current = jumpTo
  const onEraseEnd = useCallback(() => {
    if (toolsRef.current.st.eraserReturn && toolsRef.current.st.tool === 'eraser') toolsRef.current.swap()
  }, [])
  const tint = nb?.tint ?? 'white'
  const tintStyle = tint === 'white' ? undefined : ({ ['--paper' as string]: tint === 'dark' ? '#e0dbd2' : PAPER_TINTS[tint].bg } as React.CSSProperties)
  const tintClass = tint === 'dark' ? 'paper-dark' : ''
  const bookmarks = nb?.sheets.map((s, i) => ({ s, i })).filter((x) => x.s.bookmark) ?? []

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
                onMark={recorder.mark}
                markCount={recorder.markCount}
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
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Mục lục và dấu trang">
                        <Bookmark className={cn(bookmarks.length > 0 && 'fill-current text-ink')} />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>Mục lục</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Mục lục</DropdownMenuLabel>
                  {bookmarks.length ? (
                    bookmarks.map(({ s: sh, i }) => (
                      <DropdownMenuItem key={sh.id} onSelect={() => jumpTo(i)}>
                        <Bookmark className="fill-current text-ink" />
                        <span className="truncate">{sh.bookmark}</span>
                        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                      </DropdownMenuItem>
                    ))
                  ) : (
                    <p className="px-2 pb-2 text-xs leading-snug text-muted-foreground">Chưa có dấu trang. Chạm biểu tượng dấu trang ở chân mỗi trang để thêm vào mục lục.</p>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={reading}
                    aria-label="Chế độ chỉ đọc"
                    className={cn(reading && 'bg-ink-soft text-ink hover:bg-ink-soft hover:text-ink')}
                    onClick={() => setReading((r) => !r)}
                  >
                    <BookOpen />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-60">{reading ? 'Thoát chế độ đọc' : 'Chế độ đọc: khoá nét, chỉ cuộn và lật băng che'}</TooltipContent>
              </Tooltip>
              {!nb.pdfId && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="hidden text-muted-foreground sm:inline-flex">
                      Giấy {paperLabel?.toLowerCase()} <ChevronDown className="opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="thin-scroll max-h-[75vh] w-56 overflow-y-auto">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Mẫu giấy cho cả sổ</DropdownMenuLabel>
                    {PAPERS.map((p) => (
                      <DropdownMenuItem key={p.id} onSelect={() => setPaper(p.id)}>
                        <PaperSwatch paper={p.id} />
                        {p.label}
                        {nb.paper === p.id && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Màu giấy</DropdownMenuLabel>
                    {(Object.keys(PAPER_TINTS) as PaperTint[]).map((t) => (
                      <DropdownMenuItem key={t} onSelect={() => setTint(t)}>
                        <span className="size-5 rounded-sm border border-black/10" style={{ background: PAPER_TINTS[t].bg }} />
                        {PAPER_TINTS[t].label}
                        {tint === t && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Khổ giấy cho trang mới</DropdownMenuLabel>
                    {(Object.keys(PAPER_SIZES) as PaperSize[]).map((z) => (
                      <DropdownMenuItem key={z} onSelect={() => setSize(z)}>
                        <span className="grid size-5 place-items-center">
                          <span className="rounded-[2px] border border-foreground/40" style={{ width: PAPER_SIZES[z].w / 70, height: PAPER_SIZES[z].h / 70 }} />
                        </span>
                        {PAPER_SIZES[z].label}
                        {(nb.size ?? 'a4') === z && <Check className="ml-auto" />}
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
          <div ref={contentRef} className="ink-desk-content mx-auto flex flex-col items-center gap-2 px-6 pt-6" style={{ width: (displayW * Math.max(A4_W, ...nb.sheets.map((x) => x.width))) / A4_W + 48, paddingBottom: zoomWin ? 360 : 144 }}>
            {nb.sheets.map((s, i) => (
              <section key={s.id} data-sheet={i} onPointerDownCapture={() => (lastSheet.current = i)} aria-label={`Trang ${i + 1}`} className="group/sheet flex w-full scroll-mt-4 flex-col items-center">
                <div className={cn('relative overflow-hidden rounded-[3px] shadow-sheet', tintClass)} style={{ width: (displayW * s.width) / A4_W, ...tintStyle }}>
                  <InkSurface
                    width={s.width}
                    height={s.height}
                    displayWidth={(displayW * s.width) / A4_W}
                    strokes={s.strokes}
                    items={s.items ?? NO_ITEMS}
                    tapes={s.tapes}
                    links={s.links}
                    onSheetPatch={patchFor(s.id)}
                    linkTargets={linkTargets}
                    onFollowLink={onFollowLink}
                    ruler={ruler?.sheetId === s.id ? ruler : null}
                    onRulerChange={(r) => setRuler({ ...r, sheetId: s.id })}
                    onEraseEnd={onEraseEnd}
                    onSaveSticker={onSaveSticker}
                    onChange={handlerFor(s.id)}
                    clipId={s.id}
                    settings={settings}
                    readOnly={reading}
                    paper={s.pdfPage ? undefined : (s.paper ?? nb.paper)}
                    onPenDetected={onPenDetected}
                    replay={replay}
                    onSeekStroke={playing ? onSeekStroke : undefined}
                    background={
                      nb.pdfId && s.pdfPage ? (
                        <PdfLayer pdfId={nb.pdfId} pageNum={s.pdfPage} displayWidth={(displayW * s.width) / A4_W} />
                      ) : undefined
                    }
                  />
                  {zoomWin?.sheetId === s.id && (
                    <ZoomMarker
                      region={zoomWin}
                      ds={displayW / A4_W}
                      panelW={Math.min(992, deskW - 24)}
                      onMove={(x, y) => setZoomWin((z) => (z ? { ...z, x: Math.max(0, Math.min(s.width - z.w, x)), y: Math.max(0, Math.min(s.height - 40, y)) } : z))}
                    />
                  )}
                </div>
                <div className="flex h-9 w-full items-center justify-between px-1 text-xs text-muted-foreground" style={{ maxWidth: displayW }}>
                  <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
                    {i + 1} / {nb.sheets.length}
                    <BookmarkButton name={s.bookmark} index={i} onSet={(name) => setBookmark(s.id, name)} />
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
                            <DropdownMenuItem onSelect={() => addSheetAfter(i, undefined, s.width > s.height ? 'a4' : 'a4-land')}>
                              {s.width > s.height ? 'Chèn trang dọc' : 'Chèn trang ngang'}
                            </DropdownMenuItem>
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

      <div data-focus-avoid className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {reading && (
          <button
            onClick={() => setReading(false)}
            className="pointer-events-auto flex h-9 items-center gap-2 rounded-full border bg-card/90 px-4 text-sm shadow-dock backdrop-blur-xl animate-in fade-in slide-in-from-bottom-2"
          >
            <BookOpen className="size-4 text-ink" /> Đang ở chế độ đọc · <span className="font-medium">Viết tiếp</span>
          </button>
        )}
        {zoomWin && !reading && (() => {
          const zs = nb?.sheets.find((x) => x.id === zoomWin.sheetId)
          if (!zs) return null
          return (
            <ZoomWindow
              sheet={zs}
              paper={zs.pdfPage ? undefined : (zs.paper ?? nb?.paper)}
              region={zoomWin}
              onRegion={setZoomWin}
              onChange={handlerFor(zs.id)}
              settings={settings}
              onPenDetected={onPenDetected}
              onClose={() => setZoomWin(null)}
              surfaceStyle={{ background: 'var(--paper)', ...tintStyle }}
              surfaceClass={tintClass}
            />
          )
        })()}
        <div className={cn('pointer-events-auto max-w-full animate-in fade-in slide-in-from-bottom-3 duration-300', reading && 'hidden')}>
          <ToolDock
            more={{
              ruler: { on: !!ruler, toggle: toggleRuler },
              zoomWindow: { on: !!zoomWin, toggle: toggleZoom },
              stickers: <StickerGrid onInsert={insertSticker} />,
            }}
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
/** bề rộng logic của khổ A4 dọc — trang khổ khác hiển thị theo cùng tỉ lệ */
const A4_W = 794

/** Trang mới: cùng mẫu giấy với trang đứng trước, khổ giấy theo cài đặt của sổ (hoặc theo trang trước) */
function makeSheet(cur: NotebookData, prev?: Sheet, paper?: InkPaper, size?: PaperSize): Sheet {
  const inherit = prev && !prev.pdfPage ? prev.paper : undefined
  const sh = newSheet(paper ? asPaper(paper) : inherit)
  const z = size ?? cur.size
  if (z) return { ...sh, width: PAPER_SIZES[z].w, height: PAPER_SIZES[z].h }
  if (prev && !prev.pdfPage) return { ...sh, width: prev.width, height: prev.height }
  return sh
}

/** Dấu trang ở chân trang: chạm để đánh dấu, chạm lại để đổi tên hoặc bỏ */
function BookmarkButton({ name, index, onSet }: { name?: string; index: number; onSet: (name: string | undefined) => void }) {
  const [open, setOpen] = useState(false)
  const [val, setVal] = useState(name ?? '')
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          if (!name) onSet(`Trang ${index + 1}`)
          setVal(name ?? `Trang ${index + 1}`)
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          aria-label={name ? `Dấu trang: ${name}` : 'Đánh dấu trang này'}
          className={cn('flex h-6 max-w-40 items-center gap-1 rounded-md px-1 transition-colors hover:bg-accent hover:text-foreground', name ? 'text-ink' : 'opacity-60')}
        >
          <Bookmark className={cn('size-3.5 shrink-0', name && 'fill-current')} />
          {name && <span className="truncate">{name}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onSet(val.trim() || `Trang ${index + 1}`)
            setOpen(false)
          }}
          className="flex flex-col gap-2"
        >
          <label className="text-xs text-muted-foreground" htmlFor={`bm-${index}`}>
            Tên trong mục lục
          </label>
          <input
            id={`bm-${index}`}
            autoFocus
            value={val}
            onChange={(e) => setVal(e.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
          />
          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => {
                onSet(undefined)
                setOpen(false)
              }}
              className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-destructive"
            >
              Bỏ dấu trang
            </button>
            <button type="submit" className="h-7 rounded-md bg-foreground px-3 text-xs font-medium text-background">
              Lưu
            </button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}

/** Khung báo vùng đang phóng trên trang; kéo tay nắm để dời vùng */
function ZoomMarker({ region, ds, panelW, onMove }: { region: ZoomRegion; ds: number; panelW: number; onMove: (x: number, y: number) => void }) {
  const h = zoomRegionHeight(region, panelW)
  return (
    <div className="pointer-events-none absolute z-[3] rounded-[3px] border-2 border-ink/70 bg-ink/5 transition-[left,top,width,height] duration-200" style={{ left: region.x * ds, top: region.y * ds, width: region.w * ds, height: h * ds }}>
      <span
        role="slider"
        aria-label="Kéo để dời vùng phóng to"
        aria-valuenow={Math.round(region.y)}
        className="pointer-events-auto absolute -top-3 -left-3 grid size-6 cursor-move touch-none place-items-center rounded-full border-2 border-ink bg-card shadow-sm"
        onPointerDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const sx = e.clientX
          const sy = e.clientY
          const ox = region.x
          const oy = region.y
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          const move = (ev: PointerEvent) => onMove(ox + (ev.clientX - sx) / ds, oy + (ev.clientY - sy) / ds)
          const up = () => {
            el.removeEventListener('pointermove', move)
            el.removeEventListener('pointerup', up)
          }
          el.addEventListener('pointermove', move)
          el.addEventListener('pointerup', up)
        }}
      >
        <span className="size-1.5 rounded-full bg-ink" />
      </span>
    </div>
  )
}

function PaperSwatch({ paper }: { paper: InkPaper }) {
  const bg =
    paper === 'oly'
      ? 'linear-gradient(90deg, #c9d3e6 1px, transparent 1px) 0 0/8px 8px, repeating-linear-gradient(#fff 0 1.5px, #dde3ef 1.5px 2px), #fff'
      : paper === 'music'
        ? 'repeating-linear-gradient(#fff 0 2px, #9eabc4 2px 2.6px) 0 3px/100% 12px no-repeat, #fff'
        : paper === 'isometric'
          ? 'radial-gradient(#9aa1b1 0.8px, transparent 1px) 0 0/6px 5px, radial-gradient(#9aa1b1 0.8px, #fff 1px) 3px 2.5px/6px 5px'
          : paper === 'lined'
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
