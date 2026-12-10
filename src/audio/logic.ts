/* Logic thuần của phần Ghi âm: không đụng DOM hay IndexedDB → test được bằng Vitest. */

/** 83_000 → "1:23"; ≥ 1 giờ → "1:02:03" */
export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Đồng hồ đếm khi đang ghi: thêm phần mười giây như Voice Memos ("0:07,4") */
export const fmtTenths = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 100))
  return `${fmtTime(Math.floor(t / 10) * 1000)},${t % 10}`
}

/* ---------- Tốc độ phát ---------- */

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
export const clampRate = (r: number) => Math.min(2, Math.max(0.5, Math.round(r * 100) / 100))

/* ---------- Tên, thẻ, tìm kiếm ---------- */

/** Tên mặc định: "Ghi âm 14:05 · 10/12" (Voice Memos dùng địa điểm — ở đây dùng giờ, hoặc tên trang đang mở) */
export function defaultTitle(ts: number, context?: string) {
  const d = new Date(ts)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const dm = `${d.getDate()}/${d.getMonth() + 1}`
  const c = context?.trim()
  return c ? `${c} · ${hm}` : `Ghi âm ${hm} · ${dm}`
}

/** "  IELTS Part 2 " → "ielts-part-2"; bỏ dấu # đầu, gộp khoảng trắng */
export function normalizeTag(s: string) {
  return s
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 32)
}

