import { addDays, dayKey, startOfDay, startOfWeek, WEEKDAYS, type FocusSession, type PlantKind, type Task, type TaskList } from '@/lib/planner'

/* Thống kê tập trung — toàn hàm thuần (không đụng DB/DOM) để dễ test.
 * Quy ước: chỉ phiên “grown” mới tính phút; phiên tính vào ngày/kỳ chứa thời điểm kết thúc. */

const MIN = 60_000

/** Số phút thực sự tập trung của một phiên (trừ lúc tạm dừng nếu có ghi lại) */
export const sessionMinutes = (s: Pick<FocusSession, 'start' | 'end' | 'focused'>) =>
  Math.max(0, Math.round((s.focused ?? s.end - s.start) / MIN))

const grownIn = (sessions: FocusSession[], from: number, to: number) => sessions.filter((s) => s.result === 'grown' && s.end >= from && s.end < to)

/* ---------- Kỳ thống kê ---------- */

export type Period = 'day' | 'week' | 'month' | 'year'

export function periodRange(period: Period, anchor: number | Date): { from: number; to: number } {
  const d = startOfDay(anchor)
  if (period === 'day') return { from: d.getTime(), to: addDays(d, 1).getTime() }
  if (period === 'week') {
    const ws = startOfWeek(d)
    return { from: ws.getTime(), to: addDays(ws, 7).getTime() }
  }
  if (period === 'month') return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() }
  return { from: new Date(d.getFullYear(), 0, 1).getTime(), to: new Date(d.getFullYear() + 1, 0, 1).getTime() }
}

/** Lùi/tiến n kỳ */
export function shiftPeriod(period: Period, anchor: number, n: number): number {
  const d = startOfDay(anchor)
  if (period === 'day') return addDays(d, n).getTime()
  if (period === 'week') return addDays(d, 7 * n).getTime()
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime()
  return new Date(d.getFullYear() + n, 0, 1).getTime()
}

export function periodLabel(period: Period, anchor: number, now = Date.now()): string {
  const same = periodRange(period, anchor).from === periodRange(period, now).from
  const prev = periodRange(period, anchor).from === periodRange(period, shiftPeriod(period, now, -1)).from
  const d = new Date(anchor)
  if (period === 'day') return same ? 'Hôm nay' : prev ? 'Hôm qua' : `${WEEKDAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}${d.getFullYear() !== new Date(now).getFullYear() ? '/' + d.getFullYear() : ''}`
  if (period === 'week') {
    if (same) return 'Tuần này'
    if (prev) return 'Tuần trước'
    const { from, to } = periodRange('week', anchor)
    const a = new Date(from)
    const b = new Date(to - 1)
    return `${a.getDate()}/${a.getMonth() + 1} – ${b.getDate()}/${b.getMonth() + 1}`
  }
  if (period === 'month') return same ? 'Tháng này' : `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`
  return same ? 'Năm nay' : `Năm ${d.getFullYear()}`
}

/* ---------- Cột biểu đồ ---------- */

export interface Bucket {
  key: string
  /** nhãn ngắn dưới cột */
  label: string
  min: number
  /** cột chứa thời điểm hiện tại */
  current: boolean
}

/** Ngày → 24 giờ, tuần → 7 ngày, tháng → từng ngày, năm → 12 tháng */
export function buckets(sessions: FocusSession[], period: Period, anchor: number, now = Date.now()): Bucket[] {
  const { from, to } = periodRange(period, anchor)
  if (period === 'day') {
    const hours = hourProfile(sessions, from, to)
    const cur = now >= from && now < to ? new Date(now).getHours() : -1
    return hours.map((min, h) => ({ key: String(h), label: h % 6 === 0 ? `${h}h` : '', min: Math.round(min), current: h === cur }))
  }
  if (period === 'year') {
    const y = new Date(from).getFullYear()
    const out = Array.from({ length: 12 }, (_, m) => ({ key: `${y}-${m + 1}`, label: `T${m + 1}`, min: 0, current: false }))
    for (const s of grownIn(sessions, from, to)) out[new Date(s.end).getMonth()].min += sessionMinutes(s)
    const n = new Date(now)
    if (n.getFullYear() === y) out[n.getMonth()].current = true
    return out
  }
  const days: Bucket[] = []
  const today = dayKey(now)
  for (let d = new Date(from); d.getTime() < to; d = addDays(d, 1)) {
    const k = dayKey(d)
    days.push({ key: k, label: period === 'week' ? WEEKDAYS[d.getDay()] : d.getDate() === 1 || d.getDate() % 5 === 0 ? String(d.getDate()) : '', min: 0, current: k === today })
  }
  const idx = new Map(days.map((b, i) => [b.key, i]))
  for (const s of grownIn(sessions, from, to)) {
    const i = idx.get(dayKey(s.end))
    if (i !== undefined) days[i].min += sessionMinutes(s)
  }
  return days
}

