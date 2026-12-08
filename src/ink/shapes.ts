import { distToSeg } from './render'

/* Tự nắn hình: vẽ rồi giữ yên bút ~0,5 giây → nét được nắn thành
 * đường thẳng, tam giác, hình chữ nhật/tứ giác, hình tròn hoặc elip. */

type P = number[]

const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Ramer–Douglas–Peucker: giữ lại các đỉnh quan trọng */
function rdp(pts: P[], eps: number): P[] {
  if (pts.length < 3) return pts.slice()
  const a = pts[0]
  const b = pts[pts.length - 1]
  let max = 0
  let idx = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1])
    if (d > max) {
      max = d
      idx = i
    }
  }
  if (max <= eps) return [a, b]
  const left = rdp(pts.slice(0, idx + 1), eps)
  return left.slice(0, -1).concat(rdp(pts.slice(idx), eps))
}

/** Bỏ các đỉnh gần như thẳng hàng (góc gần 180°) trên đa giác khép kín */
function dropFlat(poly: P[]): P[] {
  let cur = poly
  for (let pass = 0; pass < 3; pass++) {
    const out: P[] = []
    for (let i = 0; i < cur.length; i++) {
      const p = cur[(i - 1 + cur.length) % cur.length]
      const c = cur[i]
      const n = cur[(i + 1) % cur.length]
      const a1 = Math.atan2(c[1] - p[1], c[0] - p[0])
      const a2 = Math.atan2(n[1] - c[1], n[0] - c[0])
      let turn = Math.abs(a2 - a1)
      if (turn > Math.PI) turn = 2 * Math.PI - turn
      if (turn > 0.38) out.push(c) // > ~22°: là góc thật
    }
    if (out.length === cur.length) break
    cur = out
  }
  return cur
}

function polyError(pts: P[], poly: P[]) {
  let sum = 0
  for (const p of pts) {
    let best = Infinity
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      best = Math.min(best, distToSeg(p[0], p[1], a[0], a[1], b[0], b[1]))
    }
    sum += best
  }
  return sum / pts.length
}

const PR = 0.5

export function recognizeShape(points: P[]): P[] | null {
  const pts = points.map((p) => [p[0], p[1]])
  const n = pts.length
  if (n < 5) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  let len = 0
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i]
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
    if (i) len += dist(pts[i - 1], pts[i])
  }
  const bw = x1 - x0
  const bh = y1 - y0
  const diag = Math.hypot(bw, bh)
  if (diag < 14) return null
  const a = pts[0]
  const b = pts[n - 1]
  const ends = dist(a, b)

  /* Đường thẳng */
  let dev = 0
  for (const p of pts) dev = Math.max(dev, distToSeg(p[0], p[1], a[0], a[1], b[0], b[1]))
  if (ends > 0.82 * len && dev < Math.max(5, 0.07 * ends)) {
    // Gần ngang/dọc thì nắn hẳn cho thẳng
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    const snap = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2)
    if (Math.abs(ang - snap) < 0.06) {
      const end = [a[0] + Math.cos(snap) * ends, a[1] + Math.sin(snap) * ends]
      return [[a[0], a[1], PR], [round(end[0]), round(end[1]), PR]]
    }
    return [[a[0], a[1], PR], [b[0], b[1], PR]]
  }

  /* Hình khép kín */
  if (ends > Math.max(0.24 * diag, 18) || len < diag * 1.6) return null

  let poly = rdp(pts, 0.065 * diag)
  if (poly.length > 1 && dist(poly[0], poly[poly.length - 1]) < 0.2 * diag) poly = poly.slice(0, -1)
  poly = dropFlat(poly)

  if ((poly.length === 3 || poly.length === 4) && polyError(pts, poly) < 0.045 * diag) {
    if (poly.length === 4) {
      // Cạnh gần như ngang/dọc → hình chữ nhật thẳng hàng theo khung bao
      const axis = poly.every((p, i) => {
        const q = poly[(i + 1) % 4]
        const ang = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2)
        return ang < 0.2 || ang > Math.PI / 2 - 0.2
      })
      if (axis) poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    }
    return close(poly)
  }

  /* Elip / tròn (theo trục ngang dọc) */
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  let rx = bw / 2
  let ry = bh / 2
  if (rx < 4 || ry < 4) return null
  let err = 0
  for (const p of pts) err += Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1)
  err /= n
  if (err > 0.13) return null
  if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.12) rx = ry = (rx + ry) / 2
  const steps = Math.min(96, Math.max(40, Math.round((rx + ry) / 3)))
  const out: P[] = []
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 - Math.PI / 2
    out.push([round(cx + rx * Math.cos(t)), round(cy + ry * Math.sin(t)), PR])
  }
  return out
}

const round = (v: number) => Math.round(v * 100) / 100

function close(poly: P[]): P[] {
  const out = poly.map((p) => [round(p[0]), round(p[1]), PR])
  out.push(out[0].slice())
  return out
}
