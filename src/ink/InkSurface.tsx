import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { nanoid } from 'nanoid'
import { Check, Copy, CopyPlus, Trash2 } from 'lucide-react'
import { setInkClip } from './clipboard'
import type { Paper, SheetItem, Stroke, TextItem } from '../db'
import { ItemsLayer, TextEditor, TEXT_LINE, TEXT_PAD, hitItem, itemsBounds, transformItem } from './items'
import { boundsOf, drawAll, drawStroke, hitStroke, isFuture, type Replay } from './render'
import { recognizeShape } from './shapes'
import { isScribble, mapPressure, scribbleTargets, smoothPressure } from './gestures'
import { PAPER_COLORS, paperGeometry } from './paper'
import { PEN_COLORS } from './tools'

export type ToolId = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text' | 'laser'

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
}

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
  /** chủ sổ — để tải ảnh trên trang chia sẻ công khai */
  ownerId?: string
  settings: InkSettings
  paper?: Paper
  background?: ReactNode
  onPenDetected?: () => void
  /** id trang — bật chép/dán vùng chọn sang trang khác */
  clipId?: string
  readOnly?: boolean
  className?: string
  /** đang nghe lại bản ghi âm: nét viết sau thời điểm phát được vẽ mờ */
  replay?: Replay | null
  /** có giá trị → chạm vào nét để tua bản ghi tới lúc nét được viết (không vẽ) */
  onSeekStroke?: (s: Stroke) => void
}

const MAX_CANVAS_PIXELS = 14_000_000 // dưới giới hạn ~16.7M của Safari iOS