/** Phút tập trung rải theo 24 giờ trong ngày (phiên vắt qua nhiều giờ được chia đúng phần) */
export function hourProfile(sessions: FocusSession[], from: number, to: number): number[] {
  const out = new Array<number>(24).fill(0)
  for (const s of grownIn(sessions, from, to)) {
    const dur = s.focused ?? s.end - s.start
    let t = s.end - dur
    while (t < s.end) {
      const d = new Date(t)
      const next = Math.min(s.end, new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime())
      out[d.getHours()] += (next - t) / MIN
      t = next
    }
  }
  return out
}

/** Khung giờ tập trung nhiều nhất, vd { from: 20, to: 22 } (2 giờ liền nhau) */
export function goldenHours(profile: number[]): { from: number; to: number; min: number } | null {
  let best = -1
  let at = 0
  for (let h = 0; h < 24; h++) {
    const v = profile[h] + profile[(h + 1) % 24]
    if (v > best) {
      best = v
      at = h
    }
  }
  return best > 0 ? { from: at, to: (at + 2) % 24, min: Math.round(best) } : null
}

/* ---------- Tóm tắt ---------- */

export interface Summary {
  minutes: number
  grown: number
  withered: number
  /** tỉ lệ phiên thành công, 0 → 1 (null khi chưa có phiên) */
  successRate: number | null
  longest: number
  /** số ngày có tập trung */
  activeDays: number
}

export function summarize(sessions: FocusSession[], from: number, to: number): Summary {
  const inRange = sessions.filter((s) => s.end >= from && s.end < to)
  const grown = inRange.filter((s) => s.result === 'grown')
  const mins = grown.map(sessionMinutes)
  return {
    minutes: mins.reduce((a, b) => a + b, 0),
    grown: grown.length,
    withered: inRange.length - grown.length,
    successRate: inRange.length ? grown.length / inRange.length : null,
    longest: mins.length ? Math.max(...mins) : 0,
    activeDays: new Set(grown.map((s) => dayKey(s.end))).size,
  }
}

/** Phút tập trung theo từng ngày (khoá YYYY-MM-DD) */
export function dailyMinutes(sessions: FocusSession[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of sessions) if (s.result === 'grown') m.set(dayKey(s.end), (m.get(dayKey(s.end)) ?? 0) + sessionMinutes(s))
  return m
}

/* ---------- Chuỗi ngày ---------- */

/**
 * Chuỗi ngày liên tiếp có ít nhất `min` phút tập trung.
 * current: tính tới hôm nay — hôm nay chưa tập thì vẫn giữ chuỗi tới hôm qua.
 */
export function streaks(sessions: FocusSession[], now = Date.now(), min = 1): { current: number; best: number; todayDone: boolean } {
  const daily = dailyMinutes(sessions)
  const ok = new Set([...daily].filter(([, m]) => m >= min).map(([k]) => k))
  const todayDone = ok.has(dayKey(now))
  let current = 0
  let d = todayDone ? new Date(now) : addDays(now, -1)
  while (ok.has(dayKey(d))) {
    current++
    d = addDays(d, -1)
  }
  let best = 0
  let run = 0
  let prev: number | null = null
  for (const k of [...ok].sort()) {
    const [y, m, dd] = k.split('-').map(Number)
    const t = new Date(y, m - 1, dd).getTime()
    // so theo ngày lịch (tránh lệch giờ mùa hè)
    run = prev !== null && dayKey(addDays(prev, 1)) === k ? run + 1 : 1
    best = Math.max(best, run)
    prev = t
  }
  return { current, best: Math.max(best, current), todayDone }
}

