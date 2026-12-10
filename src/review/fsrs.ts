/* Lịch ôn FSRS-6 (Free Spaced Repetition Scheduler — thuật toán Anki dùng từ 23.10).
 * Tự cài đặt theo công thức chuẩn, không phụ thuộc gói ngoài; bước học kiểu Anki (1 phút → 10 phút → ra trường).
 *
 * Trạng thái lịch nằm ngay trong thẻ (attrs.card của khối thu gọn) và GIỮ các trường SM-2 cũ
 * (due, ivl, ease, reps, lapses) để máy chưa cập nhật vẫn đọc/ôn được. Thẻ cũ chỉ được
 * chuyển đổi trong bộ nhớ (`migrate`) và chỉ ghi lại khi được chấm điểm. */

export type Grade = 1 | 2 | 3 | 4
/** 0 mới · 1 đang học · 2 ôn · 3 học lại */
export type State = 0 | 1 | 2 | 3

export interface Sched {
  /** hạn ôn tiếp theo (ms); 0 = thẻ mới */
  due: number
  /** khoảng cách (ngày); 0 khi đang học */
  ivl: number
  /** hệ số dễ kiểu SM-2 — giữ cho máy cũ */
  ease: number
  reps: number
  lapses: number
  /** 2 = lịch do FSRS quản lý */
  v?: 2
  st?: State
  /** độ bền trí nhớ (ngày) */
  s?: number
  /** độ khó 1–10 */
  d?: number
  /** bước học hiện tại */
  step?: number
  /** lần ôn gần nhất (ms) */
  lr?: number
  /** lần ôn đầu tiên (ms) — đếm thẻ mới mỗi ngày trên mọi máy */
  fr?: number
  /** hạn do FSRS đặt; khác `due` nghĩa là máy cũ (SM-2) đã chấm → chuyển đổi lại */
  fd?: number
  /** tạm ngưng */
  susp?: 1
  /** ẩn tới hết ngày này (số ngày, xem dayNum) */
  bury?: number
  /** cờ 1 đỏ · 2 cam · 3 xanh lá · 4 xanh dương */
  flag?: 1 | 2 | 3 | 4
}

export interface Params {
  /** tỷ lệ nhớ mong muốn */
  retention: number
  /** bước học thẻ mới (phút) */
  learn: number[]
  /** bước học lại khi quên (phút) */
  relearn: number[]
  maxIvl: number
  w: number[]
}

/** Tham số mặc định FSRS-6 */
export const W6 = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]
export const DEFAULT_PARAMS: Params = { retention: 0.9, learn: [1, 10], relearn: [10], maxIvl: 36500, w: W6 }

export const MIN = 60_000
export const DAY = 86_400_000

/* ---------- Ngày ôn: sang ngày mới lúc 4 giờ sáng (như Anki) ---------- */

export const ROLLOVER_HOUR = 4
/** Số thứ tự ngày ôn (theo giờ địa phương, đổi ngày lúc 4h) */
export function dayNum(ms: number): number {
  const d = new Date(ms - ROLLOVER_HOUR * 3_600_000)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
}
/** Thời điểm bắt đầu ngày ôn thứ n (4h sáng giờ địa phương) */
export function dayStart(n: number): number {
  const d = new Date(n * DAY)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), ROLLOVER_HOUR).getTime()
}

/* ---------- Công thức FSRS-6 ---------- */

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const S_MIN = 0.01

const decayOf = (w: number[]) => -w[20]
const factorOf = (w: number[]) => Math.pow(0.9, 1 / decayOf(w)) - 1

/** Xác suất còn nhớ sau t ngày với độ bền s */
export function forgetting(t: number, s: number, w = W6) {
  return Math.pow(1 + (factorOf(w) * t) / s, decayOf(w))
}
/** Khoảng cách (ngày, chưa làm tròn) để xác suất nhớ rơi xuống r */
export function rawInterval(s: number, r: number, w = W6) {
  return (s / factorOf(w)) * (Math.pow(r, 1 / decayOf(w)) - 1)
}
export const initS = (g: Grade, w = W6) => Math.max(w[g - 1], 0.1)
export const initD = (g: Grade, w = W6) => w[4] - Math.exp((g - 1) * w[5]) + 1
export function nextD(d: number, g: Grade, w = W6) {
  const delta = -w[6] * (g - 3)
  const damped = d + (delta * (10 - d)) / 9
  return clamp(w[7] * initD(4, w) + (1 - w[7]) * damped, 1, 10)
}
export function recallS(d: number, s: number, r: number, g: Grade, w = W6) {
  const hard = g === 2 ? w[15] : 1
  const easy = g === 4 ? w[16] : 1
  return s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp((1 - r) * w[10]) - 1) * hard * easy)
}
export function forgetS(d: number, s: number, r: number, w = W6) {
  const f = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14])
  return Math.min(f, s / Math.exp(w[17] * w[18]))
}
export function shortTermS(s: number, g: Grade, w = W6) {
  let inc = Math.exp(w[17] * (g - 3 + w[18])) * Math.pow(s, -w[19])
  if (g >= 3) inc = Math.max(inc, 1)
  return s * inc
}

