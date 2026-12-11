import { addDays, dayKey, startOfDay, startOfWeek, type FocusSession, type StudyEvent, type Task } from '@/lib/planner'
import { sessionMinutes } from '@/focus/stats'
import { taskSessions } from '@/lib/tasks'
import { exams, upcoming, type ExamCountdown, type Occ } from '@/subjects/model'

/* Tổng kết ngày / tuần — hàm thuần, gom từ dữ liệu sẵn có (không lưu số liệu riêng):
 *  việc (task), lịch (event), phiên tập trung (focus), ghi âm (memo), trang, nhật ký ôn thẻ.
 * Quy ước như khu Tập trung: phiên tính vào ngày chứa lúc kết thúc, chỉ phiên hoàn thành mới tính phút. */

export type RecapPeriod = 'day' | 'week'

export function recapRange(period: RecapPeriod, now: number): { from: number; to: number } {
  if (period === 'day') {
    const from = startOfDay(now).getTime()
    return { from, to: addDays(from, 1).getTime() }
  }
  const from = startOfWeek(now).getTime()
  return { from, to: addDays(from, 7).getTime() }
}

export interface ReviewLogLike {
  t: number
  cardId: string
  g: 1 | 2 | 3 | 4
  /** trạng thái trước khi chấm: 0 mới, 1 học, 2 ôn, 3 học lại */
  st: number
  cram?: 1
}
export interface PageLike {
  id: string
  title: string
  kind: string
  icon?: string
  createdAt: number
  updatedAt: number
  trashed?: 0 | 1
  deleted?: 0 | 1
}
export interface MemoLike {
  id: string
  title: string
  createdAt: number
  duration: number
  pageId?: string | null
  trashedAt?: number | null
}
export interface SubjectRef {
  key: string
  name: string
  color?: string
}

export interface RecapInput {
  now: number
  period: RecapPeriod
  sessions: FocusSession[]
  tasks: Task[]
  events: StudyEvent[]
  pages: PageLike[]
  memos: MemoLike[]
  logs: ReviewLogLike[]
  /** môn của một phiên (null = không thuộc môn nào) */
  subjectOf?: (s: FocusSession) => SubjectRef | null
  /** công trình Phố Mực của một phiên */
  buildingOf?: (s: FocusSession) => string
  /** số lượt ôn đến hạn mỗi ngày tính từ hôm nay (xem review/model forecast) */
  forecast?: number[]
  /** mục tiêu tập trung mỗi ngày (phút) */
  goal?: number
}

export interface SubjectSlice extends SubjectRef {
  min: number
}
export interface DayBar {
  day: number
  min: number
  /** phút theo môn (để tô màu chồng) */
  parts: SubjectSlice[]
}

export interface Recap {
  from: number
  to: number
  focus: { minutes: number; sessions: number; withered: number; bySubject: SubjectSlice[]; days: DayBar[]; prevMinutes: number }
  buildings: { total: number; kinds: { name: string; n: number }[] }
  tasks: { done: Task[]; open: Task[]; overdue: number }
  review: { reviews: number; cards: number; recall: number | null; newCards: number }
  pages: { edited: PageLike[]; created: number }
  memos: MemoLike[]
  streak: { current: number; activeToday: boolean; activeDays: number }
  tomorrow: Tomorrow
}

export interface Tomorrow {
  day: number
  tasks: Task[]
  overdue: Task[]
  classes: Occ[]
  exams: ExamCountdown[]
  cards: number
  goal: { minutes: number; reason: string }
}

const NONE: SubjectRef = { key: '-', name: 'Không thuộc không gian nào', color: undefined }
const within = (t: number | null | undefined, from: number, to: number) => typeof t === 'number' && t >= from && t < to