/** Số ngày đạt mục tiêu trong khoảng */
export function goalDays(sessions: FocusSession[], goal: number, from: number, to: number) {
  let n = 0
  for (const [k, m] of dailyMinutes(grownIn(sessions, from, to))) if (m >= goal && k) n++
  return n
}

/* ---------- Bản đồ nhiệt ---------- */

export interface HeatCell {
  key: string
  min: number
  /** 0 → 4 */
  level: 0 | 1 | 2 | 3 | 4
  future: boolean
}

/** Lưới các tuần (cột) × 7 ngày (T2 → CN), kết thúc ở tuần chứa `now` */
export function heatmap(sessions: FocusSession[], weeks: number, goal: number, now = Date.now()): HeatCell[][] {
  const daily = dailyMinutes(sessions)
  const end = startOfWeek(now)
  const today = startOfDay(now).getTime()
  const out: HeatCell[][] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const ws = addDays(end, -7 * w)
    out.push(
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(ws, i)
        const key = dayKey(d)
        const min = daily.get(key) ?? 0
        const r = min / Math.max(1, goal)
        const level = (min <= 0 ? 0 : r < 0.34 ? 1 : r < 0.67 ? 2 : r < 1 ? 3 : 4) as HeatCell['level']
        return { key, min, level, future: d.getTime() > today }
      }),
    )
  }
  return out
}

/* ---------- Phân bổ theo nhóm ---------- */

export type GroupBy = 'label' | 'list' | 'tag' | 'page' | 'subject'

export interface Slice {
  key: string
  name: string
  min: number
  color?: string
  /** trang để mở khi bấm (nhóm theo trang) */
  pageId?: string
  /** việc (nhóm theo nội dung có gắn việc) */
  taskId?: string
  /** thư mục môn (nhóm theo môn) */
  subjectId?: string
}

export interface Lookup {
  tasks?: Task[]
  lists?: TaskList[]
  pages?: { id: string; title: string; kind: string }[]
  pageTitle?: (p: { title: string; kind: string }) => string
  /** môn của một phiên (theo trang, việc hoặc buổi học) */
  subjectOf?: (s: FocusSession) => { folderId: string; name: string; color: string } | null
}

const NONE = 'Không ghi nội dung'

export function breakdown(sessions: FocusSession[], by: GroupBy, from: number, to: number, look: Lookup = {}): Slice[] {
  const task = new Map((look.tasks ?? []).map((t) => [t.id, t]))
  const list = new Map((look.lists ?? []).map((l) => [l.id, l]))
  const page = new Map((look.pages ?? []).map((p) => [p.id, p]))
  const m = new Map<string, Slice>()
  const add = (s: Slice) => {
    const cur = m.get(s.key)
    if (cur) cur.min += s.min
    else m.set(s.key, { ...s })
  }
  for (const s of grownIn(sessions, from, to)) {
    const min = sessionMinutes(s)
    const t = s.taskId ? task.get(s.taskId) : undefined
    if (by === 'label') {
      if (t) add({ key: 't:' + t.id, name: t.title, min, taskId: t.id })
      else {
        const name = s.label?.trim() || NONE
        add({ key: 'l:' + name.toLowerCase(), name, min })
      }
    } else if (by === 'list') {
      const l = t?.listId ? list.get(t.listId) : undefined
      add(l ? { key: l.id, name: l.name, color: l.color, min } : t ? { key: '-inbox', name: 'Hộp thư (chưa xếp danh sách)', min } : { key: '-', name: 'Không gắn việc', min })
    } else if (by === 'tag') {
      const tags = t?.tags?.length ? t.tags : null
      // một phiên nhiều thẻ → tính cho mỗi thẻ (giống Forest)
      if (tags) for (const g of tags) add({ key: g.toLowerCase(), name: '#' + g, min })
      else add({ key: '-', name: 'Không có thẻ', min })
    } else if (by === 'subject') {
      const sub = look.subjectOf?.(s)
      add(sub ? { key: sub.folderId, name: sub.name, color: sub.color, min, subjectId: sub.folderId } : { key: '-', name: 'Không thuộc không gian nào', min })
    } else {
      const pid = s.pageId ?? t?.pageId ?? null
      const p = pid ? page.get(pid) : undefined
      add(p ? { key: p.id, name: look.pageTitle ? look.pageTitle(p) : p.title, min, pageId: p.id } : { key: '-', name: 'Không gắn trang', min })
    }
  }
  return [...m.values()].filter((s) => s.min > 0).sort((a, b) => b.min - a.min)
}

