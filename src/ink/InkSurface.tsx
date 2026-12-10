import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { nanoid } from 'nanoid'
import { Check, Copy, CopyPlus, ImageDown, Link2, Loader2, Minus, Plus, Sticker, Trash2, Type as TypeIcon } from 'lucide-react'
import { setInkClip } from './clipboard'
import type { Paper, SheetItem, Stroke, TextItem } from '../db'
import { ItemsLayer, TextEditor, TEXT_LINE, TEXT_PAD, hitItem, itemsBounds, transformItem } from './items'
import { boundsOf, drawAll, drawStroke, hitStroke, isFuture, type Replay } from './render'
import { recognizeShape, shapePoints, straightenLine, type ShapeKind } from './shapes'
import { eraseSplit, isScribble, mapPressure, scribbleTargets, smoothPressure } from './gestures'
import { PAPER_COLORS, paperGeometry } from './paper'
import { PEN_COLORS } from './tools'
import { gestureClaim } from './useDeskGestures'
import type { InkLink, InkPaper, PenKind, Tape } from './model'
import { toast } from '@/lib/app'

export type ToolId = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text' | 'laser' | 'shape' | 'tape' | 'link'

/* Yêu cầu chọn sẵn đối tượng vừa chèn (vd: ảnh) — trang nào chứa nó sẽ tự chọn */
const pendingSelect = new Set<string>()
export function selectAfterInsert(ids: string[]) {
  pendingSelect.clear()
  for (const id of ids) pendingSelect.add(id)
}
export interface InkSettings {
  tool: ToolId
  color: string
  size: number
  eraserSize: number
  /** Chỉ vẽ bằng bút (Apple Pencil/S Pen); ngón tay dùng để cuộn */
  penOnly: boolean
  /** gạch đi gạch lại lên nét để xoá (mặc định bật) */
  scribbleErase?: boolean
  /** giữ yên bút cuối nét để nắn hình (mặc định bật) */
  holdToShape?: boolean
  /** kiểu bút (không có = bút mực) */
  penKind?: PenKind
  eraserMode?: 'stroke' | 'partial'
  eraseHLOnly?: boolean
  /** dạ quang luôn kẻ thẳng */
  hlStraight?: boolean
  shapeKind?: ShapeKind
}

/** Thước kẻ: tâm (x, y), góc (rad), chiều dài — đơn vị logic của trang */
export interface RulerState {
  x: number
  y: number
  angle: number
  len: number
}
export const RULER_W = 66

/** Bút tạm: nét giữ nguyên trong lúc đang viết, phai dần sau khi ngừng viết */
const LASER_HOLD = 1100
const LASER_FADE = 650

interface Props {
  /** kích thước logic của trang */
  width: number
  height: number
  /** chiều rộng hiển thị (px CSS) */
  displayWidth: number
  strokes: Stroke[]
  /** items chỉ được truyền khi hộp chữ / ảnh thay đổi */
  onChange: (next: Stroke[], items?: SheetItem[]) => void
  /** hộp chữ và ảnh; không truyền = trang không hỗ trợ (khung vẽ trong văn bản) */
  items?: SheetItem[]
  /** băng che chữ, vùng liên kết (chỉ sổ tay) */
  tapes?: Tape[]
  links?: InkLink[]
  onSheetPatch?: (p: { tapes?: Tape[]; links?: InkLink[] }) => void
  /** các trang có thể liên kết tới */
  linkTargets?: { id: string; label: string }[]
  onFollowLink?: (target: string) => void
  ruler?: RulerState | null
  onRulerChange?: (r: RulerState) => void
  /** nhấc tẩy lên (để tự quay về bút) */
  onEraseEnd?: () => void
  /** một nét mới vừa được lưu (khung phóng to dùng để tự dời sang phải) */
  onStrokeCommitted?: (s: Stroke) => void
  onSaveSticker?: (strokes: Stroke[], items: SheetItem[]) => void
  /** giới hạn điểm ảnh canvas (khung phóng to dùng mức thấp hơn) */
  maxPixels?: number
  /** chủ sổ — để tải ảnh trên trang chia sẻ công khai */
  ownerId?: string
  settings: InkSettings
  paper?: Paper | InkPaper
  background?: ReactNode
  onPenDetected?: () => void
  /** id trang — bật chép/dán vùng chọn sang trang khác */
  clipId?: string
  readOnly?: boolean
  className?: string
  style?: React.CSSProperties
  /** đang nghe lại bản ghi âm: nét viết sau thời điểm phát được vẽ mờ */
  replay?: Replay | null
  /** có giá trị → chạm vào nét để tua bản ghi tới lúc nét được viết (không vẽ) */
  onSeekStroke?: (s: Stroke) => void
}

const MAX_CANVAS_PIXELS = 14_000_000 // dưới giới hạn ~16.7M của Safari iOS

type Pt = number[]
type Box = [number, number, number, number]

