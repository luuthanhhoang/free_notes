import type { Stroke } from '../db'
import { bbox, hitStroke } from './render'

/* Các phép tính thuần cho thao tác bằng bút: không đụng DOM, dễ kiểm thử. */

type P = number[]

/* ---------- Áp lực bút ---------- */

/**
 * Apple Pencil báo áp lực 0…1 nhưng khi viết nhẹ thường chỉ 0,05–0,25 → nét mảnh như sợi chỉ
 * và trông như bị đứt. Nâng phần thấp lên, giữ phần cao gần như nguyên.
 */
export function mapPressure(raw: number): number {
  const p = Math.min(1, Math.max(0, raw || 0))
  return Math.round((0.16 + 0.84 * Math.pow(p, 0.72)) * 1000) / 1000
}

/** Làm mượt áp lực theo thời gian (trung bình trượt mũ) để nét không phình xẹp lổn nhổn */
export function smoothPressure(prev: number | undefined, next: number, k = 0.35): number {
  if (prev === undefined) return next
  return Math.round((prev + (next - prev) * k) * 1000) / 1000
}

/* ---------- Gạch xoá (scribble to erase) ---------- */

/** Số lần đổi chiều trên một trục, chỉ đếm những nhịp đủ dài (bỏ rung tay) */
function reversals(pts: P[], axis: 0 | 1, minAmp: number): number {
  let count = 0
  let dir = 0
  let ext = pts[0][axis]
  for (let i = 1; i < pts.length; i++) {
    const v = pts[i][axis]
    const d = v - ext
    if (dir === 0) {
      if (Math.abs(d) >= minAmp) {
        dir = Math.sign(d)
        ext = v
      }
      continue
    }
    if (Math.sign(d) === dir) ext = v // đi tiếp cùng chiều: dời điểm cực
    else if (Math.abs(d) >= minAmp) {
      count++
      dir = -dir
      ext = v
    }
  }
  return count
}

/**
 * Nét có dạng gạch đi gạch lại dày đặc không? (zig-zag ≥ 6 lần đổi chiều, các nhịp sát nhau)
 * Chữ "mmm" hay "www" có nhịp thưa hơn nhiều nên không bị nhận nhầm.
 */
export function isScribble(points: P[]): boolean {
  if (points.length < 14) return false
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of points) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  const w = x1 - x0
  const h = y1 - y0
  if (Math.max(w, h) < 12) return false
  for (const axis of [0, 1] as const) {
    const span = axis === 0 ? w : h
    const drift = axis === 0 ? h : w
    const n = reversals(points, axis, Math.max(5, span * 0.35))
    // mật độ: số nhịp trên mỗi "bề ngang" của vùng gạch
    if (n >= 6 && (n * span) / Math.max(drift, span * 0.25) >= 3.2) return true
  }
  return false
}

/**
 * Những nét bị gạch xoá: nét chạm vào đường gạch và phần lớn khung bao của nó
 * nằm trong khung bao của vùng gạch. Không có nét nào → trả mảng rỗng (giữ nét như mực thường).
 */
export function scribbleTargets(strokes: Stroke[], scribble: P[], tol = 3): string[] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of scribble) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  const pad = tol * 2
  const out: string[] = []
  // lấy mẫu đường gạch để kiểm tra chạm cho nhanh
  const step = Math.max(1, Math.floor(scribble.length / 120))
  for (const s of strokes) {
    const [a, b, c, d] = bbox(s)
    const r = s.size / 2
    const sa = a - r, sb = b - r, sc = c + r, sd = d + r
    const ix = Math.max(0, Math.min(sc, x1 + pad) - Math.max(sa, x0 - pad))
    const iy = Math.max(0, Math.min(sd, y1 + pad) - Math.max(sb, y0 - pad))
    const area = Math.max(1, (sc - sa) * (sd - sb))
    if ((ix * iy) / area < 0.5) continue
    let hit = false
    for (let i = 0; i < scribble.length && !hit; i += step) hit = hitStroke(s, scribble[i][0], scribble[i][1], tol)
    if (hit) out.push(s.id)
  }
  return out
}