/** Các ngày có học: tập trung, ôn thẻ, xong việc, ghi âm, sửa trang */
export function activeDays(i: Pick<RecapInput, 'sessions' | 'logs' | 'tasks' | 'memos' | 'pages'>): Set<string> {
  const s = new Set<string>()
  for (const x of i.sessions) if (x.result === 'grown') s.add(dayKey(x.end))
  for (const l of i.logs) s.add(dayKey(l.t))
  for (const t of i.tasks) if (t.status === 'done' && t.doneAt) s.add(dayKey(t.doneAt))
  for (const m of i.memos) if (!m.trashedAt) s.add(dayKey(m.createdAt))
  for (const p of i.pages) if (!p.deleted && p.kind !== 'folder') s.add(dayKey(p.updatedAt))
  return s
}

/** Chuỗi ngày học liên tiếp tới hôm nay (hôm nay chưa học thì giữ chuỗi tới hôm qua) */
export function dayStreak(days: Set<string>, now: number): { current: number; activeToday: boolean } {
  const activeToday = days.has(dayKey(now))
  let d = activeToday ? new Date(now) : addDays(now, -1)
  let current = 0
  while (days.has(dayKey(d))) {
    current++
    d = addDays(d, -1)
  }
  return { current, activeToday }
}

const round25 = (m: number) => Math.max(25, Math.round(m / 25) * 25)

/** Mục tiêu tập trung đề xuất cho ngày mai */
export function suggestGoal(sessions: FocusSession[], tomorrowTasks: Task[], now: number, goal = 0): { minutes: number; reason: string } {
  const today = startOfDay(now).getTime()
  // trung bình những ngày có học trong 7 ngày qua (tính cả hôm nay)
  const from = addDays(today, -6).getTime()
  const per = new Map<string, number>()
  for (const s of sessions) if (s.result === 'grown' && s.end >= from) per.set(dayKey(s.end), (per.get(dayKey(s.end)) ?? 0) + sessionMinutes(s))
  const avg = per.size ? [...per.values()].reduce((a, b) => a + b, 0) / per.size : 0
  const need = tomorrowTasks.reduce((n, t) => n + taskSessions(t) * 25, 0)
  if (need > avg && need >= 25) {
    const m = Math.min(240, round25(need))
    return { minutes: m, reason: `Đủ cho ${tomorrowTasks.length} việc đến hạn (≈ ${Math.round(m / 25)} phiên 25 phút)` }
  }
  if (avg >= 15) {
    // nhích nhẹ hơn mức trung bình để tiến bộ đều
    const m = Math.min(240, round25(avg * 1.1))
    return { minutes: m, reason: `Nhỉnh hơn mức trung bình ${Math.round(avg)} phút mỗi ngày học tuần qua` }
  }
  return { minutes: round25(goal || 50), reason: goal ? 'Theo mục tiêu mỗi ngày của bạn' : 'Khởi đầu nhẹ nhàng: hai phiên 25 phút' }
}