export const InkSurface = memo(function InkSurface(props: Props) {
  const { width, height, displayWidth, strokes, settings, paper, background, readOnly, className, ownerId, replay } = props
  const items = props.items ?? EMPTY_ITEMS
  const tapes = props.tapes ?? EMPTY_TAPES
  const links = props.links ?? EMPTY_LINKS
  const displayHeight = (displayWidth * height) / width

  const rootRef = useRef<HTMLDivElement>(null)
  const inkRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)
  const [hidden, setHidden] = useState<Set<string> | null>(null)

  // Luôn có giá trị mới nhất trong các trình xử lý sự kiện
  const propsRef = useRef(props)
  propsRef.current = props

  // Độ phân giải canvas
  const maxPx = props.maxPixels ?? MAX_CANVAS_PIXELS
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5)
  let pxW = Math.round(displayWidth * dpr)
  let pxH = Math.round(displayHeight * dpr)
  if (pxW * pxH > maxPx) {
    const f = Math.sqrt(maxPx / (pxW * pxH))
    pxW = Math.floor(pxW * f)
    pxH = Math.floor(pxH * f)
  }

  /* Chỉ cấp phát canvas khi trang ở gần khung nhìn → sổ 300 trang vẫn nhẹ */
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  /* ---------- Vùng chọn (lasso) ---------- */
  const [sel, setSel] = useState<string[]>([])
  const selSet = useMemo(() => new Set(sel), [sel])
  const selStrokes = useMemo(() => (sel.length ? strokes.filter((s) => selSet.has(s.id)) : []), [strokes, sel, selSet])
  const selItems = useMemo(() => (sel.length ? items.filter((it) => selSet.has(it.id)) : []), [items, sel, selSet])
  const selBounds = useMemo(() => {
    const a = boundsOf(selStrokes)
    const b = itemsBounds(selItems)
    if (!a || !b) return a ?? b
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as Box
  }, [selStrokes, selItems])
  const selRef = useRef({ selStrokes, selItems, selBounds })
  selRef.current = { selStrokes, selItems, selBounds }
  const boxRef = useRef<HTMLDivElement>(null)
  const itemsRef = useRef<HTMLDivElement>(null)

  // Đổi công cụ hoặc đối tượng đã chọn bị xoá ở nơi khác → bỏ chọn
  useEffect(() => {
    if (settings.tool !== 'lasso') setSel([])
  }, [settings.tool])
  useEffect(() => {
    if (sel.length && selStrokes.length + selItems.length !== sel.length)
      setSel([...selStrokes.map((s) => s.id), ...selItems.map((it) => it.id)])
  }, [sel, selStrokes, selItems])
  // Đối tượng vừa chèn (ảnh, nhãn dán) → chọn sẵn để kéo/co giãn ngay
  useEffect(() => {
    if (!pendingSelect.size) return
    const mine = [...strokes, ...items].filter((o) => pendingSelect.has(o.id)).map((o) => o.id)
    if (mine.length) {
      pendingSelect.clear()
      setSel(mine)
    }
  }, [strokes, items])

  /* ---------- Hộp chữ đang soạn ---------- */
  const [editing, setEditing] = useState<{ item: TextItem; isNew: boolean } | null>(null)
  const editingRef = useRef(editing)
  editingRef.current = editing
  const commitText = () => {
    const ed = editingRef.current
    if (!ed) return
    editingRef.current = null
    setEditing(null)
    const { strokes: cur, items: its = EMPTY_ITEMS, onChange } = propsRef.current
    const text = ed.item.text.replace(/\s+$/, '')
    if (!text) {
      if (!ed.isNew) onChange(cur, its.filter((it) => it.id !== ed.item.id))
      return
    }
    const next = { ...ed.item, text }
    const unchanged = its.find((it) => it.id === next.id)
    if (unchanged && unchanged.type === 'text' && unchanged.text === next.text && unchanged.color === next.color && unchanged.size === next.size)
      return
    onChange(cur, ed.isNew ? [...its, next] : its.map((it) => (it.id === next.id ? next : it)))
  }
  const commitRef = useRef(commitText)
  commitRef.current = commitText
  // Đổi màu / cỡ trên hộp bút khi đang soạn → áp dụng ngay cho hộp chữ
  useEffect(() => {
    if (settings.tool !== 'text') {
      if (editingRef.current) commitRef.current()
      return
    }
    setEditing((ed) => (ed && (ed.item.color !== settings.color || ed.item.size !== settings.size) ? { ...ed, item: { ...ed.item, color: settings.color, size: settings.size } } : ed))
  }, [settings.tool, settings.color, settings.size])
  useEffect(() => () => commitRef.current(), [])
  useEffect(() => {
    if (!editing) return
    // Chạm ra ngoài trang (trừ hộp bút) → lưu hộp chữ
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (rootRef.current?.contains(t) || t.closest?.('[role="toolbar"], [data-radix-popper-content-wrapper]')) return
      commitRef.current()
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [editing !== null])

  const startEditing = (item: TextItem, isNew: boolean) => {
    // Hiện ô soạn và lấy tiêu điểm ngay trong lúc xử lý cú chạm — iPad mới chịu bật bàn phím
    flushSync(() => {
      setSel([])
      setEditing({ item, isNew })
    })
    rootRef.current?.querySelector<HTMLTextAreaElement>('.ink-text-editor')?.focus({ preventScroll: true })
  }

  /* ---------- Liên kết đang sửa ---------- */
  const [linkEdit, setLinkEdit] = useState<{ id: string; isNew: boolean } | null>(null)

  /* ---------- Lớp nét đã vẽ ---------- */
  const drawn = useRef<{ strokes: Stroke[]; w: number; hidden: boolean; replay?: Replay | null } | null>(null)
  // Chỉ vẽ lại khi số nét “chưa tới” thay đổi, không phải mỗi nhịp phát
  const replayKey = replay ? `${replay.from}:${strokes.reduce((n, st) => n + (isFuture(st, replay) ? 1 : 0), 0)}` : ''
  const pending = useRef<Stroke | null>(null)
  const settling = useRef(false)

  useLayoutEffect(() => {
    const c = inkRef.current
    if (!c) {
      drawn.current = null
      return
    }
    const ctx = c.getContext('2d')!
    const k = c.width / width
    const prev = drawn.current
    const last = strokes[strokes.length - 1]
    const appendOnly =
      prev &&
      prev.w === c.width &&
      !prev.hidden &&
      !replay &&
      !prev.replay &&
      !hidden &&
      strokes.length === prev.strokes.length + 1 &&
      (prev.strokes.length === 0 || strokes[prev.strokes.length - 1] === prev.strokes[prev.strokes.length - 1]) &&
      last.tool !== 'highlighter'

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (appendOnly) {
      ctx.setTransform(k, 0, 0, k, 0, 0)
      drawStroke(ctx, last)
      ctx.globalAlpha = 1
    } else {
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.setTransform(k, 0, 0, k, 0, 0)
      drawAll(ctx, strokes, hidden, replay)
    }
    drawn.current = { strokes, w: c.width, hidden: !!hidden, replay }

    // Nét vừa nhấc bút / vùng chọn vừa thả đã nằm trên lớp chính → xoá lớp tạm, không nhấp nháy
    if ((pending.current && last === pending.current) || (settling.current && !hidden)) {
      pending.current = null
      settling.current = false
      erasedPieces.current = null
      const lc = liveRef.current
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
      if (boxRef.current) boxRef.current.style.transform = ''
      itemsRef.current?.querySelectorAll<HTMLElement>('[data-item]').forEach((el) => (el.style.transform = ''))
    }
  }, [strokes, hidden, pxW, pxH, near, width, replayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Lớp nét đang vẽ (độ trễ thấp) ---------- */
  type Active = { pointerId: number; touch: boolean; t0: number } & (
    | {
        mode: 'draw'
        stroke: Stroke
        snapped?: boolean
        laser?: boolean
        pen: boolean
        /** đang kẻ dọc mép thước: gốc, hướng, vị trí bắt đầu */
        ruled?: { ox: number; oy: number; ux: number; uy: number; t0: number }
      }
    | { mode: 'erase'; hidden: Set<string>; work: Map<string, Stroke[]> | null; tapeHit: Set<string> }
    | { mode: 'lasso'; path: Pt[] }
    | { mode: 'move' | 'scale'; start: Pt; ox: number; oy: number; dx: number; dy: number; k: number; d0: number }
    | { mode: 'rotate'; cx: number; cy: number; a0: number; r: number }
    | { mode: 'shape'; start: Pt; stroke: Stroke | null }
    | { mode: 'rect'; kind: 'tape' | 'link'; start: Pt; end: Pt }
  )
  const active = useRef<Active | null>(null)
  const predicted = useRef<Pt[]>([])
  const cursor = useRef<{ x: number; y: number; pen?: boolean } | null>(null)
  /** ngón tay đang đặt trên trang — từ 2 ngón trở lên là cử chỉ, không phải nét vẽ */
  const touches = useRef(new Set<number>())
  /** cú chạm nhẹ có thể là "chạm vào băng che / liên kết" */
  const tapCand = useRef<{ id: number; x: number; y: number; t: number } | null>(null)
  /** thước đang được kéo/xoay bằng ngón tay hoặc chuột */
  const rulerDrag = useRef<{ ptrs: Map<number, Pt>; base: RulerState; start: Map<number, Pt> } | null>(null)
  const [rulerBusy, setRulerBusy] = useState(false)
  /** nét của bút tạm đang phai */
  const lasers = useRef<{ strokes: Stroke[]; last: number }>({ strokes: [], last: 0 })
  /** mảnh nét còn lại sau khi tẩy một phần — vẽ tạm cho tới khi lớp chính cập nhật */
  const erasedPieces = useRef<Stroke[] | null>(null)
  const raf = useRef(0)
  const liveCtx = useRef<CanvasRenderingContext2D | null>(null)
  const hold = useRef<{ timer: number; x: number; y: number }>({ timer: 0, x: 0, y: 0 })
  /** phép biến đổi vùng chọn đang kéo — giữ lại để lớp tạm vẽ cho tới khi lớp chính cập nhật */
  const xform = useRef<{ ox: number; oy: number; dx: number; dy: number; k: number; r?: number; cx?: number; cy?: number } | null>(null)

  useEffect(() => {
    liveCtx.current = liveRef.current?.getContext('2d', { desynchronized: true }) ?? null
  }, [near, pxW, pxH])

  function paintLive() {
    raf.current = 0
    const c = liveRef.current
    const ctx = liveCtx.current
    if (!c || !ctx) return
    const k = c.width / width
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.setTransform(k, 0, 0, k, 0, 0)
    const a = active.current
    // Bút tạm: các nét giữ nguyên khi đang viết, ngừng viết một lúc thì phai cùng nhau
    const lz = lasers.current
    let again = false
    if (lz.strokes.length) {
      const idle = a?.mode === 'draw' && a.laser ? 0 : performance.now() - lz.last
      const alpha = idle < LASER_HOLD ? 1 : 1 - (idle - LASER_HOLD) / LASER_FADE
      if (alpha <= 0) lz.strokes = []
      else {
        ctx.shadowColor = lz.strokes[0].color
        ctx.shadowBlur = 6 / k
        for (const st of lz.strokes) drawStroke(ctx, st, false, alpha)
        ctx.shadowBlur = 0
        ctx.globalAlpha = 1
        again = true
      }
    }
    if (a?.mode === 'draw') {
      const s = predicted.current.length && !a.snapped && !a.ruled ? { ...a.stroke, points: a.stroke.points.concat(predicted.current) } : a.stroke
      if (a.laser) {
        ctx.shadowColor = s.color
        ctx.shadowBlur = 6 / k
      }
      drawStroke(ctx, s, true)
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1
    } else if (a?.mode === 'shape') {
      if (a.stroke) drawStroke(ctx, a.stroke, true)
      ctx.globalAlpha = 1
    } else if (a?.mode === 'rect') {
      const [x0, y0] = a.start
      const [x1, y1] = a.end
      ctx.beginPath()
      ctx.roundRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), 3)
      if (a.kind === 'tape') {
        ctx.fillStyle = propsRef.current.settings.color
        ctx.globalAlpha = 0.85
        ctx.fill()
        ctx.globalAlpha = 1
      } else {
        ctx.fillStyle = 'rgba(91,63,196,.06)'
        ctx.fill()
        ctx.setLineDash([6 / k, 4 / k])
        ctx.lineWidth = 1.5 / k
        ctx.strokeStyle = 'rgba(91,63,196,.8)'
        ctx.stroke()
        ctx.setLineDash([])
      }
    } else if (a?.mode === 'erase' && a.work) {
      for (const pieces of a.work.values()) for (const p of pieces) drawStroke(ctx, p, false)
      ctx.globalAlpha = 1
    } else if (a?.mode === 'lasso') {
      const p = a.path
      if (p.length > 1) {
        ctx.beginPath()
        ctx.moveTo(p[0][0], p[0][1])
        for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1])
        ctx.fillStyle = 'rgba(91,63,196,.06)'
        ctx.fill()
        ctx.setLineDash([6 / k, 5 / k])
        ctx.lineWidth = 1.5 / k
        ctx.strokeStyle = 'rgba(91,63,196,.85)'
        ctx.stroke()
        ctx.setLineDash([])
      }
    } else if (xform.current) {
      const t = xform.current
      if (t.r) {
        ctx.translate(t.cx!, t.cy!)
        ctx.rotate(t.r)
        ctx.translate(-t.cx!, -t.cy!)
      } else {
        ctx.translate(t.ox + t.dx, t.oy + t.dy)
        ctx.scale(t.k, t.k)
        ctx.translate(-t.ox, -t.oy)
      }
      drawAll(ctx, selRef.current.selStrokes)
    } else if (erasedPieces.current) {
      for (const p of erasedPieces.current) drawStroke(ctx, p, false)
      ctx.globalAlpha = 1
    } else if (pending.current) {
      drawStroke(ctx, pending.current, true)
      ctx.globalAlpha = 1
    }
    const cur = cursor.current
    const st = propsRef.current.settings
    if (cur && st.tool === 'eraser') {
      ctx.setTransform(k, 0, 0, k, 0, 0)
      ctx.beginPath()
      ctx.arc(cur.x, cur.y, st.eraserSize, 0, Math.PI * 2)
      ctx.lineWidth = 1.2 / k
      ctx.strokeStyle = 'rgba(40,40,48,.55)'
      ctx.fillStyle = 'rgba(255,255,255,.35)'
      ctx.fill()
      ctx.stroke()
    } else if (cur?.pen && !a && (st.tool === 'pen' || st.tool === 'highlighter' || st.tool === 'laser' || st.tool === 'shape')) {
      // Bút lơ lửng (iPad có hỗ trợ): xem trước chỗ và cỡ nét sắp viết
      ctx.setTransform(k, 0, 0, k, 0, 0)
      ctx.beginPath()
      ctx.arc(cur.x, cur.y, Math.max(1.2, st.size * (st.tool === 'highlighter' ? 0.5 : 0.42)), 0, Math.PI * 2)
      ctx.globalAlpha = st.tool === 'highlighter' ? HOVER_HL_ALPHA : 0.45
      ctx.fillStyle = st.color
      ctx.fill()
      ctx.globalAlpha = 1
    }
    if (again) schedule()
  }
  function schedule() {
    if (!raf.current) raf.current = requestAnimationFrame(paintLive)
  }
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      clearTimeout(hold.current.timer)
    },
    [],
  )

  /* ---------- Thước kẻ ---------- */
  const rulerLocal = (pt: Pt) => {
    const r = propsRef.current.ruler
    if (!r) return null
    const ux = Math.cos(r.angle)
    const uy = Math.sin(r.angle)
    const dx = pt[0] - r.x
    const dy = pt[1] - r.y
    return { u: dx * ux + dy * uy, v: -dx * uy + dy * ux, ux, uy, r }
  }
  const onRuler = (pt: Pt) => {
    const l = rulerLocal(pt)
    return !!l && Math.abs(l.u) <= l.r.len / 2 && Math.abs(l.v) <= RULER_W / 2
  }

  /* Safari iPad: chặn cuộn khi bút chạm (hoặc ngón tay đặt lên thước), ngón tay vẫn cuộn bình thường */
  useEffect(() => {
    const el = liveRef.current
    if (!el) return
    const block = (e: TouchEvent) => {
      const r = el.getBoundingClientRect()
      for (const t of Array.from(e.touches)) {
        if ((t as Touch & { touchType?: string }).touchType === 'stylus' && !readOnly) {
          e.preventDefault()
          return
        }
        if (propsRef.current.ruler) {
          const pt = [((t.clientX - r.left) * width) / r.width, ((t.clientY - r.top) * height) / r.height]
          if (onRuler(pt)) {
            e.preventDefault()
            return
          }
        }
      }
    }
    el.addEventListener('touchstart', block, { passive: false })
    el.addEventListener('touchmove', block, { passive: false })
    return () => {
      el.removeEventListener('touchstart', block)
      el.removeEventListener('touchmove', block)
    }
  }, [near, readOnly, width, height]) // eslint-disable-line react-hooks/exhaustive-deps

  const toPoint = (e: PointerEvent): Pt => {
    const r = liveRef.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) * width) / r.width
    const y = ((e.clientY - r.top) * height) / r.height
    // Bút: áp lực thật, nâng phần nhẹ lên để nét liền mạch. Chuột/ngón tay: áp lực giả lập
    const p = e.pointerType === 'pen' ? (e.pressure > 0 ? mapPressure(e.pressure) : 0.5) : 0.5
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(p * 1000) / 1000]
  }
  /** đổi px màn hình → đơn vị logic */
  const px = (n: number) => (n * width) / displayWidth

  /** Bút chì: nghiêng bút → nét to và nhạt như tô bóng (độ nghiêng gộp vào áp lực) */
  const withTilt = (p: Pt, e: PointerEvent) => {
    const ev = e as PointerEvent & { altitudeAngle?: number }
    let alt = ev.altitudeAngle
    if (alt === undefined || (alt === Math.PI / 2 && (e.tiltX || e.tiltY))) {
      const tx = Math.tan(((e.tiltX || 0) * Math.PI) / 180)
      const ty = Math.tan(((e.tiltY || 0) * Math.PI) / 180)
      alt = Math.PI / 2 - Math.atan(Math.hypot(tx, ty))
    }
    const tilt = Math.max(0, Math.min(1, 1 - alt / (Math.PI / 2)))
    // Apple Pencil cầm bình thường nghiêng ~35°; chỉ tính phần nghiêng thêm
    const extra = Math.max(0, tilt - 0.45) / 0.55
    p[2] = Math.min(1, Math.round((p[2] + extra * 0.6) * 1000) / 1000)
    return p
  }

  const eraseAt = (pt: Pt, a: Extract<Active, { mode: 'erase' }>) => {
    const { settings: st, strokes: cur, tapes: tps } = propsRef.current
    const r = st.eraserSize
    let changed = false
    for (const s of cur) {
      if (st.eraseHLOnly && s.tool !== 'highlighter') continue
      if (a.work) {
        // Tẩy một phần: cắt nét, giữ lại các mảnh
        const pieces = a.work.get(s.id) ?? (a.hidden.has(s.id) ? [] : [s])
        let hit = false
        const next: Stroke[] = []
        for (const pc of pieces) {
          const out = eraseSplit(pc, pt[0], pt[1], r, () => nanoid(10))
          if (out) {
            hit = true
            next.push(...out)
          } else next.push(pc)
        }
        if (hit) {
          a.work.set(s.id, next)
          a.hidden.add(s.id)
          changed = true
        }
      } else if (!a.hidden.has(s.id) && hitStroke(s, pt[0], pt[1], r)) {
        a.hidden.add(s.id)
        changed = true
      }
    }
    // Tẩy chạm băng che → gỡ băng
    if (!st.eraseHLOnly) for (const t of tps ?? []) if (inBox(pt, t, r)) a.tapeHit.add(t.id)
    return changed
  }

  /* Giữ yên bút → nắn hình (dạ quang: chỉ nắn thành đường thẳng) */
  const armHold = (pt: Pt) => {
    clearTimeout(hold.current.timer)
    if (propsRef.current.settings.holdToShape === false) return
    hold.current = {
      x: pt[0],
      y: pt[1],
      timer: window.setTimeout(() => {
        const a = active.current
        if (a?.mode !== 'draw' || a.snapped || a.ruled) return
        const shape = a.stroke.tool === 'highlighter' ? straightenLine(a.stroke.points) : recognizeShape(a.stroke.points)
        if (!shape) return
        a.stroke = { ...a.stroke, points: shape, shape: 1 }
        a.snapped = true
        predicted.current = []
        navigator.vibrate?.(8)
        schedule()
      }, 520),
    }
  }

  /** Huỷ thao tác đang dở (ngón thứ hai chạm xuống, bút đè lên ngón tay, trình duyệt cướp cử chỉ) */
  const cancelActive = () => {
    const a = active.current
    if (!a) return
    active.current = null
    predicted.current = []
    clearTimeout(hold.current.timer)
    if (a.mode === 'erase') setHidden(null)
    else if (a.mode === 'move' || a.mode === 'scale' || a.mode === 'rotate') {
      xform.current = null
      setHidden(null)
      if (boxRef.current) boxRef.current.style.transform = ''
      itemsRef.current?.querySelectorAll<HTMLElement>('[data-item]').forEach((el) => (el.style.transform = ''))
    }
    schedule()
  }

  /** Vùng chọn trúng chỗ nào: tay nắm xoay, tay nắm co giãn, bên trong khung, hay bên ngoài */
  const selRegion = (pt: Pt): 'scale' | 'move' | 'rotate' | null => {
    const b = selRef.current.selBounds
    if (!b) return null
    const pad = px(8)
    if (Math.hypot(pt[0] - (b[0] + b[2]) / 2, pt[1] - (b[1] - pad - px(24))) < px(16)) return 'rotate'
    if (Math.hypot(pt[0] - (b[2] + pad), pt[1] - (b[3] + pad)) < px(16)) return 'scale'
    if (pt[0] > b[0] - pad && pt[0] < b[2] + pad && pt[1] > b[1] - pad && pt[1] < b[3] + pad) return 'move'
    return null
  }

  /** Chạm nhẹ vào băng che (lật mở) hoặc vùng liên kết (đi tới) */
  const tapAt = (pt: Pt): boolean => {
    const { links: lks, tapes: tps, onSheetPatch, onFollowLink, settings: st } = propsRef.current
    const lk = [...(lks ?? [])].reverse().find((l) => inBox(pt, l, 0))
    if (lk) {
      if (st.tool === 'link' && !propsRef.current.readOnly) setLinkEdit({ id: lk.id, isNew: false })
      else if (lk.target) onFollowLink?.(lk.target)
      return true
    }
    const tp = [...(tps ?? [])].reverse().find((t) => inBox(pt, t, 0))
    if (tp && onSheetPatch) {
      onSheetPatch({ tapes: tps!.map((t) => (t.id === tp.id ? { ...t, open: !t.open } : t)) })
      return true
    }
    return false
  }

  /* ---------- Thước: kéo một ngón, xoay hai ngón ---------- */
  const rulerPointerDown = (e: React.PointerEvent<HTMLCanvasElement>, pt: Pt) => {
    const r = propsRef.current.ruler
    if (!r) return false
    let d = rulerDrag.current
    if (!d) {
      if (!onRuler(pt)) return false
      d = rulerDrag.current = { ptrs: new Map(), base: r, start: new Map() }
      gestureClaim.active = true
      setRulerBusy(true)
    }
    capture(e.currentTarget, e.pointerId)
    d.ptrs.set(e.pointerId, pt)
    // bắt đầu lại phép biến đổi từ vị trí hiện tại với tập ngón mới
    d.base = propsRef.current.ruler!
    d.start = new Map(d.ptrs)
    return true
  }
  const rulerPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = rulerDrag.current
    if (!d || !d.ptrs.has(e.pointerId)) return false
    d.ptrs.set(e.pointerId, toPoint(e.nativeEvent))
    const ids = [...d.ptrs.keys()]
    const b = d.base
    let next: RulerState
    if (ids.length >= 2) {
      const [a0, b0] = [d.start.get(ids[0])!, d.start.get(ids[1])!]
      const [a1, b1] = [d.ptrs.get(ids[0])!, d.ptrs.get(ids[1])!]
      let angle = b.angle + Math.atan2(b1[1] - a1[1], b1[0] - a1[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0])
      // hít vào các góc tròn 0°, 15°, 30°, 45°…
      const deg = (angle * 180) / Math.PI
      const snap = Math.round(deg / 15) * 15
      if (Math.abs(deg - snap) < 2) angle = (snap * Math.PI) / 180
      next = { ...b, angle, x: b.x + (a1[0] + b1[0] - a0[0] - b0[0]) / 2, y: b.y + (a1[1] + b1[1] - a0[1] - b0[1]) / 2 }
    } else {
      const s = d.start.get(ids[0])!
      const c = d.ptrs.get(ids[0])!
      next = { ...b, x: b.x + c[0] - s[0], y: b.y + c[1] - s[1] }
    }
    propsRef.current.onRulerChange?.(next)
    return true
  }
  const rulerPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = rulerDrag.current
    if (!d || !d.ptrs.has(e.pointerId)) return false
    d.ptrs.delete(e.pointerId)
    if (!d.ptrs.size) {
      rulerDrag.current = null
      gestureClaim.active = false
      setRulerBusy(false)
    } else {
      d.base = propsRef.current.ruler!
      d.start = new Map(d.ptrs)
    }
    return true
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isTouch = e.pointerType === 'touch'
    const isPen = e.pointerType === 'pen'
    const pt = toPoint(e.nativeEvent)
    // Chế độ chỉ đọc: chỉ còn chạm băng che / liên kết
    if (readOnly) {
      tapCand.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }
      return
    }
    // Ngón tay / chuột trên thước → kéo, xoay thước (bút thì viết dọc mép thước)
    if (!isPen && (rulerDrag.current || onRuler(pt)) && rulerPointerDown(e, pt)) {
      if (isTouch) touches.current.add(e.pointerId)
      e.preventDefault()
      return
    }
    if (isTouch) {
      // ngón đầu tiên của một lần chạm mới: dọn các ngón cũ bị sót (nhấc tay ngoài trang)
      if (e.isPrimary) touches.current.clear()
      touches.current.add(e.pointerId)
      // Ngón thứ hai: đây là cử chỉ (chụm, chạm hai ngón) → bỏ nét ngón tay đang vẽ dở
      if (touches.current.size > 1) {
        tapCand.current = null
        if (active.current?.touch) cancelActive()
        return
      }
    }
    if (active.current) {
      // Bút luôn được ưu tiên: lòng bàn tay/ngón tay chạm trước thì bỏ, nhường cho bút
      if (isPen && active.current.touch) cancelActive()
      else return
    }
    const { settings, onPenDetected } = propsRef.current
    if (isPen) onPenDetected?.()
    if (isTouch) {
      if (settings.penOnly) {
        // ngón tay không vẽ, nhưng chạm nhẹ vẫn lật băng che / mở liên kết
        tapCand.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }
        return
      }
      // Vết chạm to bất thường = lòng bàn tay tì lên màn hình
      if (e.width > 80 || e.height > 80) return
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    // Nghe lại bản ghi: chạm vào nét → tua tới lúc nét đó được viết
    const seek = propsRef.current.onSeekStroke
    if (seek) {
      const r = px(10)
      const hit = [...propsRef.current.strokes].reverse().find((st) => st.at !== undefined && hitStroke(st, pt[0], pt[1], r))
      if (hit) seek(hit)
      return
    }
    // Đang soạn chữ: chạm ra ngoài chỉ để kết thúc soạn
    if (editingRef.current) {
      commitText()
      return
    }
    if (linkEdit) setLinkEdit(null)
    const base = { pointerId: e.pointerId, touch: isTouch, t0: e.timeStamp }
    if (settings.tool === 'text') {
      if (!propsRef.current.items) return
      const hit = hitItem(propsRef.current.items, pt[0], pt[1])
      if (hit?.type === 'text') {
        startEditing({ ...hit }, false)
      } else {
        const size = settings.size
        const w = Math.min(380, width - 24 - pt[0])
        startEditing(
          {
            id: nanoid(10),
            type: 'text',
            text: '',
            color: settings.color,
            size,
            // đặt dòng chữ đầu tiên ngay dưới điểm chạm
            x: r2(Math.max(8, Math.min(pt[0] - TEXT_PAD, width - 120))),
            y: r2(Math.max(8, pt[1] - (size * TEXT_LINE) / 2 - TEXT_PAD)),
            w: Math.max(120, w),
            h: size * TEXT_LINE + TEXT_PAD * 2,
          },
          true,
        )
      }
      return
    }
    capture(e.currentTarget, e.pointerId)
    const erasing = settings.tool === 'eraser' || (isPen && (e.buttons & 32) === 32)
    if (erasing) {
      const a: Extract<Active, { mode: 'erase' }> = {
        ...base,
        mode: 'erase',
        hidden: new Set(),
        work: settings.eraserMode === 'partial' ? new Map() : null,
        tapeHit: new Set(),
      }
      active.current = a
      if (eraseAt(pt, a)) setHidden(new Set(a.hidden))
      cursor.current = { x: pt[0], y: pt[1] }
    } else if (settings.tool === 'lasso') {
      const region = selRegion(pt)
      const b = selRef.current.selBounds
      if (region === 'rotate' && b) {
        const cx = (b[0] + b[2]) / 2
        const cy = (b[1] + b[3]) / 2
        active.current = { ...base, mode: 'rotate', cx, cy, a0: Math.atan2(pt[1] - cy, pt[0] - cx), r: 0 }
        xform.current = { ox: 0, oy: 0, dx: 0, dy: 0, k: 1, r: 0, cx, cy }
        setHidden(new Set(sel))
      } else if ((region === 'move' || region === 'scale') && b) {
        const pad = px(8)
        const ox = region === 'scale' ? b[0] - pad : 0
        const oy = region === 'scale' ? b[1] - pad : 0
        active.current = { ...base, mode: region, start: pt, ox, oy, dx: 0, dy: 0, k: 1, d0: Math.max(1, Math.hypot(pt[0] - ox, pt[1] - oy)) }
        xform.current = { ox, oy, dx: 0, dy: 0, k: 1 }
        setHidden(new Set(sel))
      } else {
        if (sel.length) setSel([])
        active.current = { ...base, mode: 'lasso', path: [pt] }
      }
    } else if (settings.tool === 'shape') {
      active.current = { ...base, mode: 'shape', start: pt, stroke: null }
    } else if (settings.tool === 'tape' || settings.tool === 'link') {
      if (settings.tool === 'link' && !propsRef.current.onSheetPatch) return
      active.current = { ...base, mode: 'rect', kind: settings.tool, start: pt, end: pt }
    } else {
      const laser = settings.tool === 'laser'
      const hl = settings.tool === 'highlighter'
      cursor.current = null
      const kind = !laser && !hl ? settings.penKind : undefined
      const p0 = kind === 'pencil' && isPen ? withTilt(pt, e.nativeEvent) : pt
      // Bắt đầu sát mép thước → kẻ thẳng dọc mép
      let ruled: Extract<Active, { mode: 'draw' }>['ruled']
      const l = !laser ? rulerLocal(pt) : null
      if (l && Math.abs(l.u) <= l.r.len / 2 + px(10) && Math.abs(l.v) <= RULER_W / 2 + px(26)) {
        const side = l.v < 0 ? -1 : 1
        const off = side * (RULER_W / 2 + settings.size / 2 + 0.5)
        const ox = l.r.x - l.uy * off
        const oy = l.r.y + l.ux * off
        ruled = { ox, oy, ux: l.ux, uy: l.uy, t0: (pt[0] - ox) * l.ux + (pt[1] - oy) * l.uy }
      }
      active.current = {
        ...base,
        mode: 'draw',
        laser,
        pen: isPen,
        ruled,
        stroke: {
          id: nanoid(10),
          tool: hl ? 'highlighter' : 'pen',
          color: settings.color,
          size: settings.size,
          points: [p0],
          sim: !isPen || !(e.pressure > 0),
          at: Date.now(),
          ...(kind ? { kind } : null),
          ...(ruled ? { shape: 1 as const, points: [[r2(ruled.ox + ruled.ux * ruled.t0), r2(ruled.oy + ruled.uy * ruled.t0), 0.5]] } : null),
        },
      }
      if (!laser && !ruled) armHold(pt)
    }
    schedule()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (rulerPointerMove(e)) return
    const a = active.current
    const ne = e.nativeEvent
    if (!a) {
      if (readOnly || e.pointerType === 'touch') return
      const tool = propsRef.current.settings.tool
      // Con trỏ tẩy khi di chuột/bút lơ lửng; bút lơ lửng thì xem trước đầu bút
      if (tool === 'eraser' || (e.pointerType === 'pen' && e.buttons === 0 && tool !== 'lasso' && tool !== 'text')) {
        const pt = toPoint(ne)
        cursor.current = { x: pt[0], y: pt[1], pen: e.pointerType === 'pen' }
        schedule()
      } else if (tool === 'lasso') {
        const r = selRegion(toPoint(ne))
        e.currentTarget.style.cursor = r === 'scale' ? 'nwse-resize' : r === 'move' ? 'move' : r === 'rotate' ? 'grab' : ''
      }
      return
    }
    if (a.pointerId !== e.pointerId) return
    const events = ne.getCoalescedEvents?.() ?? []
    const list = events.length ? events : [ne]
    if (a.mode === 'draw') {
      const pts = a.stroke.points
      if (a.ruled) {
        // Kẻ dọc mép thước: chiếu điểm lên mép
        const p = toPoint(ne)
        const g = a.ruled
        const t = (p[0] - g.ox) * g.ux + (p[1] - g.oy) * g.uy
        a.stroke = { ...a.stroke, points: [pts[0], [r2(g.ox + g.ux * t), r2(g.oy + g.uy * t), 0.5]] }
      } else if (a.snapped) {
        // Đã nắn thành đường thẳng: kéo tiếp để chỉnh điểm cuối
        if (pts.length === 2) {
          const p = toPoint(ne)
          a.stroke = { ...a.stroke, points: [pts[0], [p[0], p[1], 0.5]] }
        }
      } else {
        const pencil = a.stroke.kind === 'pencil' && a.pen
        for (const ev of list) {
          const p = pencil ? withTilt(toPoint(ev), ev) : toPoint(ev)
          const q = pts[pts.length - 1]
          // áp lực làm mượt theo thời gian: nét không phình xẹp theo rung tay
          if (a.pen && !a.stroke.sim) p[2] = smoothPressure(q[2], p[2])
          // bỏ điểm trùng để giữ dữ liệu gọn (nhưng vẫn cập nhật áp lực)
          if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.3) pts.push(p)
          else if (pts.length > 1) q[2] = p[2]
        }
        const last = pts[pts.length - 1]
        if (!a.laser && Math.hypot(last[0] - hold.current.x, last[1] - hold.current.y) > px(3)) armHold(last)
        // Điểm đoán trước (Safari/Chrome): nét bám sát đầu bút, độ trễ cảm nhận thấp hơn
        const pred = a.pen ? (ne.getPredictedEvents?.() ?? []) : []
        predicted.current = pred.slice(0, 3).map((ev) => {
          const p = toPoint(ev)
          p[2] = last[2]
          return p
        })
      }
    } else if (a.mode === 'erase') {
      let changed = false
      for (const ev of list) {
        const pt = toPoint(ev)
        if (eraseAt(pt, a)) changed = true
        cursor.current = { x: pt[0], y: pt[1] }
      }
      if (changed) setHidden(new Set(a.hidden))
    } else if (a.mode === 'lasso') {
      for (const ev of list) {
        const p = toPoint(ev)
        const q = a.path[a.path.length - 1]
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > px(2)) a.path.push(p)
      }
    } else if (a.mode === 'shape') {
      const p = toPoint(ne)
      if (Math.hypot(p[0] - a.start[0], p[1] - a.start[1]) > px(4)) {
        const st = propsRef.current.settings
        a.stroke = {
          id: a.stroke?.id ?? nanoid(10),
          tool: 'pen',
          color: st.color,
          size: st.size,
          shape: 1,
          at: Date.now(),
          points: shapePoints(st.shapeKind ?? 'rect', a.start, p),
        }
      }
    } else if (a.mode === 'rect') {
      a.end = toPoint(ne)
    } else if (a.mode === 'rotate') {
      const p = toPoint(ne)
      let r = Math.atan2(p[1] - a.cy, p[0] - a.cx) - a.a0
      // hít vào 0°, 90°, 180°, 270°
      const q = Math.round(r / (Math.PI / 2)) * (Math.PI / 2)
      if (Math.abs(r - q) < 0.06) r = q
      a.r = r
      xform.current = { ox: 0, oy: 0, dx: 0, dy: 0, k: 1, r, cx: a.cx, cy: a.cy }
      const ds = displayWidth / width
      const box = boxRef.current
      if (box) {
        box.style.transformOrigin = 'center'
        box.style.transform = `rotate(${r}rad)`
      }
      const itemsEl = itemsRef.current
      if (itemsEl) {
        for (const it of selRef.current.selItems) {
          const el = itemsEl.querySelector<HTMLElement>(`[data-item="${it.id}"]`)
          if (!el) continue
          const [nx, ny] = rot(it.x + it.w / 2, it.y + it.h / 2, a.cx, a.cy, r)
          el.style.transform = `translate(${(nx - it.x - it.w / 2) * ds}px, ${(ny - it.y - it.h / 2) * ds}px)`
        }
      }
    } else {
      const p = toPoint(ne)
      if (a.mode === 'move') {
        a.dx = p[0] - a.start[0]
        a.dy = p[1] - a.start[1]
      } else {
        a.k = Math.max(0.15, Math.min(8, Math.hypot(p[0] - a.ox, p[1] - a.oy) / a.d0))
      }
      xform.current = { ox: a.ox, oy: a.oy, dx: a.dx, dy: a.dy, k: a.k }
      const ds = displayWidth / width
      const itemsEl = itemsRef.current
      if (itemsEl) {
        for (const it of selRef.current.selItems) {
          const el = itemsEl.querySelector<HTMLElement>(`[data-item="${it.id}"]`)
          if (!el) continue
          // gốc biến đổi tính theo góc trên-trái của chính phần tử (transform-origin: 0 0)
          const tx = (a.ox + (it.x - a.ox) * a.k + a.dx - it.x) * ds
          const ty = (a.oy + (it.y - a.oy) * a.k + a.dy - it.y) * ds
          el.style.transform = `translate(${tx}px, ${ty}px) scale(${a.k})`
        }
      }
      const box = boxRef.current
      if (box) {
        box.style.transformOrigin = `${(a.ox - (selRef.current.selBounds?.[0] ?? 0) + px(8)) * ds}px ${(a.oy - (selRef.current.selBounds?.[1] ?? 0) + px(8)) * ds}px`
        box.style.transform = `translate(${a.dx * ds}px, ${a.dy * ds}px) scale(${a.k})`
      }
    }
    schedule()
  }

  const finish = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (rulerPointerUp(e)) {
      if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
      return
    }
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
    // Chạm nhẹ (ngón tay khi chỉ bút viết, hoặc chế độ chỉ đọc)
    const tc = tapCand.current
    if (tc && tc.id === e.pointerId) {
      tapCand.current = null
      if (e.type === 'pointerup' && e.timeStamp - tc.t < 350 && Math.hypot(e.clientX - tc.x, e.clientY - tc.y) < 10) tapAt(toPoint(e.nativeEvent))
      return
    }
    const a = active.current
    if (!a || a.pointerId !== e.pointerId) return
    // Trình duyệt cướp cử chỉ của ngón tay (cuộn/chụm) → bỏ nét dở, không lưu vết lạ
    if (e.type === 'pointercancel' && a.touch) {
      cancelActive()
      return
    }
    active.current = null
    predicted.current = []
    clearTimeout(hold.current.timer)
    const P = propsRef.current
    const { strokes: cur, onChange, settings } = P
    const quick = e.timeStamp - a.t0 < 350

    if (a.mode === 'draw') {
      // Chạm nhẹ bằng bút lên băng che / liên kết → lật/mở thay vì chấm mực
      const b = bboxOf(a.stroke.points)
      if (quick && !a.laser && b[2] - b[0] < px(5) && b[3] - b[1] < px(5) && tapAt(a.stroke.points[0])) {
        schedule()
        return
      }
    }

    if (a.mode === 'draw' && a.laser) {
      lasers.current.strokes.push(a.stroke)
      lasers.current.last = performance.now()
      schedule()
    } else if (a.mode === 'draw' && !a.snapped && !a.ruled && a.stroke.tool === 'pen' && settings.scribbleErase !== false && isScribble(a.stroke.points)) {
      // Gạch xoá: nét gạch đè lên chữ → xoá chữ đó, không để lại nét gạch
      const ids = new Set(scribbleTargets(cur, a.stroke.points, px(3)))
      if (ids.size) {
        navigator.vibrate?.(10)
        schedule()
        onChange(cur.filter((s) => !ids.has(s.id)))
      } else commitStroke(a.stroke)
    } else if (a.mode === 'draw') {
      let s = a.stroke
      // Dạ quang kẻ thẳng
      if (s.tool === 'highlighter' && settings.hlStraight && !s.shape) {
        const line = straightenLine(s.points)
        if (line) s = { ...s, points: line, shape: 1 }
      }
      if (s.shape && s.points.length === 2 && Math.hypot(s.points[1][0] - s.points[0][0], s.points[1][1] - s.points[0][1]) < 1) s = { ...s, points: [s.points[0]], shape: undefined }
      commitStroke(s)
    } else if (a.mode === 'shape') {
      if (a.stroke) commitStroke(a.stroke)
      else schedule()
    } else if (a.mode === 'rect') {
      const [x0, y0] = a.start
      const [x1, y1] = a.end
      const w = Math.abs(x1 - x0)
      const h = Math.abs(y1 - y0)
      schedule()
      if (w < px(8) && h < px(8)) {
        tapAt(a.start)
        return
      }
      const box = { x: r2(Math.min(x0, x1)), y: r2(Math.min(y0, y1)), w: r2(Math.max(w, 12)), h: r2(Math.max(h, 12)) }
      if (a.kind === 'tape') {
        P.onSheetPatch?.({ tapes: [...(P.tapes ?? []), { id: nanoid(8), ...box, color: settings.color }] })
      } else {
        const id = nanoid(8)
        P.onSheetPatch?.({ links: [...(P.links ?? []), { id, ...box, target: '' }] })
        setLinkEdit({ id, isNew: true })
      }
    } else if (a.mode === 'erase') {
      if (a.tapeHit.size) P.onSheetPatch?.({ tapes: (P.tapes ?? []).filter((t) => !a.tapeHit.has(t.id)) })
      if (a.work && a.work.size) {
        const pieces = [...a.work.values()].flat()
        erasedPieces.current = pieces
        settling.current = true
        schedule()
        onChange(cur.flatMap((s) => a.work!.get(s.id) ?? [s]))
        setHidden(null)
      } else {
        setHidden(null)
        if (a.hidden.size) onChange(cur.filter((s) => !a.hidden.has(s.id)))
      }
      P.onEraseEnd?.()
    } else if (a.mode === 'lasso') {
      setSel(pickInLasso(cur, P.items ?? EMPTY_ITEMS, a.path, px(6)))
      schedule()
    } else if (a.mode === 'rotate') {
      settling.current = true
      setHidden(null)
      const its = P.items
      if (Math.abs(a.r) > 0.002) {
        const touchesItems = its?.some((it) => selSet.has(it.id))
        onChange(
          cur.map((s) => (selSet.has(s.id) ? { ...s, points: s.points.map((p) => [...rot(p[0], p[1], a.cx, a.cy, a.r).map(r2), p[2]]) } : s)),
          touchesItems
            ? its!.map((it) => {
                if (!selSet.has(it.id)) return it
                const [nx, ny] = rot(it.x + it.w / 2, it.y + it.h / 2, a.cx, a.cy, a.r)
                return { ...it, x: r2(nx - it.w / 2), y: r2(ny - it.h / 2) }
              })
            : undefined,
        )
      }
      xform.current = null
      schedule()
    } else {
      const moved = Math.abs(a.dx) + Math.abs(a.dy) > px(1.5) || a.k !== 1
      settling.current = true
      setHidden(null)
      const its = P.items
      if (moved) {
        const { ox, oy, dx, dy, k } = a
        const touchesItems = its?.some((it) => selSet.has(it.id))
        onChange(
          cur.map((s) =>
            selSet.has(s.id)
              ? {
                  ...s,
                  size: Math.round(s.size * k * 100) / 100,
                  points: s.points.map((p) => [r2(ox + (p[0] - ox) * k + dx), r2(oy + (p[1] - oy) * k + dy), p[2]]),
                }
              : s,
          ),
          touchesItems ? its!.map((it) => (selSet.has(it.id) ? transformItem(it, ox, oy, dx, dy, k) : it)) : undefined,
        )
      } else if (a.mode === 'move' && sel.length === 1) {
        // Chạm vào hộp chữ đang được chọn → sửa chữ
        const only = its?.find((it) => it.id === sel[0])
        if (only?.type === 'text') startEditing({ ...only }, false)
      }
      xform.current = null
      schedule()
    }
  }

  /** Lưu nét: vẫn hiển thị trên lớp tạm cho tới khi lớp chính nhận nét → không giật hình */
  const commitStroke = (s: Stroke) => {
    const { strokes: cur, onChange, onStrokeCommitted } = propsRef.current
    pending.current = s
    schedule()
    onChange([...cur, s])
    onStrokeCommitted?.(s)
  }

  const onPointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && !rulerDrag.current?.ptrs.has(e.pointerId)) touches.current.delete(e.pointerId)
    if (!active.current && cursor.current) {
      cursor.current = null
      schedule()
    }
  }

  /* ---------- Thao tác trên vùng chọn ---------- */
  const hasSelItems = () => !!propsRef.current.items?.some((it) => selSet.has(it.id))
  const recolor = (color: string) => {
    const { strokes: cur, items: its, onChange } = propsRef.current
    onChange(
      cur.map((s) => (selSet.has(s.id) ? { ...s, color } : s)),
      hasSelItems() ? its!.map((it) => (selSet.has(it.id) && it.type === 'text' ? { ...it, color } : it)) : undefined,
    )
  }
  const reweight = (f: number) => {
    const { strokes: cur, onChange } = propsRef.current
    onChange(cur.map((s) => (selSet.has(s.id) ? { ...s, size: Math.max(0.8, Math.min(60, Math.round(s.size * f * 100) / 100)) } : s)))
  }
  const removeSel = () => {
    const { strokes: cur, items: its, onChange } = propsRef.current
    onChange(
      cur.filter((s) => !selSet.has(s.id)),
      hasSelItems() ? its!.filter((it) => !selSet.has(it.id)) : undefined,
    )
    setSel([])
  }
  const duplicateSel = () => {
    const off = 24
    const { strokes: cur, items: its, onChange } = propsRef.current
    const copies = selStrokes.map((s) => ({
      ...s,
      id: nanoid(10),
      points: s.points.map((p) => [r2(p[0] + off), r2(p[1] + off), p[2]]),
    }))
    const itemCopies = selItems.map((it) => ({ ...it, id: nanoid(10), x: r2(it.x + off), y: r2(it.y + off) }))
    onChange([...cur, ...copies], itemCopies.length ? [...(its ?? []), ...itemCopies] : undefined)
    setSel([...copies.map((s) => s.id), ...itemCopies.map((it) => it.id)])
  }
  /** Chép vào bộ nhớ tạm; hệ thống chỉ giữ "dấu" để biết lúc dán còn là của mình không */
  const copySel = (sys?: DataTransfer | null) => {
    if (!props.clipId) return
    const stamp = setInkClip(selStrokes, selItems, props.clipId)
    if (sys) sys.setData('text/plain', stamp)
    else navigator.clipboard?.writeText(stamp).catch(() => {})
  }
  /** Chép vùng chọn thành ảnh PNG (dán vào tin nhắn, tài liệu khác) */
  const copyAsImage = () => {
    const b = boundsOf(selStrokes)
    if (!b) return
    const blob = strokesPng(selStrokes, b)
    const fallback = async () => {
      const { downloadBlob } = await import('./exportPdf')
      downloadBlob(await blob, 'muc-vung-chon.png')
      toast('Đã lưu ảnh vùng chọn.')
    }
    try {
      // Safari cần ClipboardItem nhận Promise ngay trong cú chạm
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .then(() => toast('Đã chép ảnh — dán vào nơi khác bằng ⌘V.'))
        .catch(fallback)
    } catch {
      fallback()
    }
  }
  const [ocrBusy, setOcrBusy] = useState(false)
  /** Chuyển chữ viết tay trong vùng chọn thành hộp chữ gõ */
  const convertToText = async () => {
    const b = boundsOf(selStrokes)
    if (!b || ocrBusy) return
    setOcrBusy(true)
    try {
      const { recognizeStrokes } = await import('./ocr')
      const text = await recognizeStrokes(selStrokes.filter((s) => s.tool === 'pen'))
      if (!text) {
        toast('Không nhận ra chữ trong vùng này.')
        return
      }
      const { strokes: cur, items: its = EMPTY_ITEMS, onChange } = propsRef.current
      const ids = new Set(selStrokes.map((s) => s.id))
      const size = 20
      const color = selStrokes.find((s) => s.tool === 'pen')?.color ?? PEN_COLORS[0]
      const item: TextItem = { id: nanoid(10), type: 'text', text, color, size, x: r2(b[0]), y: r2(b[1]), w: r2(Math.max(160, b[2] - b[0])), h: size * TEXT_LINE + TEXT_PAD * 2 }
      onChange(
        cur.filter((s) => !ids.has(s.id)),
        [...its, item],
      )
      setSel([item.id])
      toast('Đã chuyển thành chữ gõ. Chạm vào hộp chữ để sửa.')
    } catch (err) {
      console.error(err)
      toast('Không nhận dạng được (cần mạng ở lần đầu để tải bộ nhận dạng).')
    } finally {
      setOcrBusy(false)
    }
  }
  const actions = useRef({ removeSel, duplicateSel, copySel })
  actions.current = { removeSel, duplicateSel, copySel }

  useEffect(() => {
    if (!sel.length) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest?.('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        actions.current.removeSel()
      } else if (e.key === 'Escape') {
        setSel([])
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        actions.current.duplicateSel()
      }
    }
    // ⌘C / ⌘X khi đang có vùng chọn (trừ khi đang bôi đen chữ ở chỗ khác)
    const onCopy = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement
      if (t?.closest?.('input, textarea, [contenteditable="true"]') || document.getSelection()?.toString()) return
      if (!propsRef.current.clipId) return
      e.preventDefault()
      actions.current.copySel(e.clipboardData)
      if (e.type === 'cut') actions.current.removeSel()
    }
    // Chạm ra ngoài trang → bỏ chọn
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (rootRef.current?.contains(t) || (t as HTMLElement).closest?.('[role="toolbar"]')) return
      setSel([])
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCopy)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCopy)
    }
  }, [sel.length])

  const patternId = 'pp' + useId().replace(/:/g, '')
  const ds = displayWidth / width
  const pad = 8
  const ruler = props.ruler
  const editingLink = linkEdit ? links.find((l) => l.id === linkEdit.id) : null

  return (
    <div ref={rootRef} className={`ink-surface ${className ?? ''}`} style={{ width: displayWidth, height: displayHeight, ...props.style }}>
      <PaperPattern id={patternId} paper={paper} width={width} height={height} />
      {background}
      {items.length > 0 && <ItemsLayer ref={itemsRef} items={items} ds={ds} ownerId={ownerId} hiddenId={editing && !editing.isNew ? editing.item.id : null} />}
      {near && <canvas ref={inkRef} width={pxW} height={pxH} className="ink-layer" />}
      {/* Băng che nằm trên mực, dưới lớp nhận thao tác */}
      {tapes.length > 0 && (
        <div className="ink-tapes" aria-hidden>
          {tapes.map((t) => (
            <div
              key={t.id}
              className={`ink-tape ${t.open ? 'is-open' : ''}`}
              style={{ left: t.x * ds, top: t.y * ds, width: t.w * ds, height: t.h * ds, ['--tape' as string]: t.color }}
            />
          ))}
        </div>
      )}
      {near && (
        <canvas
          ref={liveRef}
          width={pxW}
          height={pxH}
          className={`ink-live tool-${settings.tool}`}
          style={{ touchAction: settings.penOnly || readOnly ? 'pan-x pan-y' : 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={finish}
          onPointerLeave={onPointerLeave}
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
      {(links.length > 0 || ruler) && (
        <div className="ink-overlay" aria-hidden>
          {links.map((l) => (
            <div key={l.id} className={`ink-link ${settings.tool === 'link' ? 'is-editing' : ''}`} style={{ left: l.x * ds, top: l.y * ds, width: l.w * ds, height: l.h * ds }}>
              <Link2 size={12} strokeWidth={2} />
            </div>
          ))}
          {ruler && <RulerView ruler={ruler} ds={ds} busy={rulerBusy} />}
        </div>
      )}
      {editing && (
        <div className="ink-overlay">
          <TextEditor
            item={editing.item}
            ds={ds}
            onInput={(text, h) => setEditing((ed) => (ed ? { ...ed, item: { ...ed.item, text, h: r2(h) } } : ed))}
            onDone={commitText}
          />
        </div>
      )}
      {editingLink && !readOnly && (
        <div className="ink-overlay">
          <LinkEditor
            link={editingLink}
            ds={ds}
            surfaceW={displayWidth}
            targets={props.linkTargets ?? []}
            onSave={(target) => {
              props.onSheetPatch?.({ links: links.map((l) => (l.id === editingLink.id ? { ...l, target } : l)) })
              setLinkEdit(null)
            }}
            onDelete={() => {
              props.onSheetPatch?.({ links: links.filter((l) => l.id !== editingLink.id) })
              setLinkEdit(null)
            }}
            onClose={() => {
              if (!editingLink.target) props.onSheetPatch?.({ links: links.filter((l) => l.id !== editingLink.id) })
              setLinkEdit(null)
            }}
          />
        </div>
      )}
      {selBounds && !readOnly && (
        <div className="ink-overlay" aria-hidden={false}>
          <div
            ref={boxRef}
            className="ink-selection"
            style={{
              left: selBounds[0] * ds - pad,
              top: selBounds[1] * ds - pad,
              width: (selBounds[2] - selBounds[0]) * ds + pad * 2,
              height: (selBounds[3] - selBounds[1]) * ds + pad * 2,
            }}
          >
            <span className="ink-selection-rotate" />
            <span className="ink-selection-handle" />
          </div>
          <SelectionBar
            top={selBounds[1] * ds - pad - 30}
            bottom={selBounds[3] * ds + pad}
            left={selBounds[0] * ds}
            right={selBounds[2] * ds}
            surfaceW={displayWidth}
            surfaceH={displayHeight}
            count={sel.length}
            color={selColor(selStrokes, selItems)}
            canColor={selStrokes.length > 0 || selItems.some((it) => it.type === 'text')}
            hasStrokes={selStrokes.length > 0}
            canText={!!props.items && selStrokes.some((s) => s.tool === 'pen')}
            ocrBusy={ocrBusy}
            onColor={recolor}
            onWeight={reweight}
            onText={convertToText}
            onImage={copyAsImage}
            onSticker={props.onSaveSticker ? () => props.onSaveSticker!(selStrokes, selItems) : undefined}
            onDuplicate={duplicateSel}
            onCopy={props.clipId ? () => copySel() : undefined}
            onDelete={removeSel}
          />
        </div>
      )}
    </div>
  )
})

/** Giữ con trỏ trên canvas khi kéo ra ngoài; con trỏ đã nhấc thì bỏ qua lỗi */
function capture(el: Element, id: number) {
  try {
    el.setPointerCapture(id)
  } catch {
    /* con trỏ không còn hoạt động */
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100
const HOVER_HL_ALPHA = 0.3
const EMPTY_ITEMS: SheetItem[] = []
const EMPTY_TAPES: Tape[] = []
const EMPTY_LINKS: InkLink[] = []

const inBox = (p: Pt, b: { x: number; y: number; w: number; h: number }, r: number) =>
  p[0] >= b.x - r && p[0] <= b.x + b.w + r && p[1] >= b.y - r && p[1] <= b.y + b.h + r

function rot(x: number, y: number, cx: number, cy: number, r: number): [number, number] {
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]
}

function bboxOf(pts: Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of pts) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

/** Vẽ các nét ra ảnh PNG nền trong suốt, độ phân giải gấp đôi */
function strokesPng(strokes: Stroke[], b: Box): Promise<Blob> {
  const padd = 12
  const k = 2
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round((b[2] - b[0] + padd * 2) * k))
  c.height = Math.max(1, Math.round((b[3] - b[1] + padd * 2) * k))
  const ctx = c.getContext('2d')!
  ctx.setTransform(k, 0, 0, k, (-b[0] + padd) * k, (-b[1] + padd) * k)
  drawAll(ctx, strokes)
  return new Promise((res, rej) => c.toBlob((bl) => (bl ? res(bl) : rej(new Error('png'))), 'image/png'))
}

function selColor(strokes: Stroke[], items: SheetItem[]): string | null {
  const colors = new Set<string>()
  for (const s of strokes) colors.add(s.color)
  for (const it of items) if (it.type === 'text') colors.add(it.color)
  return colors.size === 1 ? [...colors][0] : null
}

function inPolygon(x: number, y: number, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Nét được chọn khi phần lớn điểm của nó nằm trong vòng lasso; chạm nhẹ thì chọn nét trên cùng */
function pickInLasso(strokes: Stroke[], items: SheetItem[], path: Pt[], tapRadius: number): string[] {
  let len = 0
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
  if (len < tapRadius * 2) {
    const [x, y] = path[0]
    for (let i = strokes.length - 1; i >= 0; i--) if (hitStroke(strokes[i], x, y, tapRadius)) return [strokes[i].id]
    const it = hitItem(items, x, y)
    return it ? [it.id] : []
  }
  const out: string[] = []
  // Đối tượng được chọn khi tâm của nó nằm trong vòng lasso
  for (const it of items) if (inPolygon(it.x + it.w / 2, it.y + it.h / 2, path)) out.push(it.id)
  for (const s of strokes) {
    const pts = s.points
    const step = Math.max(1, Math.floor(pts.length / 40))
    let inside = 0
    let total = 0
    for (let i = 0; i < pts.length; i += step) {
      total++
      if (inPolygon(pts[i][0], pts[i][1], path)) inside++
    }
    if (inside / total >= 0.5) out.push(s.id)
  }
  return out
}

/* ---------- Thước kẻ ---------- */

function RulerView({ ruler, ds, busy }: { ruler: RulerState; ds: number; busy: boolean }) {
  const w = ruler.len * ds
  const h = RULER_W * ds
  const mm = 3.7795 * ds // 1 mm theo khổ A4 794 đơn vị = 210 mm
  const deg = Math.round((((ruler.angle * 180) / Math.PI) % 360 + 360) % 360)
  return (
    <div
      className="ink-ruler"
      style={{
        left: ruler.x * ds - w / 2,
        top: ruler.y * ds - h / 2,
        width: w,
        height: h,
        transform: `rotate(${ruler.angle}rad)`,
        ['--mm' as string]: `${mm}px`,
      }}
    >
      <span className="ink-ruler-angle" style={{ opacity: busy ? 1 : 0.55 }}>
        {deg > 180 ? deg - 360 : deg}°
      </span>
    </div>
  )
}

/* ---------- Sửa liên kết ---------- */

function LinkEditor({
  link,
  ds,
  surfaceW,
  targets,
  onSave,
  onDelete,
  onClose,
}: {
  link: InkLink
  ds: number
  surfaceW: number
  targets: { id: string; label: string }[]
  onSave: (target: string) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [url, setUrl] = useState(/^https?:/.test(link.target) ? link.target : '')
  const W = 264
  const x = Math.max(6, Math.min(link.x * ds, surfaceW - W - 6))
  const y = (link.y + link.h) * ds + 8
  return (
    <div className="ink-popover" style={{ left: x, top: y, width: W }} onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Sửa liên kết">
      <div className="px-1 pb-1.5 text-xs font-medium text-muted-foreground">Đi tới trang</div>
      <div className="thin-scroll grid max-h-40 grid-cols-4 gap-1 overflow-y-auto px-1">
        {targets.map((t) => (
          <button
            key={t.id}
            onClick={() => onSave(t.id)}
            className={`h-8 rounded-md text-xs tabular-nums transition-colors hover:bg-accent ${link.target === t.id ? 'bg-ink-soft text-ink' : 'bg-muted/60'}`}
            title={t.label}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="px-1 pt-2.5 pb-1.5 text-xs font-medium text-muted-foreground">hoặc địa chỉ web</div>
      <form
        className="flex gap-1 px-1"
        onSubmit={(e) => {
          e.preventDefault()
          const v = url.trim()
          if (!v) return
          onSave(/^https?:\/\//i.test(v) ? v : `https://${v}`)
        }}
      >
        <input aria-label="Địa chỉ liên kết"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="vd: vi.wikipedia.org"
          inputMode="url"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
        />
        <button type="submit" className="h-8 rounded-md bg-foreground px-2.5 text-xs font-medium text-background">
          Lưu
        </button>
      </form>
      <div className="mt-2 flex justify-between px-1">
        <button onClick={onDelete} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-destructive">
          Xoá vùng liên kết
        </button>
        <button onClick={onClose} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent">
          Đóng
        </button>
      </div>
    </div>
  )
}

/* ---------- Thanh thao tác nổi trên vùng chọn ---------- */

const BAR_H = 40

function SelectionBar(props: {
  top: number
  bottom: number
  left: number
  right: number
  surfaceW: number
  surfaceH: number
  count: number
  color: string | null
  canColor: boolean
  hasStrokes: boolean
  canText: boolean
  ocrBusy: boolean
  onColor: (c: string) => void
  onWeight: (f: number) => void
  onText: () => void
  onImage: () => void
  onSticker?: () => void
  onDuplicate: () => void
  onCopy?: () => void
  onDelete: () => void
}) {
  const { top, bottom, left, right, surfaceW, surfaceH, count, color, canColor, hasStrokes, canText, ocrBusy } = props
  const [copied, setCopied] = useState(false)
  const [stuck, setStuck] = useState(false)
  const nBtn = 2 + (props.onCopy ? 1 : 0) + (hasStrokes ? 3 : 0) + (canText ? 1 : 0) + (props.onSticker ? 1 : 0)
  const want = (canColor ? PEN_COLORS.length * 28 + 9 : 0) + nBtn * 32 + 10
  const barW = Math.min(want, surfaceW - 12)
  const x = Math.max(6, Math.min((left + right) / 2 - barW / 2, surfaceW - barW - 6))
  const y = top - BAR_H - 8 >= 6 ? top - BAR_H - 8 : Math.min(bottom + 8, surfaceH - BAR_H - 6)
  return (
    <div
      className="ink-selbar thin-scroll"
      style={{ left: x, top: y, width: barW, height: BAR_H, overflowX: want > barW ? 'auto' : undefined }}
      onPointerDown={(e) => e.stopPropagation()}
      role="toolbar"
      aria-label={`Đã chọn ${count} đối tượng`}
    >
      {canColor && (
        <>
          {PEN_COLORS.map((c) => (
            <button key={c} onClick={() => props.onColor(c)} aria-label={`Đổi sang màu ${c}`} aria-pressed={color === c} className="ink-selbar-color">
              <span style={{ background: c }} />
            </button>
          ))}
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
        </>
      )}
      {hasStrokes && (
        <>
          <button onClick={() => props.onWeight(0.8)} className="ink-selbar-btn" aria-label="Nét mảnh hơn" title="Nét mảnh hơn">
            <Minus size={16} strokeWidth={1.75} />
          </button>
          <button onClick={() => props.onWeight(1.25)} className="ink-selbar-btn" aria-label="Nét dày hơn" title="Nét dày hơn">
            <Plus size={16} strokeWidth={1.75} />
          </button>
        </>
      )}
      {canText && (
        <button onClick={props.onText} disabled={ocrBusy} className="ink-selbar-btn" aria-label="Chuyển thành chữ gõ" title="Chuyển chữ viết tay thành chữ gõ">
          {ocrBusy ? <Loader2 size={16} className="animate-spin" /> : <TypeIcon size={16} strokeWidth={1.75} />}
        </button>
      )}
      {hasStrokes && (
        <button onClick={props.onImage} className="ink-selbar-btn" aria-label="Chép thành ảnh" title="Chép thành ảnh PNG">
          <ImageDown size={16} strokeWidth={1.75} />
        </button>
      )}
      {props.onSticker && (
        <button
          onClick={() => {
            props.onSticker!()
            setStuck(true)
            setTimeout(() => setStuck(false), 1200)
          }}
          className="ink-selbar-btn"
          aria-label="Lưu thành nhãn dán"
          title="Lưu thành nhãn dán để dùng lại"
        >
          {stuck ? <Check size={16} strokeWidth={2} className="text-ink" /> : <Sticker size={16} strokeWidth={1.75} />}
        </button>
      )}
      {props.onCopy && (
        <button
          onClick={() => {
            props.onCopy!()
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
          className="ink-selbar-btn"
          aria-label="Chép để dán sang trang khác"
          title="Chép (⌘C) — dán ở trang khác bằng ⌘V"
        >
          {copied ? <Check size={16} strokeWidth={2} className="text-ink" /> : <Copy size={16} strokeWidth={1.75} />}
        </button>
      )}
      <button onClick={props.onDuplicate} className="ink-selbar-btn" aria-label="Nhân bản" title="Nhân bản (⌘D)">
        <CopyPlus size={16} strokeWidth={1.75} />
      </button>
      <button onClick={props.onDelete} className="ink-selbar-btn hover:!text-destructive" aria-label="Xoá" title="Xoá (Delete)">
        <Trash2 size={16} strokeWidth={1.75} />
      </button>
    </div>
  )
}

/* ---------- Mẫu giấy vẽ bằng SVG: một lần, không tốn chi phí khi vẽ ---------- */

const TONE_VAR: Record<string, string> = {
  line: 'var(--paper-line)',
  margin: 'var(--paper-margin)',
  strong: PAPER_COLORS.strong,
  label: PAPER_COLORS.label,
  dot: 'var(--paper-dot)',
}

const GEOMETRY_PAPERS = new Set(['cornell', 'weekly', 'oly', 'music', 'isometric'])

export const PaperPattern = memo(function PaperPattern({ id, paper, width, height }: { id: string; paper?: Paper | InkPaper; width: number; height: number }) {
  if (!paper || paper === 'blank') return null
  if (GEOMETRY_PAPERS.has(paper)) {
    return (
      <svg className="paper-pattern" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
        {paperGeometry(paper, width, height).map((it, i) =>
          it.t === 'line' ? (
            <line key={i} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={TONE_VAR[it.tone]} strokeWidth={it.w} />
          ) : it.t === 'rect' ? (
            <rect key={i} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill="none" stroke={TONE_VAR[it.tone]} strokeWidth={1.2} />
          ) : it.t === 'dot' ? (
            <circle key={i} cx={it.x} cy={it.y} r={it.r} fill={TONE_VAR.dot} />
          ) : (
            <text key={i} x={it.x} y={it.y} fontSize={it.size} fontWeight={it.bold ? 600 : 400} fill={TONE_VAR.label} style={{ fontFamily: 'var(--font-sans)' }}>
              {it.text}
            </text>
          ),
        )}
      </svg>
    )
  }
  return (
    <svg className="paper-pattern" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        {paper === 'lined' && (
          <pattern id={id} width={width} height={32} patternUnits="userSpaceOnUse" y={8}>
            <line x1={0} x2={width} y1={31.5} y2={31.5} stroke="var(--paper-line)" strokeWidth={1} />
          </pattern>
        )}
        {paper === 'grid' && (
          <pattern id={id} width={28} height={28} patternUnits="userSpaceOnUse">
            <path d="M28 0H0V28" fill="none" stroke="var(--paper-line)" strokeWidth={0.8} />
          </pattern>
        )}
        {paper === 'dotted' && (
          <pattern id={id} width={26} height={26} patternUnits="userSpaceOnUse">
            <circle cx={13} cy={13} r={1.25} fill="var(--paper-dot)" />
          </pattern>
        )}
      </defs>
      <rect width={width} height={height} fill={`url(#${id})`} />
      {paper === 'lined' && <line x1={92} x2={92} y1={0} y2={height} stroke="var(--paper-margin)" strokeWidth={1} />}
    </svg>
  )
})
