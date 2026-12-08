import { getStroke } from 'perfect-freehand'
import type { Paper, Stroke } from '../db'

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

export function strokeOptions(s: Pick<Stroke, 'tool' | 'size' | 'sim'>, last: boolean) {
  if (s.tool === 'highlighter') {
    return { size: s.size, thinning: 0, smoothing: 0.6, streamline: 0.55, simulatePressure: false, last }
  }
  return {
    size: s.size,
    thinning: s.sim ? 0.55 : 0.68,
    smoothing: 0.62,
    streamline: s.sim ? 0.42 : 0.32,
    simulatePressure: !!s.sim,
    easing: (t: number) => t,
    start: { taper: 0, cap: true },
    end: { taper: s.sim ? 0 : 6, cap: true },
    last,
  }
}

const cache = new WeakMap<Stroke, Path2D>()

export function strokePath(s: Stroke, live = false): Path2D {
  if (!live) {
    const hit = cache.get(s)
    if (hit) return hit
  }
  let path: Path2D
  if (s.points.length === 1) {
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

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, live = false) {
  ctx.globalAlpha = s.tool === 'highlighter' ? HIGHLIGHT_ALPHA : 1
  ctx.fillStyle = s.color
  ctx.fill(strokePath(s, live))
}

export function drawAll(ctx: CanvasRenderingContext2D, strokes: Stroke[], hidden?: Set<string> | null) {
  // Bút dạ quang nằm dưới, bút mực nằm trên — giống giấy thật
  for (const s of strokes) if (s.tool === 'highlighter' && !hidden?.has(s.id)) drawStroke(ctx, s)
  for (const s of strokes) if (s.tool !== 'highlighter' && !hidden?.has(s.id)) drawStroke(ctx, s)
  ctx.globalAlpha = 1
}

/* ---------- Tẩy: kiểm tra chạm theo khoảng cách tới đoạn thẳng ---------- */

function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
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
function bbox(s: Stroke) {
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

export const PAPERS: { id: Paper; label: string }[] = [
  { id: 'blank', label: 'Trơn' },
  { id: 'lined', label: 'Kẻ ngang' },
  { id: 'grid', label: 'Ô vuông' },
  { id: 'dotted', label: 'Chấm' },
]