export function buildRecap(i: RecapInput): Recap {
  const { from, to } = recapRange(i.period, i.now)
  const span = to - from
  const subjectOf = i.subjectOf ?? (() => null)

  /* Tập trung */
  const inRange = i.sessions.filter((s) => within(s.end, from, to))
  const grown = inRange.filter((s) => s.result === 'grown')
  const bySub = new Map<string, SubjectSlice>()
  const nDays = i.period === 'day' ? 1 : 7
  const days: DayBar[] = Array.from({ length: nDays }, (_, k) => ({ day: addDays(from, k).getTime(), min: 0, parts: [] }))
  for (const s of grown) {
    const min = sessionMinutes(s)
    const sub = subjectOf(s) ?? NONE
    const cur = bySub.get(sub.key) ?? (bySub.set(sub.key, { ...sub, min: 0 }), bySub.get(sub.key)!)
    cur.min += min
    const k = Math.round((startOfDay(s.end).getTime() - from) / 86_400_000)
    const bar = days[Math.min(nDays - 1, Math.max(0, k))]
    bar.min += min
    const part = bar.parts.find((p) => p.key === sub.key)
    if (part) part.min += min
    else bar.parts.push({ ...sub, min })
  }
  const prevMinutes = i.sessions.filter((s) => s.result === 'grown' && within(s.end, from - span, from)).reduce((n, s) => n + sessionMinutes(s), 0)

  /* Phố Mực: mỗi phiên hoàn thành dựng một công trình */
  const kinds = new Map<string, number>()
  if (i.buildingOf) for (const s of grown) kinds.set(i.buildingOf(s), (kinds.get(i.buildingOf(s)) ?? 0) + 1)

  /* Việc */
  const endKey = dayKey(to - 1)
  const todayKey = dayKey(i.now)
  const done = i.tasks.filter((t) => t.status === 'done' && within(t.doneAt, from, to)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
  const open = i.tasks
    .filter((t) => t.status !== 'done' && t.due && t.due <= endKey)
    .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || b.priority - a.priority)
  const overdue = open.filter((t) => t.due! < todayKey).length

  /* Ôn thẻ: tỷ lệ nhớ = lượt ôn (thẻ đã ra trường, không ôn ngoài lịch) không bấm "Quên" */
  const logs = i.logs.filter((l) => within(l.t, from, to))
  const graded = logs.filter((l) => l.st === 2 && !l.cram)
  const recall = graded.length ? graded.filter((l) => l.g > 1).length / graded.length : null

  /* Trang, ghi âm */
  const live = i.pages.filter((p) => !p.trashed && !p.deleted && p.kind !== 'folder')
  const edited = live.filter((p) => within(p.updatedAt, from, to)).sort((a, b) => b.updatedAt - a.updatedAt)
  const memos = i.memos.filter((m) => !m.trashedAt && within(m.createdAt, from, to)).sort((a, b) => b.createdAt - a.createdAt)

  const act = activeDays(i)
  let activeInRange = 0
  for (let d = from; d < to; d = addDays(d, 1).getTime()) if (act.has(dayKey(d)) && d <= i.now) activeInRange++

  return {
    from,
    to,
    focus: {
      minutes: grown.reduce((n, s) => n + sessionMinutes(s), 0),
      sessions: grown.length,
      withered: inRange.length - grown.length,
      bySubject: [...bySub.values()].filter((x) => x.min > 0).sort((a, b) => (a.key === '-' ? 1 : b.key === '-' ? -1 : b.min - a.min)),
      days,
      prevMinutes,
    },
    buildings: { total: grown.length, kinds: [...kinds].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n) },
    tasks: { done, open, overdue },
    review: { reviews: logs.length, cards: new Set(logs.map((l) => l.cardId)).size, recall, newCards: logs.filter((l) => l.st === 0).length },
    pages: { edited, created: live.filter((p) => within(p.createdAt, from, to)).length },
    memos,
    streak: { ...dayStreak(act, i.now), activeDays: activeInRange },
    tomorrow: planTomorrow(i),
  }
}

/** Gợi ý cho ngày mai (luôn tính theo ngày mai của `now`, kể cả khi xem tổng kết tuần) */
export function planTomorrow(i: RecapInput): Tomorrow {
  const day = addDays(startOfDay(i.now), 1).getTime()
  const key = dayKey(day)
  const todayKey = dayKey(i.now)
  const open = i.tasks.filter((t) => t.status !== 'done' && t.due)
  const tasks = open.filter((t) => t.due === key).sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || b.priority - a.priority)
  // việc của hôm nay chưa xong cũng dồn sang mai
  const overdue = open.filter((t) => t.due! <= todayKey).sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || b.priority - a.priority)
  const classes = upcoming(i.events, day, addDays(day, 1).getTime(), (e) => e.type !== 'exam')
  return {
    day,
    tasks,
    overdue,
    classes,
    exams: exams(i.events, i.now, 4),
    cards: i.forecast?.[1] ?? 0,
    goal: suggestGoal(i.sessions, [...tasks, ...overdue], i.now, i.goal),
  }
}

/* ---------- Tự nhận xét (một dòng mỗi ngày / tuần) ---------- */

export const noteKey = (period: RecapPeriod, from: number) => `${period === 'day' ? 'd' : 'w'}:${dayKey(from)}`