/* ---------- Chuyển đổi thẻ SM-2 cũ ---------- */

/** Độ khó từ hệ số dễ SM-2: 2.5 → 5, 1.3 → 9, ≥3.1 → 3 */
export const easeToD = (ease: number) => clamp(5 + (2.5 - ease) * (4 / 1.2), 1, 10)
const dToEase = (d: number) => Math.round(clamp(2.5 + (5 - d) * 0.3, 1.3, 4) * 100) / 100

/** Trạng thái FSRS của thẻ (bản sao); thẻ đã là FSRS và không bị máy cũ sửa thì giữ nguyên */
export function migrate(c: Sched): Sched {
  if (c.v === 2 && c.fd === c.due && c.st !== undefined) return c
  const n: Sched = { ...c, v: 2 }
  if (c.v === 2 && c.st !== undefined) {
    // Máy cũ (SM-2) vừa chấm thẻ này: lịch SM-2 là mới nhất → dựng lại từ đó, giữ độ khó đã biết
    n.d = c.d ?? easeToD(c.ease)
  } else n.d = easeToD(c.ease ?? 2.5)
  if (!c.reps && !c.due) {
    // chưa từng ôn
    Object.assign(n, { st: 0, s: undefined, d: undefined, step: 0, lr: undefined })
  } else if (c.ivl >= 1) {
    n.st = 2
    n.s = Math.max(c.ivl, S_MIN)
    n.lr = c.due - c.ivl * DAY
    n.step = 0
  } else {
    // đang học / học lại (SM-2: Học lại → 10 phút, Khó với thẻ mới → 30 phút)
    n.st = c.lapses > 0 ? 3 : 1
    n.s = c.lapses > 0 ? Math.max(0.5, c.s ?? 0.5) : initS(c.reps ? 3 : 1)
    n.step = 0
    n.lr = c.lr ?? (c.due ? c.due - 10 * MIN : undefined)
  }
  n.fd = n.due
  return n
}

/* ---------- Xáo nhẹ khoảng cách (như Anki): cố định theo thẻ để nút xem trước khớp kết quả ---------- */

function hash01(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}
export function fuzz(ivl: number, seed: string, maxIvl: number) {
  if (ivl < 2.5) return Math.round(ivl)
  let delta = 1
  for (const [start, end, f] of [
    [2.5, 7, 0.15],
    [7, 20, 0.1],
    [20, Infinity, 0.05],
  ] as const)
    delta += f * Math.max(Math.min(ivl, end) - start, 0)
  const lo = Math.max(2, Math.round(ivl - delta))
  const hi = Math.min(maxIvl, Math.round(ivl + delta))
  return Math.min(maxIvl, Math.floor(hash01(seed) * (hi - lo + 1) + lo))
}

/* ---------- Chấm điểm ---------- */

export interface ReviewOpts {
  params?: Params
  /** chuỗi riêng của thẻ để xáo khoảng cách (vd. id thẻ) */
  seed?: string
}

