import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { nanoid } from 'nanoid'
import { CopyPlus, Trash2 } from 'lucide-react'
import type { Paper, Stroke } from '../db'
import { boundsOf, drawAll, drawStroke, hitStroke } from './render'
import { recognizeShape } from './shapes'
import { PAPER_COLORS, paperGeometry } from './paper'
import { PEN_COLORS } from './tools'

export type ToolId = 'pen' | 'highlighter' | 'eraser' | 'lasso'
export interface InkSettings {
  tool: ToolId
  color: string
  size: number
  eraserSize: number
  /** Chỉ vẽ bằng bút (Apple Pencil/S Pen); ngón tay dùng để cuộn */
  penOnly: boolean
}

interface Props {
  /** kích thước logic của trang */
  width: number
  height: number
  /** chiều rộng hiển thị (px CSS) */
  displayWidth: number
  strokes: Stroke[]
  onChange: (next: Stroke[]) => void
  settings: InkSettings
  paper?: Paper
  background?: ReactNode
  onPenDetected?: () => void
  readOnly?: boolean
  className?: string
}

const MAX_CANVAS_PIXELS = 14_000_000 // dưới giới hạn ~16.7M của Safari iOS

export const InkSurface = memo(function InkSurface(props: Props) {
  const { width, height, displayWidth, strokes, settings, paper, background, readOnly, className } = props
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
  const selBounds = useMemo(() => boundsOf(selStrokes), [selStrokes])
  const selRef = useRef({ selStrokes, selBounds })
  selRef.current = { selStrokes, selBounds }
  const boxRef = useRef<HTMLDivElement>(null)

  // Đổi công cụ hoặc nét đã chọn bị xoá ở nơi khác → bỏ chọn
  useEffect(() => {
    if (settings.tool !== 'lasso') setSel([])
  }, [settings.tool])
  useEffect(() => {
    if (sel.length && selStrokes.length !== sel.length) setSel(selStrokes.map((s) => s.id))
  }, [sel, selStrokes])

  /* ---------- Lớp nét đã vẽ ---------- */
  const drawn = useRef<{ strokes: Stroke[]; w: number; hidden: boolean } | null>(null)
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
      drawAll(ctx, strokes, hidden)
    }
    drawn.current = { strokes, w: c.width, hidden: !!hidden }

    // Nét vừa nhấc bút / vùng chọn vừa thả đã nằm trên lớp chính → xoá lớp tạm, không nhấp nháy
    if ((pending.current && last === pending.current) || (settling.current && !hidden)) {
      pending.current = null
      settling.current = false
      const lc = liveRef.current
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
      if (boxRef.current) boxRef.current.style.transform = ''
    }
  }, [strokes, hidden, pxW, pxH, near, width])

  /* ---------- Lớp nét đang vẽ (độ trễ thấp) ---------- */
  type Active =
    | { pointerId: number; mode: 'draw'; stroke: Stroke; snapped?: boolean }
    | { pointerId: number; mode: 'erase'; hidden: Set<string> }
    | { pointerId: number; mode: 'lasso'; path: number[][] }
    | { pointerId: number; mode: 'move' | 'scale'; start: number[]; ox: number; oy: number; dx: number; dy: number; k: number; d0: number }
  const active = useRef<Active | null>(null)
  const predicted = useRef<number[][]>([])
  const cursor = useRef<{ x: number; y: number } | null>(null)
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
    if (a?.mode === 'draw') {
      const s =
        predicted.current.length && !a.snapped ? { ...a.stroke, points: a.stroke.points.concat(predicted.current) } : a.stroke
      drawStroke(ctx, s, true)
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
    if (cur && propsRef.current.settings.tool === 'eraser') {
      ctx.setTransform(k, 0, 0, k, 0, 0)
      ctx.beginPath()
      ctx.arc(cur.x, cur.y, propsRef.current.settings.eraserSize, 0, Math.PI * 2)
      ctx.lineWidth = 1.2 / k
      ctx.strokeStyle = 'rgba(40,40,48,.55)'
      ctx.fillStyle = 'rgba(255,255,255,.35)'
      ctx.fill()
      ctx.stroke()
    }
  }
  const schedule = () => {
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
    const p = e.pointerType === 'pen' ? Math.max(0.08, e.pressure || 0.5) : 0.5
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

  /* Giữ yên bút → nắn hình */
  const armHold = (pt: number[]) => {
    clearTimeout(hold.current.timer)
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
      }, 480),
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
    if (readOnly || active.current) return
    const { settings, onPenDetected } = propsRef.current
    if (e.pointerType === 'pen') onPenDetected?.()
    if (settings.penOnly && e.pointerType === 'touch') return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = toPoint(e.nativeEvent)
    const erasing = settings.tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32) === 32)
    if (erasing) {
      const set = new Set<string>()
      active.current = { pointerId: e.pointerId, mode: 'erase', hidden: set }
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
        active.current = { pointerId: e.pointerId, mode: 'lasso', path: [pt] }
      }
    } else {
      active.current = {
        pointerId: e.pointerId,
        mode: 'draw',
        stroke: {
          id: nanoid(10),
          tool: settings.tool as 'pen' | 'highlighter',
          color: settings.color,
          size: settings.size,
          points: [pt],
          sim: e.pointerType !== 'pen',
        },
      }
      armHold(pt)
    }
    schedule()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current
    const ne = e.nativeEvent
    if (!a) {
      if (readOnly || e.pointerType === 'touch') return
      const tool = propsRef.current.settings.tool
      // Con trỏ tẩy khi di chuột/bút lơ lửng
      if (tool === 'eraser') {
        const pt = toPoint(ne)
        cursor.current = { x: pt[0], y: pt[1] }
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
          // bỏ điểm trùng để giữ dữ liệu gọn
          if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.35) pts.push(p)
        }
        const last = pts[pts.length - 1]
        if (Math.hypot(last[0] - hold.current.x, last[1] - hold.current.y) > px(3)) armHold(last)
        const pred = ne.getPredictedEvents?.() ?? []
        predicted.current = pred.slice(0, 2).map(toPoint)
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
      const box = boxRef.current
      if (box) {
        const ds = displayWidth / width
        box.style.transformOrigin = `${(a.ox - (selRef.current.selBounds?.[0] ?? 0) + px(8)) * ds}px ${(a.oy - (selRef.current.selBounds?.[1] ?? 0) + px(8)) * ds}px`
        box.style.transform = `translate(${a.dx * ds}px, ${a.dy * ds}px) scale(${a.k})`
      }
    }
    schedule()
  }

  const finish = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current
    if (!a || a.pointerId !== e.pointerId) return
    active.current = null
    predicted.current = []
    clearTimeout(hold.current.timer)
    const { strokes: cur, onChange } = propsRef.current
    if (a.mode === 'draw') {
      // Vẫn hiển thị trên lớp tạm cho tới khi lớp chính nhận nét → không giật hình
      pending.current = { ...a.stroke, points: a.stroke.points }
      schedule()
      onChange([...cur, pending.current])
    } else if (a.mode === 'erase') {
      setHidden(null)
      if (a.hidden.size) onChange(cur.filter((s) => !a.hidden.has(s.id)))
    } else if (a.mode === 'lasso') {
      const picked = pickInLasso(cur, a.path, px(6))
      setSel(picked)
      schedule()
    } else {
      const moved = a.dx !== 0 || a.dy !== 0 || a.k !== 1
      settling.current = true
      setHidden(null)
      if (moved) {
        const { ox, oy, dx, dy, k } = a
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
        )
      }
      xform.current = null
      schedule()
    }
  }

  const onPointerLeave = () => {
    if (!active.current && cursor.current) {
      cursor.current = null
      schedule()
    }
  }

  /* ---------- Thao tác trên vùng chọn ---------- */
  const recolor = (color: string) =>
    propsRef.current.onChange(propsRef.current.strokes.map((s) => (selSet.has(s.id) ? { ...s, color } : s)))
  const removeSel = () => {
    propsRef.current.onChange(propsRef.current.strokes.filter((s) => !selSet.has(s.id)))
    setSel([])
  }
  const duplicateSel = () => {
    const off = 24
    const copies = selStrokes.map((s) => ({
      ...s,
      id: nanoid(10),
      points: s.points.map((p) => [r2(p[0] + off), r2(p[1] + off), p[2]]),
    }))
    propsRef.current.onChange([...propsRef.current.strokes, ...copies])
    setSel(copies.map((s) => s.id))
  }
  const actions = useRef({ removeSel, duplicateSel })
  actions.current = { removeSel, duplicateSel }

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
    // Chạm ra ngoài trang → bỏ chọn
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (rootRef.current?.contains(t) || (t as HTMLElement).closest?.('[role="toolbar"]')) return
      setSel([])
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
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
          />
        </>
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
            color={selStrokes.length && selStrokes.every((s) => s.color === selStrokes[0].color) ? selStrokes[0].color : null}
            onColor={recolor}
            onDuplicate={duplicateSel}
            onDelete={removeSel}
          />
        </div>
      )}
    </div>
  )
})

