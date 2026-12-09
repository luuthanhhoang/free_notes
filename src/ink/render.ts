import { getStroke } from 'perfect-freehand'
import type { Stroke } from '../db'
import type { InkPaper } from './model'
import './model'

/* Bộ máy vẽ mực
 * - Mỗi nét được chuyển thành đường viền (outline) bằng perfect-freehand,
 *   rồi lưu thành Path2D trong WeakMap: nét đã vẽ không bao giờ phải tính lại.
 * - Vẽ lên <canvas> thay vì SVG để sổ hàng nghìn nét vẫn mượt.
 */

const avg = (a: number, b: number) => (a + b) / 2

function outlineToPath(pts: number[][]): string {
  const len = pts.length
  if (len < 4) return ''
  let a = pts[0]
  let b = pts[1]
  const c = pts[2]
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`
  for (let i = 2; i < len - 1; i++) {
    a = pts[i]
    b = pts[i + 1]
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `
  }
  return d + 'Z'
}

/** Như outlineToPath nhưng mỗi đoạn là lệnh Q tường minh — trình đọc SVG của pdf-lib
 *  không hiểu chuỗi T liên tiếp */
function outlineToPathQ(pts: number[][]): string {
  const len = pts.length
  if (len < 4) return ''
  const f = (n: number) => n.toFixed(2)
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`
  for (let i = 1; i < len - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    d += ` Q${f(a[0])},${f(a[1])} ${f(avg(a[0], b[0]))},${f(avg(a[1], b[1]))}`
  }
  return d + ' Z'
}

export function strokeOptions(s: Pick<Stroke, 'tool' | 'size' | 'sim' | 'kind'>, last: boolean) {
  if (s.tool === 'highlighter') {
    return { size: s.size, thinning: 0, smoothing: 0.6, streamline: 0.55, simulatePressure: false, last }
  }
  if (s.kind === 'ball') {
    // Bút bi: nét gần như đều, chỉ hơi đổi theo lực
    return { size: s.size * 0.86, thinning: 0.14, smoothing: 0.6, streamline: 0.42, simulatePressure: false, start: { taper: 0, cap: true }, end: { taper: 0, cap: true }, last }
  }
  if (s.kind === 'pencil') {
    // Bút chì: áp lực đã gộp độ nghiêng lúc ghi, đầu nét vuốt nhẹ
    return { size: s.size * 1.1, thinning: 0.5, smoothing: 0.55, streamline: 0.38, simulatePressure: !!s.sim, start: { taper: 3, cap: true }, end: { taper: 3, cap: true }, last }
  }
  return {
    size: s.size,
    thinning: s.sim ? 0.55 : 0.6,
    smoothing: 0.62,
    streamline: s.sim ? 0.42 : 0.32,
    simulatePressure: !!s.sim,
    easing: (t: number) => t,
    start: { taper: 0, cap: true },
    end: { taper: s.sim ? 0 : 6, cap: true },
    last,
  }
}

/** Độ dày nét đều của hình đã nắn, tương đương độ dày trung bình của nét tay */
export const shapeWidth = (s: Pick<Stroke, 'tool' | 'size'>) => (s.tool === 'highlighter' ? s.size : s.size * 0.78)

function polylinePath(pts: number[][]) {
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`
  for (let i = 1; i < pts.length; i++) d += ` L${pts[i][0].toFixed(2)},${pts[i][1].toFixed(2)}`
  return d
}

const svgCache = new WeakMap<Stroke, string>()
/** Đường SVG của nét (đường viền cần tô, hoặc đường gấp khúc cần kẻ nếu là hình) — dùng khi xuất PDF */
export function strokeSvg(s: Stroke): string {
  let d = svgCache.get(s)
  if (d === undefined) {
    if (s.shape) d = polylinePath(s.points)
    else if (s.points.length === 1) {
      const [x, y] = s.points[0]
      const r = s.tool === 'highlighter' ? s.size / 2 : s.size * 0.42
      d = `M${x - r},${y} A${r},${r} 0 1,0 ${x + r},${y} A${r},${r} 0 1,0 ${x - r},${y} Z`
    } else d = outlineToPathQ(getStroke(s.points, strokeOptions(s, true)))
    svgCache.set(s, d)
  }
  return d
}

const cache = new WeakMap<Stroke, Path2D>()

export function strokePath(s: Stroke, live = false): Path2D {
  if (!live) {
    const hit = cache.get(s)
    if (hit) return hit
  }
  let path: Path2D
  if (s.shape) {
    path = new Path2D(polylinePath(s.points))
  } else if (s.points.length === 1) {
    // Chấm: một hình tròn
    const [x, y] = s.points[0]
    path = new Path2D()
    path.arc(x, y, s.tool === 'highlighter' ? s.size / 2 : s.size * 0.42, 0, Math.PI * 2)
  } else {
    path = new Path2D(outlineToPath(getStroke(s.points, strokeOptions(s, !live))))
  }
  if (!live) cache.set(s, path)
  return path
}