/** Tách chuỗi người dùng gõ ("ielts, part 2 #speaking") thành danh sách thẻ không trùng */
export function parseTags(input: string, existing: string[] = []) {
  const out = [...existing]
  for (const raw of input.split(/[,#\n]/)) {
    const t = normalizeTag(raw)
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()

export interface Searchable {
  title: string
  tags?: string[]
  note?: string
  transcript?: string
  createdAt: number
  trashedAt?: number | null
  favorite?: boolean
  promptId?: string | null
}

export type MemoView = 'all' | 'favorite' | 'practice' | 'trash'

/** Lọc + sắp xếp (mới nhất trước). Tìm không dấu trong tên, thẻ, ghi chú, phiên âm; mọi từ đều phải khớp */
export function filterMemos<T extends Searchable>(memos: T[], opts: { q?: string; tag?: string | null; view?: MemoView } = {}): T[] {
  const view = opts.view ?? 'all'
  const words = fold(opts.q ?? '')
    .split(/\s+/)
    .filter(Boolean)
  return memos
    .filter((m) => (view === 'trash' ? !!m.trashedAt : !m.trashedAt))
    .filter((m) => view !== 'favorite' || m.favorite)
    .filter((m) => view !== 'practice' || !!m.promptId)
    .filter((m) => !opts.tag || (m.tags ?? []).includes(opts.tag))
    .filter((m) => {
      if (!words.length) return true
      const hay = fold([m.title, ...(m.tags ?? []), m.note ?? '', m.transcript ?? ''].join(' '))
      return words.every((w) => hay.includes(w))
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

/** Thẻ đang dùng, nhiều nhất trước */
export function collectTags(memos: { tags?: string[]; trashedAt?: number | null }[]) {
  const n = new Map<string, number>()
  for (const m of memos) if (!m.trashedAt) for (const t of m.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t)
}

/** Bản ghi trong "Đã xoá gần đây" quá 30 ngày → xoá hẳn (như Voice Memos) */
export const TRASH_DAYS = 30
export const purgeDue = <T extends { trashedAt?: number | null }>(memos: T[], now = Date.now()) =>
  memos.filter((m) => m.trashedAt && now - m.trashedAt > TRASH_DAYS * 86_400_000)

/* ---------- Dạng sóng & khoảng lặng ---------- */

/** Mức âm (RMS) theo từng ô stepMs của dữ liệu PCM — dùng cho dạng sóng và tìm khoảng lặng */
export function rmsLevels(samples: Float32Array, sampleRate: number, stepMs = 50): number[] {
  const step = Math.max(1, Math.round((sampleRate * stepMs) / 1000))
  const out: number[] = []
  for (let i = 0; i < samples.length; i += step) {
    const end = Math.min(samples.length, i + step)
    let sum = 0
    let n = 0
    // lấy mẫu thưa cho nhanh: bản ghi dài 1 giờ vẫn xong trong chớp mắt
    for (let j = i; j < end; j += 4) {
      sum += samples[j] * samples[j]
      n++
    }
    out.push(n ? Math.sqrt(sum / n) : 0)
  }
  return out
}

/** Gộp dãy mức âm thành n cột (lấy đỉnh mỗi nhóm) và chuẩn hoá về 0–1 */
export function downsample(levels: number[], n: number): number[] {
  if (!levels.length || n <= 0) return []
  const cols = Math.min(n, levels.length)
  const out = new Array<number>(cols).fill(0)
  const size = levels.length / cols
  for (let c = 0; c < cols; c++) {
    const from = Math.floor(c * size)
    const to = Math.max(from + 1, Math.floor((c + 1) * size))
    let m = 0
    for (let i = from; i < to && i < levels.length; i++) m = Math.max(m, levels[i])
    out[c] = m
  }
  const max = Math.max(...out)
  return max > 0 ? out.map((v) => Math.round((v / max) * 100) / 100) : out
}

/**
 * Các khoảng lặng [bắt đầu, kết thúc] (ms) đủ dài để bỏ qua.
 * Ngưỡng tương đối theo bản ghi (giọng to hay nhỏ đều dùng được), chừa đệm hai đầu để không cắt mất âm đầu/cuối câu.
 */
export function silentRanges(
  levels: number[],
  stepMs: number,
  opts: { ratio?: number; floor?: number; minMs?: number; padMs?: number } = {},
): [number, number][] {
  const { ratio = 0.12, floor = 0.004, minMs = 900, padMs = 200 } = opts
  if (!levels.length) return []
  const sorted = [...levels].sort((a, b) => a - b)
  // mức "nói" tham chiếu: phân vị 90 (bỏ qua vài tiếng động lớn bất thường)
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? 0
  const thr = Math.max(floor, loud * ratio)
  const out: [number, number][] = []
  let start = -1
  for (let i = 0; i <= levels.length; i++) {
    const quiet = i < levels.length && levels[i] < thr
    if (quiet && start < 0) start = i
    if (!quiet && start >= 0) {
      const s = start * stepMs + padMs
      const e = i * stepMs - padMs
      if (e - s >= minMs - 2 * padMs && e > s) out.push([s, e])
      start = -1
    }
  }
  return out
}

/** Đang ở giữa một khoảng lặng → trả về chỗ cần nhảy tới; không thì null */
export function skipTarget(t: number, ranges: [number, number][]): number | null {
  for (const [s, e] of ranges) {
    if (t >= s && t < e - 50) return e
    if (s > t) break
  }
  return null
}

/** Tổng thời gian tiết kiệm được khi bỏ qua khoảng lặng */
export const silenceTotal = (ranges: [number, number][]) => ranges.reduce((n, [s, e]) => n + (e - s), 0)

/* ---------- Lặp đoạn & cắt ---------- */

export interface Span {
  a: number
  b: number
}

/** Chuẩn hoá đoạn: a < b, nằm trong [0, dur], dài tối thiểu minMs; null nếu không hợp lệ */
export function normSpan(a: number, b: number, dur: number, minMs = 500): Span | null {
  let x = Math.max(0, Math.min(a, b))
  let y = Math.min(dur, Math.max(a, b))
  if (y - x < minMs) {
    y = Math.min(dur, x + minMs)
    x = Math.max(0, y - minMs)
  }
  return y - x >= Math.min(minMs, dur) && dur > 0 ? { a: x, b: y } : null
}

/** Khi phát: vượt cuối đoạn lặp → về đầu đoạn; trước đầu đoạn (vd vừa bật lặp) → về đầu đoạn */
export function loopTarget(t: number, loop: Span | null): number | null {
  if (!loop) return null
  if (t >= loop.b || t < loop.a - 250) return loop.a
  return null
}

/** Bấm "Lặp" lần lượt: lần 1 đặt A, lần 2 đặt B (tạo đoạn), lần 3 bỏ */
export function nextLoopStep(state: { a: number | null; loop: Span | null }, t: number, dur: number) {
  if (state.loop) return { a: null, loop: null }
  if (state.a === null) return { a: t, loop: null }
  return { a: null, loop: normSpan(state.a, t, dur) }
}

/** Đoạn giữa hai mốc liền kề chứa thời điểm t (bấm mốc để lặp riêng đoạn đó) */
export function markSegment(marks: number[], t: number, dur: number): Span {
  const pts = [0, ...[...marks].sort((x, y) => x - y), dur]
  for (let i = 0; i < pts.length - 1; i++) if (t >= pts[i] && t < pts[i + 1]) return { a: pts[i], b: pts[i + 1] }
  return { a: 0, b: dur }
}

/** Vùng phát thật của bản ghi sau khi cắt (cắt không phá huỷ: tệp gốc giữ nguyên, Khôi phục được) */
export function playRange(duration: number, trim?: { start: number; end: number } | null): Span {
  if (!trim) return { a: 0, b: duration }
  return normSpan(trim.start, trim.end, duration) ?? { a: 0, b: duration }
}

/* ---------- Luyện nói ---------- */

export type PracticePhase = 'prep' | 'speak' | 'done'

/** Pha hiện tại theo thời gian đã trôi kể từ lúc bấm Bắt đầu (đồng hồ thật, không đếm nhịp) */
export function practicePhase(elapsed: number, prepMs: number, speakMs: number): { phase: PracticePhase; left: number; frac: number } {
  if (elapsed < prepMs) return { phase: 'prep', left: prepMs - elapsed, frac: prepMs ? elapsed / prepMs : 1 }
  const e = elapsed - prepMs
  if (e < speakMs) return { phase: 'speak', left: speakMs - e, frac: e / speakMs }
  return { phase: 'done', left: 0, frac: 1 }
}

const FILLERS = ['um', 'uh', 'er', 'erm', 'ah', 'like', 'you know', 'i mean', 'kind of', 'sort of', 'actually', 'basically']

/** Đếm từ đệm (um, uh, like…) trong bản phiên âm — gợi ý tự đánh giá độ trôi chảy */
export function fillerCount(text: string): number {
  const t = ` ${text.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ')} `
  let n = 0
  for (const f of FILLERS) {
    let i = t.indexOf(` ${f} `)
    while (i >= 0) {
      n++
      i = t.indexOf(` ${f} `, i + f.length + 1)
    }
  }
  return n
}

export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}']+/gu) ?? []).length

/** Số từ mỗi phút (người bản xứ nói chuyện ~ 120–160) */
export function wordsPerMinute(text: string, ms: number) {
  if (ms < 5000) return 0
  return Math.round(wordCount(text) / (ms / 60_000))
}

/** Điểm trung bình tự đánh giá (thang IELTS 0–9, làm tròn 0,5 như cách tính band) */
export function bandAverage(scores: Partial<Record<string, number>>) {
  const v = Object.values(scores).filter((x): x is number => typeof x === 'number' && x > 0)
  if (!v.length) return null
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 2) / 2
}

/** Ghép kết quả nhận dạng giọng nói: phần đã chốt + phần đang nghe dở */
export function joinTranscript(finals: string[], interim = '') {
  return [...finals, interim]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ')
}