/* ---------- Tẩy một phần nét ---------- */

/** Chèn điểm vào các đoạn dài để tẩy cắt đúng chỗ (hình đã nắn chỉ có vài đỉnh) */
export function densify(points: P[], maxGap: number): P[] {
  if (points.length < 2) return points
  const out: P[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.floor(d / maxGap)
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1)
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] ?? 0.5) + ((b[2] ?? 0.5) - (a[2] ?? 0.5)) * t])
    }
    out.push(b)
  }
  return out
}

/**
 * Tẩy kiểu "một phần": bỏ các điểm nằm trong vòng tẩy, nét bị cắt thành nhiều mảnh.
 * Trả về null nếu tẩy không chạm nét; mảng rỗng nếu xoá hết.
 * Mảnh đầu giữ id cũ (giữ thứ tự vẽ, nghe lại ghi âm), các mảnh sau có id mới.
 */
export function eraseSplit(s: Stroke, x: number, y: number, r: number, newId: () => string): Stroke[] | null {
  const rr = r + s.size / 2
  const [x0, y0, x1, y1] = bbox(s)
  if (x < x0 - rr || x > x1 + rr || y < y0 - rr || y > y1 + rr) return null
  const pts = densify(s.points, Math.max(1.5, r / 2))
  const inside = (p: P) => Math.hypot(p[0] - x, p[1] - y) <= rr
  if (!pts.some(inside)) return null
  const pieces: P[][] = []
  let cur: P[] = []
  for (const p of pts) {
    if (inside(p)) {
      if (cur.length) pieces.push(cur)
      cur = []
    } else cur.push(p.map((v) => Math.round(v * 100) / 100))
  }
  if (cur.length) pieces.push(cur)
  // bỏ mảnh vụn quá ngắn
  const keep = pieces.filter((pc) => {
    let len = 0
    for (let i = 1; i < pc.length; i++) len += Math.hypot(pc[i][0] - pc[i - 1][0], pc[i][1] - pc[i - 1][1])
    return len >= Math.max(1.5, s.size * 0.6) || (pc.length === 1 && pieces.length === 1)
  })
  return keep.map((points, i) => ({ ...s, id: i === 0 ? s.id : newId(), points }))
}

/* ---------- Dạng sóng âm thanh ---------- */

/** Biên độ lớn nhất của từng khúc (0…1), chuẩn hoá theo khúc to nhất */
export function peaks(samples: Float32Array, buckets: number): number[] {
  const out = new Array<number>(buckets).fill(0)
  if (!samples.length || buckets <= 0) return out
  const size = samples.length / buckets
  let max = 0
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * size)
    const to = Math.min(samples.length, Math.floor((b + 1) * size))
    let m = 0
    for (let i = from; i < to; i += 4) {
      const v = Math.abs(samples[i])
      if (v > m) m = v
    }
    out[b] = m
    if (m > max) max = m
  }
  return max ? out.map((v) => Math.round((v / max) * 1000) / 1000) : out
}

/* ---------- Chạm nhiều ngón ---------- */

export interface TapInfo {
  /** số ngón nhiều nhất cùng lúc */
  fingers: number
  /** thời gian từ ngón đầu chạm tới ngón cuối nhấc (ms) */
  duration: number
  /** quãng di chuyển lớn nhất của một ngón (px màn hình) */
  travel: number
}

/** Chạm nhanh hai ngón → hoàn tác, ba ngón → làm lại */
export function classifyTap(t: TapInfo): 'undo' | 'redo' | null {
  if (t.duration > 320 || t.travel > 14) return null
  if (t.fingers === 2) return 'undo'
  if (t.fingers === 3) return 'redo'
  return null
}