export const HIGHLIGHT_ALPHA = 0.38
export const PENCIL_ALPHA = 0.88

/* Bút chì: tô bằng mẫu hạt (mỗi màu một mẫu, tạo một lần) để giống than chì trên giấy */
const grain = new Map<string, CanvasPattern | null>()
function pencilFill(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let p = grain.get(color)
  if (p === undefined) {
    p = null
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas')
      c.width = c.height = 48
      const g = c.getContext('2d')
      if (g) {
        g.fillStyle = color
        g.fillRect(0, 0, 48, 48)
        const img = g.getImageData(0, 0, 48, 48)
        // hạt giả ngẫu nhiên cố định → nét không "nhảy" khi vẽ lại
        let seed = 7
        for (let i = 3; i < img.data.length; i += 4) {
          seed = (seed * 16807) % 2147483647
          const r = seed / 2147483647
          img.data[i] = r < 0.16 ? 40 : r < 0.5 ? 170 : 235
        }
        g.putImageData(img, 0, 0)
        p = ctx.createPattern(c, 'repeat')
      }
    }
    grain.set(color, p)
  }
  return p ?? color
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, live = false, alpha = 1) {
  ctx.globalAlpha = (s.tool === 'highlighter' ? HIGHLIGHT_ALPHA : s.kind === 'pencil' ? PENCIL_ALPHA : 1) * alpha
  if (s.shape) {
    ctx.strokeStyle = s.color
    ctx.lineWidth = shapeWidth(s)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(strokePath(s, live))
  } else {
    ctx.fillStyle = s.kind === 'pencil' ? pencilFill(ctx, s.color) : s.color
    ctx.fill(strokePath(s, live))
  }
}

/** Nghe lại bản ghi: nét viết trong lúc ghi nhưng sau thời điểm đang phát thì vẽ mờ */
export interface Replay {
  from: number
  to: number
  now: number
}
const FUTURE_ALPHA = 0.16
export const isFuture = (s: Stroke, r?: Replay | null) => !!r && s.at !== undefined && s.at >= r.from && s.at <= r.to && s.at > r.now

export function drawAll(ctx: CanvasRenderingContext2D, strokes: Stroke[], hidden?: Set<string> | null, replay?: Replay | null) {
  // Bút dạ quang nằm dưới, bút mực nằm trên — giống giấy thật
  for (const s of strokes) if (s.tool === 'highlighter' && !hidden?.has(s.id)) drawStroke(ctx, s, false, isFuture(s, replay) ? FUTURE_ALPHA : 1)
  for (const s of strokes) if (s.tool !== 'highlighter' && !hidden?.has(s.id)) drawStroke(ctx, s, false, isFuture(s, replay) ? FUTURE_ALPHA : 1)
  ctx.globalAlpha = 1
}

/* ---------- Tẩy: kiểm tra chạm theo khoảng cách tới đoạn thẳng ---------- */

export function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  const x = ax + t * dx - px
  const y = ay + t * dy - py
  return Math.sqrt(x * x + y * y)
}

const bboxCache = new WeakMap<Stroke, [number, number, number, number]>()
export function bbox(s: Stroke) {
  let b = bboxCache.get(s)
  if (!b) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of s.points) {
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    b = [x0, y0, x1, y1]
    bboxCache.set(s, b)
  }
  return b
}

export function hitStroke(s: Stroke, x: number, y: number, radius: number) {
  const r = radius + s.size / 2
  const [x0, y0, x1, y1] = bbox(s)
  if (x < x0 - r || x > x1 + r || y < y0 - r || y > y1 + r) return false
  const p = s.points
  if (p.length === 1) return Math.hypot(p[0][0] - x, p[0][1] - y) <= r
  for (let i = 0; i < p.length - 1; i++) {
    if (distToSeg(x, y, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]) <= r) return true
  }
  return false
}

/* ---------- Mẫu giấy ---------- */

export const PAPERS: { id: InkPaper; label: string }[] = [
  { id: 'blank', label: 'Trơn' },
  { id: 'lined', label: 'Kẻ ngang' },
  { id: 'oly', label: 'Ô ly (vở 5 ô)' },
  { id: 'grid', label: 'Ô vuông' },
  { id: 'dotted', label: 'Chấm' },
  { id: 'isometric', label: 'Chấm tam giác' },
  { id: 'music', label: 'Khuông nhạc' },
  { id: 'cornell', label: 'Cornell' },
  { id: 'weekly', label: 'Kế hoạch tuần' },
]

/** Khung bao của nhiều nét, có tính độ dày */
export function boundsOf(strokes: Stroke[]): [number, number, number, number] | null {
  if (!strokes.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const s of strokes) {
    const [a, b, c, d] = bbox(s)
    const r = s.size / 2
    x0 = Math.min(x0, a - r)
    y0 = Math.min(y0, b - r)
    x1 = Math.max(x1, c + r)
    y1 = Math.max(y1, d + r)
  }
  return [x0, y0, x1, y1]
}