/** Trạng thái mới của thẻ sau khi chấm điểm g lúc `now` (không sửa thẻ gốc) */
export function review(card: Sched, g: Grade, now: number, opts: ReviewOpts = {}): Sched {
  const p = opts.params ?? DEFAULT_PARAMS
  const w = p.w
  const c = migrate(card)
  const st = c.st ?? 0
  const n: Sched = { ...c }
  const today = dayNum(now)

  // 1) Trí nhớ: độ bền và độ khó
  if (st === 0) {
    n.s = initS(g, w)
    n.d = clamp(initD(g, w), 1, 10)
  } else {
    const s = c.s ?? initS(3, w)
    const d = c.d ?? initD(3, w)
    const elapsed = c.lr ? Math.max(0, today - dayNum(c.lr)) : 0
    if (elapsed < 1) n.s = shortTermS(s, g, w)
    else {
      const r = forgetting(elapsed, s, w)
      n.s = g === 1 ? forgetS(d, s, r, w) : recallS(d, s, r, g, w)
    }
    n.d = nextD(d, g, w)
  }
  n.s = clamp(n.s!, S_MIN, p.maxIvl)

  // 2) Lịch: bước học hay khoảng cách ngày
  const daysFor = (s: number) => clamp(Math.round(rawInterval(s, p.retention, w)), 1, p.maxIvl)
  const seed = `${opts.seed ?? ''}:${c.reps}:${c.lapses}`
  const graduate = (ivl: number) => {
    n.st = 2
    n.step = 0
    n.ivl = ivl
    n.due = dayStart(today + ivl)
  }
  const learnAt = (state: 1 | 3, step: number, minutes: number) => {
    n.st = state
    n.step = step
    n.ivl = 0
    n.due = now + Math.round(minutes * MIN)
  }
  const steps = (state: State) => (state === 3 ? p.relearn : p.learn)
  /** khoảng cách nút Khó ở một bước: bước đầu = trung bình hai bước đầu (hoặc ×1.5 nếu chỉ có một bước) */
  const hardStep = (s: number[], i: number) => (i === 0 ? (s.length > 1 ? (s[0] + s[1]) / 2 : Math.min(s[0] * 1.5, s[0] + 1440)) : s[i])

  if (st === 2) {
    if (g === 1) {
      n.lapses = c.lapses + 1
      if (p.relearn.length) learnAt(3, 0, p.relearn[0])
      else graduate(daysFor(n.s))
    } else {
      // xem trước cả ba nút để giữ thứ tự Khó ≤ Được < Dễ
      const prevS = c.s ?? initS(3, w)
      const prevD = c.d ?? initD(3, w)
      const elapsed = c.lr ? Math.max(0, today - dayNum(c.lr)) : 0
      const sFor = (x: Grade) => (elapsed < 1 ? shortTermS(prevS, x, w) : recallS(prevD, prevS, forgetting(elapsed, prevS, w), x, w))
      let hard = fuzz(rawInterval(sFor(2), p.retention, w), seed + 'h', p.maxIvl)
      let good = fuzz(rawInterval(sFor(3), p.retention, w), seed + 'g', p.maxIvl)
      let easy = fuzz(rawInterval(sFor(4), p.retention, w), seed + 'e', p.maxIvl)
      hard = clamp(Math.min(hard, good), 1, p.maxIvl)
      good = clamp(Math.max(good, hard + 1), 1, p.maxIvl)
      easy = clamp(Math.max(easy, good + 1), 1, p.maxIvl)
      graduate(g === 2 ? hard : g === 3 ? good : easy)
    }
  } else {
    // mới / đang học / học lại
    const state: 1 | 3 = st === 3 ? 3 : 1
    const s = steps(state)
    const i = st === 0 ? 0 : Math.min(c.step ?? 0, Math.max(s.length - 1, 0))
    const goodIvl = () => fuzz(rawInterval(n.s!, p.retention, w), seed + 'g', p.maxIvl) || 1
    if (!s.length) graduate(g === 4 ? Math.max(goodIvl() + 1, daysFor(n.s)) : Math.max(1, goodIvl()))
    else if (g === 1) learnAt(state, 0, s[0])
    else if (g === 2) learnAt(state, i, hardStep(s, i))
    else if (g === 3) {
      const next = st === 0 ? 1 : i + 1
      if (next < s.length) learnAt(state, next, s[next])
      else graduate(Math.max(1, goodIvl()))
    } else {
      // Dễ: ra trường ngay, dài hơn Được ít nhất 1 ngày
      const easyIvl = fuzz(rawInterval(n.s, p.retention, w), seed + 'e', p.maxIvl)
      const goodS = st === 0 ? initS(3, w) : shortTermS(c.s ?? initS(3, w), 3, w)
      const good = Math.max(1, Math.round(rawInterval(goodS, p.retention, w)))
      graduate(clamp(Math.max(easyIvl, good + 1), 1, p.maxIvl))
    }
  }

  n.reps = c.reps + 1
  n.lr = now
  n.fr = c.fr ?? now
  n.ease = dToEase(n.d!)
  n.fd = n.due
  n.v = 2
  delete n.bury
  return n
}

/** Kết quả của cả bốn nút (để hiện khoảng cách trên nút) */
export function previewAll(card: Sched, now: number, opts: ReviewOpts = {}) {
  return ([1, 2, 3, 4] as Grade[]).map((g) => review(card, g, now, opts))
}

/** Xác suất còn nhớ lúc này (null nếu thẻ chưa học) */
export function retrievability(card: Sched, now: number, w = W6): number | null {
  const c = migrate(card)
  if (!c.st || !c.s || !c.lr) return null
  return forgetting(Math.max(0, (now - c.lr) / DAY), c.s, w)
}

/** Quên thẻ: về thẻ mới (giữ số lần quên để thống kê) */
export const forget = (c: Sched): Sched => ({ ...c, due: 0, ivl: 0, ease: 2.5, reps: 0, v: 2, st: 0, s: undefined, d: undefined, step: 0, lr: undefined, fr: undefined, fd: 0 })

/** "1 phút", "10 phút", "3 ngày", "2,5 tháng"… */
export function fmtSpan(ms: number): string {
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))} phút`
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))} giờ`
  const d = Math.round(ms / DAY)
  if (d < 31) return `${d} ngày`
  if (d < 365) return `${(Math.round((d / 30) * 10) / 10).toString().replace('.', ',')} tháng`
  return `${(Math.round((d / 365) * 10) / 10).toString().replace('.', ',')} năm`
}

/** Nhãn khoảng cách trên nút chấm: bước học tính theo phút, thẻ ra trường tính theo ngày */
export function gradeLabel(next: Sched, now = next.lr ?? Date.now()) {
  return next.ivl > 0 ? fmtSpan(next.ivl * DAY) : fmtSpan(next.due - now)
}