/* ---------- Theo việc ---------- */

export interface TaskFocus {
  /** số phiên đã xong */
  count: number
  minutes: number
}

export function focusByTask(sessions: FocusSession[]): Map<string, TaskFocus> {
  const m = new Map<string, TaskFocus>()
  for (const s of sessions) {
    if (!s.taskId || s.result !== 'grown') continue
    const cur = m.get(s.taskId) ?? { count: 0, minutes: 0 }
    cur.count++
    cur.minutes += sessionMinutes(s)
    m.set(s.taskId, cur)
  }
  return m
}

/** Việc nên làm tiếp: chưa xong, hạn sớm nhất (quá hạn/hôm nay trước), ưu tiên cao, còn phiên dự kiến */
export function nextTask(tasks: Task[], sessions: FocusSession[], today: string): (Task & { done: number }) | null {
  const by = focusByTask(sessions)
  const open = tasks
    .filter((t) => t.status !== 'done' && t.due && t.due <= today)
    .map((t) => ({ ...t, done: by.get(t.id)?.count ?? 0 }))
    .filter((t) => !t.estimate || t.done < t.estimate)
  open.sort((a, b) => (a.status === 'doing' ? 0 : 1) - (b.status === 'doing' ? 0 : 1) || b.priority - a.priority || (a.due ?? '').localeCompare(b.due ?? '') || a.order - b.order)
  return open[0] ?? null
}

/* ---------- Bộ sưu tập: mở khoá loài cây theo cột mốc ---------- */

export interface Totals {
  trees: number
  minutes: number
  bestStreak: number
  goalDays: number
}

export function totals(sessions: FocusSession[], goal: number, now = Date.now()): Totals {
  const sum = summarize(sessions, 0, Infinity)
  return { trees: sum.grown, minutes: sum.minutes, bestStreak: streaks(sessions, now).best, goalDays: goalDays(sessions, goal, 0, Infinity) }
}

export interface Unlock {
  plant: PlantKind
  /** điều kiện, đọc được */
  need: string
  /** tiến độ 0 → 1 */
  progress: (t: Totals) => number
  /** “7/10 cây” */
  count: (t: Totals) => string
}

export const UNLOCKS: Unlock[] = [
  { plant: 'sunflower', need: 'Trồng 10 cây', progress: (t) => t.trees / 10, count: (t) => `${Math.min(t.trees, 10)}/10 cây` },
  { plant: 'maple', need: 'Tập trung tổng 10 giờ', progress: (t) => t.minutes / 600, count: (t) => `${Math.min(10, Math.floor(t.minutes / 60))}/10 giờ` },
  { plant: 'lavender', need: 'Chuỗi 7 ngày liền', progress: (t) => t.bestStreak / 7, count: (t) => `${Math.min(t.bestStreak, 7)}/7 ngày` },
  { plant: 'bonsai', need: 'Đạt mục tiêu ngày 15 lần', progress: (t) => t.goalDays / 15, count: (t) => `${Math.min(t.goalDays, 15)}/15 ngày` },
]

export const isUnlocked = (plant: PlantKind, t: Totals) => {
  const u = UNLOCKS.find((x) => x.plant === plant)
  return !u || u.progress(t) >= 1
}

/** Loài vừa được mở khoá bởi phiên mới nhất (so tổng trước/sau) */
export function newlyUnlocked(before: Totals, after: Totals): PlantKind[] {
  return UNLOCKS.filter((u) => u.progress(before) < 1 && u.progress(after) >= 1).map((u) => u.plant)
}

/** “1 giờ 5 phút” */
export const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`)
/** Gọn cho ô số liệu: dưới 10 giờ như hm, từ 10 giờ → “44,3 giờ” */
export const hmCompact = (m: number) => (m >= 600 ? `${(m / 60).toFixed(1).replace('.', ',').replace(',0', '')} giờ` : hm(m))
/** “1g05” gọn cho trục biểu đồ */
export const hmShort = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}g${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m}′`)