const r2 = (v: number) => Math.round(v * 100) / 100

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
function pickInLasso(strokes: Stroke[], path: number[][], tapRadius: number): string[] {
  let len = 0
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
  if (len < tapRadius * 2) {
    const [x, y] = path[0]
    for (let i = strokes.length - 1; i >= 0; i--) if (hitStroke(strokes[i], x, y, tapRadius)) return [strokes[i].id]
    return []
  }
  const out: string[] = []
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
  onColor: (c: string) => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const { top, bottom, left, right, surfaceW, surfaceH, count, color, onColor, onDuplicate, onDelete } = props
  const x = Math.max(6, Math.min((left + right) / 2 - BAR_W / 2, surfaceW - BAR_W - 6))
  const y = top - BAR_H - 8 >= 6 ? top - BAR_H - 8 : Math.min(bottom + 8, surfaceH - BAR_H - 6)
  return (
    <div
      className="ink-selbar"
      style={{ left: x, top: y, width: BAR_W, height: BAR_H }}
      onPointerDown={(e) => e.stopPropagation()}
      role="toolbar"
      aria-label={`Đã chọn ${count} nét`}
    >
      {PEN_COLORS.map((c) => (
        <button key={c} onClick={() => onColor(c)} aria-label={`Đổi sang màu ${c}`} aria-pressed={color === c} className="ink-selbar-color">
          <span style={{ background: c }} />
        </button>
      ))}
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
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