export const InkSurface = memo(function InkSurface(props: Props) {
  const { width, height, displayWidth, strokes, settings, paper, background, readOnly, className, ownerId, replay } = props
  const items = props.items ?? EMPTY_ITEMS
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
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5)
  let pxW = Math.round(displayWidth * dpr)
  let pxH = Math.round(displayHeight * dpr)
  if (pxW * pxH > MAX_CANVAS_PIXELS) {
    const f = Math.sqrt(MAX_CANVAS_PIXELS / (pxW * pxH))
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
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as [number, number, number, number]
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
  // Đối tượng vừa chèn (ảnh) → chọn sẵn để kéo/co giãn ngay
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
      const lc = liveRef.current
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
      if (boxRef.current) boxRef.current.style.transform = ''
      itemsRef.current?.querySelectorAll<HTMLElement>('[data-item]').forEach((el) => (el.style.transform = ''))
    }
  }, [strokes, hidden, pxW, pxH, near, width, replayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Lớp nét đang vẽ (độ trễ thấp) ---------- */
  type Active = { pointerId: number; touch: boolean } & (
    | { mode: 'draw'; stroke: Stroke; snapped?: boolean; laser?: boolean; pen: boolean }
    | { mode: 'erase'; hidden: Set<string> }
    | { mode: 'lasso'; path: number[][] }
    | { mode: 'move' | 'scale'; start: number[]; ox: number; oy: number; dx: number; dy: number; k: number; d0: number }
  )
  const active = useRef<Active | null>(null)
  const predicted = useRef<number[][]>([])
  const cursor = useRef<{ x: number; y: number; pen?: boolean } | null>(null)
  /** ngón tay đang đặt trên trang — từ 2 ngón trở lên là cử chỉ, không phải nét vẽ */
  const touches = useRef(new Set<number>())
  /** nét của bút tạm đang phai */
  const lasers = useRef<{ strokes: Stroke[]; last: number }>({ strokes: [], last: 0 })
  const raf = useRef(0)
  const liveCtx = useRef<CanvasRenderingContext2D | null>(null)
  const hold = useRef<{ timer: number; x: number; y: number }>({ timer: 0, x: 0, y: 0 })
  /** phép biến đổi vùng chọn đang kéo — giữ lại để lớp tạm vẽ cho tới khi lớp chính cập nhật */
  const xform = useRef<{ ox: number; oy: number; dx: number; dy: number; k: number } | null>(null)

  useEffect(() => {
    liveCtx.current = liveRef.current?.getContext('2d', { desynchronized: true }) ?? null
  }, [near, pxW, pxH])

  const paintLive = () => {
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
      const s =
        predicted.current.length && !a.snapped ? { ...a.stroke, points: a.stroke.points.concat(predicted.current) } : a.stroke
      if (a.laser) {
        ctx.shadowColor = s.color
        ctx.shadowBlur = 6 / k
      }
      drawStroke(ctx, s, true)
      ctx.shadowBlur = 0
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
      ctx.translate(t.ox + t.dx, t.oy + t.dy)
      ctx.scale(t.k, t.k)
      ctx.translate(-t.ox, -t.oy)
      drawAll(ctx, selRef.current.selStrokes)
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
    } else if (cur?.pen && !a && (st.tool === 'pen' || st.tool === 'highlighter' || st.tool === 'laser')) {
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

  /* Safari iPad: chặn cuộn khi bút chạm, ngón tay vẫn cuộn bình thường */
  useEffect(() => {
    const el = liveRef.current
    if (!el || readOnly) return
    const block = (e: TouchEvent) => {
      for (const t of Array.from(e.touches)) {
        if ((t as Touch & { touchType?: string }).touchType === 'stylus') {
          e.preventDefault()
          return
        }
      }
    }
    el.addEventListener('touchstart', block, { passive: false })
    el.addEventListener('touchmove', block, { passive: false })
    return () => {
      el.removeEventListener('touchstart', block)
      el.removeEventListener('touchmove', block)
    }
  }, [near, readOnly])

  const toPoint = (e: PointerEvent): number[] => {
    const r = liveRef.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) * width) / r.width
    const y = ((e.clientY - r.top) * height) / r.height
    // Bút: áp lực thật, nâng phần nhẹ lên để nét liền mạch. Chuột/ngón tay: áp lực giả lập
    const p = e.pointerType === 'pen' ? (e.pressure > 0 ? mapPressure(e.pressure) : 0.5) : 0.5
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(p * 1000) / 1000]
  }
  /** đổi px màn hình → đơn vị logic */
  const px = (n: number) => (n * width) / displayWidth

  const eraseAt = (pt: number[], set: Set<string>) => {
    const r = propsRef.current.settings.eraserSize
    let changed = false
    for (const s of propsRef.current.strokes) {
      if (!set.has(s.id) && hitStroke(s, pt[0], pt[1], r)) {
        set.add(s.id)
        changed = true
      }
    }
    return changed
  }

  /** Huỷ thao tác đang dở (ngón thứ hai chạm xuống, bút đè lên ngón tay, trình duyệt cướp cử chỉ) */
  const cancelActive = () => {
    const a = active.current
    if (!a) return
    active.current = null
    predicted.current = []
    clearTimeout(hold.current.timer)
    if (a.mode === 'erase') setHidden(null)
    else if (a.mode === 'move' || a.mode === 'scale') {
      xform.current = null
      setHidden(null)
      if (boxRef.current) boxRef.current.style.transform = ''
      itemsRef.current?.querySelectorAll<HTMLElement>('[data-item]').forEach((el) => (el.style.transform = ''))
    }
    schedule()
  }

  /* Giữ yên bút → nắn hình */
  const armHold = (pt: number[]) => {
    clearTimeout(hold.current.timer)
    if (propsRef.current.settings.holdToShape === false) return
    hold.current = {
      x: pt[0],
      y: pt[1],
      timer: window.setTimeout(() => {
        const a = active.current
        if (a?.mode !== 'draw' || a.snapped) return
        const shape = recognizeShape(a.stroke.points)
        if (!shape) return
        a.stroke = { ...a.stroke, points: shape, shape: 1 }
        a.snapped = true
        predicted.current = []
        navigator.vibrate?.(8)
        schedule()
      }, 520),
    }
  }

  /** Vùng chọn trúng chỗ nào: tay nắm co giãn, bên trong khung, hay bên ngoài */
  const selRegion = (pt: number[]): 'scale' | 'move' | null => {
    const b = selRef.current.selBounds
    if (!b) return null
    const pad = px(8)
    if (Math.hypot(pt[0] - (b[2] + pad), pt[1] - (b[3] + pad)) < px(16)) return 'scale'
    if (pt[0] > b[0] - pad && pt[0] < b[2] + pad && pt[1] > b[1] - pad && pt[1] < b[3] + pad) return 'move'
    return null
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return
    const isTouch = e.pointerType === 'touch'
    const isPen = e.pointerType === 'pen'
    if (isTouch) {
      // ngón đầu tiên của một lần chạm mới: dọn các ngón cũ bị sót (nhấc tay ngoài trang)
      if (e.isPrimary) touches.current.clear()
      touches.current.add(e.pointerId)
      // Ngón thứ hai: đây là cử chỉ (chụm, chạm hai ngón) → bỏ nét ngón tay đang vẽ dở
      if (touches.current.size > 1) {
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
      if (settings.penOnly) return
      // Vết chạm to bất thường = lòng bàn tay tì lên màn hình
      if (e.width > 80 || e.height > 80) return
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    const pt = toPoint(e.nativeEvent)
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
    e.currentTarget.setPointerCapture(e.pointerId)
    const erasing = settings.tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32) === 32)
    if (erasing) {
      const set = new Set<string>()
      active.current = { pointerId: e.pointerId, touch: isTouch, mode: 'erase', hidden: set }
      if (eraseAt(pt, set)) setHidden(new Set(set))
      cursor.current = { x: pt[0], y: pt[1] }
    } else if (settings.tool === 'lasso') {
      const region = selRegion(pt)
      const b = selRef.current.selBounds
      if (region && b) {
        const pad = px(8)
        const ox = region === 'scale' ? b[0] - pad : 0
        const oy = region === 'scale' ? b[1] - pad : 0
        active.current = {
          pointerId: e.pointerId,
          touch: isTouch,
          mode: region,
          start: pt,
          ox,
          oy,
          dx: 0,
          dy: 0,
          k: 1,
          d0: Math.max(1, Math.hypot(pt[0] - ox, pt[1] - oy)),
        }
        xform.current = { ox, oy, dx: 0, dy: 0, k: 1 }
        setHidden(new Set(sel))
      } else {
        if (sel.length) setSel([])
        active.current = { pointerId: e.pointerId, touch: isTouch, mode: 'lasso', path: [pt] }
      }
    } else {
      const laser = settings.tool === 'laser'
      cursor.current = null
      active.current = {
        pointerId: e.pointerId,
        touch: isTouch,
        mode: 'draw',
        laser,
        pen: isPen,
        stroke: {
          id: nanoid(10),
          tool: settings.tool === 'highlighter' ? 'highlighter' : 'pen',
          color: settings.color,
          size: settings.size,
          points: [pt],
          sim: !isPen || !(e.pressure > 0),
          at: Date.now(),
        },
      }
      if (!laser) armHold(pt)
    }
    schedule()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
        e.currentTarget.style.cursor = r === 'scale' ? 'nwse-resize' : r === 'move' ? 'move' : ''
      }
      return
    }
    if (a.pointerId !== e.pointerId) return
    const events = ne.getCoalescedEvents?.() ?? []
    const list = events.length ? events : [ne]
    if (a.mode === 'draw') {
      const pts = a.stroke.points
      if (a.snapped) {
        // Đã nắn thành đường thẳng: kéo tiếp để chỉnh điểm cuối
        if (pts.length === 2) {
          const p = toPoint(ne)
          a.stroke = { ...a.stroke, points: [pts[0], [p[0], p[1], 0.5]] }
        }
      } else {
        for (const ev of list) {
          const p = toPoint(ev)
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
        if (eraseAt(pt, a.hidden)) changed = true
        cursor.current = { x: pt[0], y: pt[1] }
      }
      if (changed) setHidden(new Set(a.hidden))
    } else if (a.mode === 'lasso') {
      for (const ev of list) {
        const p = toPoint(ev)
        const q = a.path[a.path.length - 1]
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > px(2)) a.path.push(p)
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
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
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
    const { strokes: cur, onChange, settings } = propsRef.current
    if (a.mode === 'draw' && a.laser) {
      lasers.current.strokes.push(a.stroke)
      lasers.current.last = performance.now()
      schedule()
    } else if (a.mode === 'draw' && !a.snapped && a.stroke.tool === 'pen' && settings.scribbleErase !== false && isScribble(a.stroke.points)) {
      // Gạch xoá: nét gạch đè lên chữ → xoá chữ đó, không để lại nét gạch
      const ids = new Set(scribbleTargets(cur, a.stroke.points, px(3)))
      if (ids.size) {
        navigator.vibrate?.(10)
        schedule()
        onChange(cur.filter((s) => !ids.has(s.id)))
      } else {
        pending.current = { ...a.stroke, points: a.stroke.points }
        schedule()
        onChange([...cur, pending.current])
      }
    } else if (a.mode === 'draw') {
      // Vẫn hiển thị trên lớp tạm cho tới khi lớp chính nhận nét → không giật hình
      pending.current = { ...a.stroke, points: a.stroke.points }
      schedule()
      onChange([...cur, pending.current])
    } else if (a.mode === 'erase') {
      setHidden(null)
      if (a.hidden.size) onChange(cur.filter((s) => !a.hidden.has(s.id)))
    } else if (a.mode === 'lasso') {
      setSel(pickInLasso(cur, propsRef.current.items ?? EMPTY_ITEMS, a.path, px(6)))
      schedule()
    } else {
      const moved = Math.abs(a.dx) + Math.abs(a.dy) > px(1.5) || a.k !== 1
      settling.current = true
      setHidden(null)
      const its = propsRef.current.items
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

  const onPointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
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
  const actions = useRef({ removeSel, duplicateSel, copySel })
  actions.current = { removeSel, duplicateSel, copySel }

  useEffect(() => {
    if (!sel.length) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable="true"]')) return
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

  return (
    <div
      ref={rootRef}
      className={`ink-surface ${className ?? ''}`}
      style={{ width: displayWidth, height: displayHeight }}
    >
      <PaperPattern id={patternId} paper={paper} width={width} height={height} />
      {background}
      {items.length > 0 && (
        <ItemsLayer ref={itemsRef} items={items} ds={ds} ownerId={ownerId} hiddenId={editing && !editing.isNew ? editing.item.id : null} />
      )}
      {near && (
        <>
          <canvas ref={inkRef} width={pxW} height={pxH} className="ink-layer" />
          <canvas
            ref={liveRef}
            width={pxW}
            height={pxH}
            className={`ink-live tool-${settings.tool}`}
            style={{ touchAction: settings.penOnly ? 'pan-x pan-y' : 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finish}
            onPointerCancel={finish}
            onPointerLeave={onPointerLeave}
            onContextMenu={(e) => e.preventDefault()}
          />
        </>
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
            <span className="ink-selection-handle" />
          </div>
          <SelectionBar
            top={selBounds[1] * ds - pad}
            bottom={selBounds[3] * ds + pad}
            left={selBounds[0] * ds}
            right={selBounds[2] * ds}
            surfaceW={displayWidth}
            surfaceH={displayHeight}
            count={sel.length}
            color={selColor(selStrokes, selItems)}
            canColor={selStrokes.length > 0 || selItems.some((it) => it.type === 'text')}
            onColor={recolor}
            onDuplicate={duplicateSel}
            onCopy={props.clipId ? () => copySel() : undefined}
            onDelete={removeSel}
          />
        </div>
      )}
    </div>
  )
})

const r2 = (v: number) => Math.round(v * 100) / 100
const HOVER_HL_ALPHA = 0.3
const EMPTY_ITEMS: SheetItem[] = []

function selColor(strokes: Stroke[], items: SheetItem[]): string | null {
  const colors = new Set<string>()
  for (const s of strokes) colors.add(s.color)
  for (const it of items) if (it.type === 'text') colors.add(it.color)
  return colors.size === 1 ? [...colors][0] : null
}

function inPolygon(x: number, y: number, poly: number[][]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Nét được chọn khi phần lớn điểm của nó nằm trong vòng lasso; chạm nhẹ thì chọn nét trên cùng */
function pickInLasso(strokes: Stroke[], items: SheetItem[], path: number[][], tapRadius: number): string[] {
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

/* ---------- Thanh thao tác nổi trên vùng chọn ---------- */

const BAR_W = 272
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
  onColor: (c: string) => void
  onDuplicate: () => void
  onCopy?: () => void
  onDelete: () => void
}) {
  const { top, bottom, left, right, surfaceW, surfaceH, count, color, canColor, onColor, onDuplicate, onCopy, onDelete } = props
  const [copied, setCopied] = useState(false)
  const barW = (canColor ? BAR_W - 72 + 8 : 8) + (onCopy ? 3 : 2) * 32 + 2
  const x = Math.max(6, Math.min((left + right) / 2 - barW / 2, surfaceW - barW - 6))
  const y = top - BAR_H - 8 >= 6 ? top - BAR_H - 8 : Math.min(bottom + 8, surfaceH - BAR_H - 6)
  return (
    <div
      className="ink-selbar"
      style={{ left: x, top: y, width: barW, height: BAR_H }}
      onPointerDown={(e) => e.stopPropagation()}
      role="toolbar"
      aria-label={`Đã chọn ${count} đối tượng`}
    >
      {canColor && (
        <>
          {PEN_COLORS.map((c) => (
            <button key={c} onClick={() => onColor(c)} aria-label={`Đổi sang màu ${c}`} aria-pressed={color === c} className="ink-selbar-color">
              <span style={{ background: c }} />
            </button>
          ))}
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
        </>
      )}
      {onCopy && (
        <button
          onClick={() => {
            onCopy()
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
      <button onClick={onDuplicate} className="ink-selbar-btn" aria-label="Nhân bản" title="Nhân bản (⌘D)">
        <CopyPlus size={16} strokeWidth={1.75} />
      </button>
      <button onClick={onDelete} className="ink-selbar-btn hover:!text-destructive" aria-label="Xoá" title="Xoá (Delete)">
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

export const PaperPattern = memo(function PaperPattern({
  id,
  paper,
  width,
  height,
}: {
  id: string
  paper?: Paper
  width: number
  height: number
}) {
  if (!paper || paper === 'blank') return null
  if (paper === 'cornell' || paper === 'weekly') {
    return (
      <svg className="paper-pattern" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
        {paperGeometry(paper, width, height).map((it, i) =>
          it.t === 'line' ? (
            <line key={i} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={TONE_VAR[it.tone]} strokeWidth={it.w} />
          ) : it.t === 'rect' ? (
            <rect key={i} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill="none" stroke={TONE_VAR[it.tone]} strokeWidth={1.2} />
          ) : it.t === 'text' ? (
            <text
              key={i}
              x={it.x}
              y={it.y}
              fontSize={it.size}
              fontWeight={it.bold ? 600 : 400}
              fill={TONE_VAR.label}
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              {it.text}
            </text>
          ) : null,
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
