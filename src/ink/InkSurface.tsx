import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { nanoid } from 'nanoid'
import type { Paper, Stroke } from '../db'
import { drawAll, drawStroke, hitStroke } from './render'

export type ToolId = 'pen' | 'highlighter' | 'eraser'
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

  /* ---------- Lớp nét đã vẽ ---------- */
  const drawn = useRef<{ strokes: Stroke[]; w: number; hidden: boolean } | null>(null)
  const pending = useRef<Stroke | null>(null)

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

    // Nét vừa nhấc bút đã nằm trên lớp chính → xoá lớp tạm, không nhấp nháy
    if (pending.current && last === pending.current) {
      pending.current = null
      const lc = liveRef.current
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
    }
  }, [strokes, hidden, pxW, pxH, near, width])

  /* ---------- Lớp nét đang vẽ (độ trễ thấp) ---------- */
  const active = useRef<{ pointerId: number; mode: 'draw' | 'erase'; stroke?: Stroke; hidden?: Set<string> } | null>(null)
  const predicted = useRef<number[][]>([])
  const cursor = useRef<{ x: number; y: number } | null>(null)
  const raf = useRef(0)
  const liveCtx = useRef<CanvasRenderingContext2D | null>(null)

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
    if (a?.mode === 'draw' && a.stroke) {
      const s = predicted.current.length ? { ...a.stroke, points: a.stroke.points.concat(predicted.current) } : a.stroke
      drawStroke(ctx, s, true)
      ctx.globalAlpha = 1
    } else if (pending.current) {
      drawStroke(ctx, pending.current, true)
      ctx.globalAlpha = 1
    }
    const cur = cursor.current
    if (cur && propsRef.current.settings.tool === 'eraser') {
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
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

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
    }
    schedule()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current
    const ne = e.nativeEvent
    if (!a) {
      // Con trỏ tẩy khi di chuột/bút lơ lửng
      if (propsRef.current.settings.tool === 'eraser' && e.pointerType !== 'touch' && !readOnly) {
        const pt = toPoint(ne)
        cursor.current = { x: pt[0], y: pt[1] }
        schedule()
      }
      return
    }
    if (a.pointerId !== e.pointerId) return
    const events = ne.getCoalescedEvents?.() ?? []
    const list = events.length ? events : [ne]
    if (a.mode === 'draw' && a.stroke) {
      const pts = a.stroke.points
      for (const ev of list) {
        const p = toPoint(ev)
        const q = pts[pts.length - 1]
        // bỏ điểm trùng để giữ dữ liệu gọn
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.35) pts.push(p)
      }
      const pred = ne.getPredictedEvents?.() ?? []
      predicted.current = pred.slice(0, 2).map(toPoint)
    } else if (a.hidden) {
      let changed = false
      for (const ev of list) {
        const pt = toPoint(ev)
        if (eraseAt(pt, a.hidden)) changed = true
        cursor.current = { x: pt[0], y: pt[1] }
      }
      if (changed) setHidden(new Set(a.hidden))
    }
    schedule()
  }

  const finish = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current
    if (!a || a.pointerId !== e.pointerId) return
    active.current = null
    predicted.current = []
    const { strokes: cur, onChange } = propsRef.current
    if (a.mode === 'draw' && a.stroke) {
      // Vẫn hiển thị trên lớp tạm cho tới khi lớp chính nhận nét → không giật hình
      pending.current = { ...a.stroke, points: a.stroke.points }
      schedule()
      onChange([...cur, pending.current])
    } else if (a.hidden) {
      setHidden(null)
      if (a.hidden.size) onChange(cur.filter((s) => !a.hidden!.has(s.id)))
    }
  }

  const onPointerLeave = () => {
    if (!active.current && cursor.current) {
      cursor.current = null
      schedule()
    }
  }

  const patternId = 'pp' + useId().replace(/:/g, '')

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
    </div>
  )
})

/* ---------- Mẫu giấy vẽ bằng SVG pattern: một lần, không tốn chi phí khi vẽ ---------- */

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
