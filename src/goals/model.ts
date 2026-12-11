import { DAY, addDays, dayKey, occurrences, parseDay, startOfDay, type FocusSession, type StudyEvent, type Task } from '@/lib/planner'
import { sessionMinutes } from '@/focus/minutes'

/* Mục tiêu — thuần, không đụng DB nên dễ test.
 *
 * Một mục tiêu = một bản ghi trong bảng `items` (kind 'goal'), đồng bộ như việc/lịch.
 * Nó không chứa dữ liệu của tính năng khác mà trỏ tới chúng:
 *  - ngày đích: tự đặt, hoặc gắn một buổi trên Lịch (kỳ thi…) → ngày đi theo buổi đó, dời lịch là mục tiêu dời theo
 *  - không gian: phiên tập trung trong không gian được tính cho mục tiêu, thẻ ôn của không gian hiện ở trang mục tiêu
 *  - việc: Task.goalId
 *  - phiên tập trung: FocusSession.goalId, hoặc phiên của việc / buổi học / không gian đã gắn
 * Cách đo tiến độ do người dùng chọn (measure). */

export type GoalMeasure = 'none' | 'milestones' | 'tasks' | 'focus' | 'count'
export type GoalStatus = 'active' | 'done' | 'archived'

export interface Milestone {
  id: string
  title: string
  done: boolean
  /** hạn riêng của cột mốc (YYYY-MM-DD) */
  due?: string | null
}

export interface Goal {
  id: string
  title: string
  /** vì sao — câu nhắc động lực */
  why?: string
  /** ngày đích YYYY-MM-DD; bỏ qua khi có eventId còn sống */
  due?: string | null
  /** buổi trên Lịch (kỳ thi…) làm mốc đích */
  eventId?: string | null
  /** thư mục của không gian */
  folderId?: string | null
  color: string
  measure: GoalMeasure
  /** focus: số giờ; count: con số đích */
  target?: number
  /** count: đã đạt */
  current?: number
  /** count: đơn vị (cuốn sách, từ, bài…) */
  unit?: string
  milestones?: Milestone[]
  /** hiện ở thanh bên và trang chủ */
  pinned?: boolean
  status: GoalStatus
  doneAt?: number | null
  /** mốc bắt đầu tính tiến độ và nhịp */
  startAt: number
  createdAt: number
  order: number
}

export const MEASURES: { id: GoalMeasure; label: string; hint: string }[] = [
  { id: 'none', label: 'Chỉ đếm ngược', hint: 'Không đo, chỉ nhắc còn bao lâu' },
  { id: 'milestones', label: 'Cột mốc', hint: 'Chia thành các bước, đánh dấu khi xong' },
  { id: 'tasks', label: 'Việc cần làm', hint: 'Tiến độ theo các việc gắn vào mục tiêu' },
  { id: 'focus', label: 'Giờ tập trung', hint: 'Đặt số giờ cần học, tính từ phiên tập trung' },
  { id: 'count', label: 'Con số', hint: 'Đếm tay: số sách, số từ, số bài…' },
]

/* ---------- Ngày đích ---------- */

export interface Target {
  /** thời điểm đích (ms) — với ngày tự đặt là đầu ngày đó */
  at: number
  /** có giờ cụ thể (từ buổi trên lịch) */
  timed: boolean
  event?: StudyEvent
}

/** Mốc đích của mục tiêu: buổi trên lịch (lần sắp tới, hoặc lần gần nhất đã qua) hoặc ngày tự đặt */
export function goalTarget(g: Pick<Goal, 'due' | 'eventId'>, events: StudyEvent[], now: number): Target | null {
  if (g.eventId) {
    const e = events.find((x) => x.id === g.eventId)
    if (e) {
      const from = startOfDay(now).getTime()
      const next = occurrences(e, from, from + 400 * DAY)[0]
      if (next !== undefined) return { at: next, timed: true, event: e }
      // đã qua: lấy lần cuối trong một năm trước
      const past = occurrences(e, from - 365 * DAY, from)
      if (past.length) return { at: past[past.length - 1], timed: true, event: e }
      if (e.repeat === 'none') return { at: e.start, timed: true, event: e }
    }
  }
  if (g.due) return { at: parseDay(g.due).getTime(), timed: false }
  return null
}

/** Số ngày từ hôm nay tới ngày đích (âm = đã qua) */
export const daysLeft = (at: number, now: number) => Math.round((startOfDay(at).getTime() - startOfDay(now).getTime()) / DAY)

/** “Còn 23 ngày”, “Hôm nay”, “Ngày mai”, “Quá 3 ngày” */
export function countdownLabel(days: number): string {
  if (days === 0) return 'Hôm nay'
  if (days === 1) return 'Ngày mai'
  if (days < 0) return `Quá ${-days} ngày`
  return `Còn ${days} ngày`
}

/** Số lớn + đơn vị cho ô đếm ngược: 23 ngày · 9 tuần · 5 tháng */
export function countdownParts(days: number): { n: string; unit: string } {
  if (days === 0) return { n: 'Nay', unit: '' }
  if (days < 0) return { n: String(-days), unit: 'ngày trước' }
  if (days < 100) return { n: String(days), unit: 'ngày' }
  if (days < 365) return { n: String(Math.round(days / 7)), unit: 'tuần' }
  return { n: (days / 365).toFixed(1).replace('.0', '').replace('.', ','), unit: 'năm' }
}

/* ---------- Tiến độ ---------- */

export interface GoalContext {
  tasks: Task[]
  sessions: FocusSession[]
  /** phiên tập trung có thuộc không gian (thư mục) này không */
  inSpace?: (s: FocusSession, folderId: string) => boolean
}

export interface Progress {
  /** 0..1; null = không đo (chỉ đếm ngược) */
  value: number | null
  done: number
  total: number
  /** “3/5 cột mốc”, “12/40 giờ”… */
  label: string
}

/** Việc gắn vào mục tiêu (kể cả bản ghi "đã xong" của việc lặp) */
export const goalTasks = (goalId: string, tasks: Task[]) => tasks.filter((t) => t.goalId === goalId)

/** Phiên tập trung tính cho mục tiêu: gắn thẳng, hoặc qua việc / buổi học / không gian; chỉ từ lúc bắt đầu mục tiêu */
export function goalSessions(g: Goal, ctx: GoalContext): FocusSession[] {
  const taskIds = new Set(goalTasks(g.id, ctx.tasks).map((t) => t.id))
  return ctx.sessions.filter(
    (s) =>
      s.result === 'grown' &&
      s.end >= g.startAt &&
      (s.goalId === g.id ||
        (!!s.taskId && taskIds.has(s.taskId)) ||
        (!!g.eventId && s.eventId === g.eventId) ||
        (!!g.folderId && !!ctx.inSpace?.(s, g.folderId))),
  )
}

export const focusMinutesOf = (sessions: FocusSession[]) => sessions.reduce((n, s) => n + sessionMinutes(s), 0)

const fmtHours = (min: number) => {
  const h = min / 60
  return h >= 10 || Number.isInteger(h) ? String(Math.round(h)) : h.toFixed(1).replace('.', ',')
}

export function goalProgress(g: Goal, ctx: GoalContext): Progress {
  if (g.status === 'done') {
    const p = measured(g, ctx)
    return { ...p, value: 1 }
  }
  return measured(g, ctx)
}

function measured(g: Goal, ctx: GoalContext): Progress {
  switch (g.measure) {
    case 'milestones': {
      const ms = g.milestones ?? []
      const done = ms.filter((m) => m.done).length
      return { value: ms.length ? done / ms.length : 0, done, total: ms.length, label: ms.length ? `${done}/${ms.length} cột mốc` : 'Chưa có cột mốc' }
    }
    case 'tasks': {
      const ts = goalTasks(g.id, ctx.tasks)
      const done = ts.filter((t) => t.status === 'done').length
      return { value: ts.length ? done / ts.length : 0, done, total: ts.length, label: ts.length ? `${done}/${ts.length} việc` : 'Chưa có việc nào' }
    }
    case 'focus': {
      const min = focusMinutesOf(goalSessions(g, ctx))
      const target = Math.max(0, g.target ?? 0) * 60
      return { value: target ? Math.min(1, min / target) : 0, done: min, total: target, label: `${fmtHours(min)}/${fmtHours(target)} giờ` }
    }
    case 'count': {
      const cur = Math.max(0, g.current ?? 0)
      const target = Math.max(0, g.target ?? 0)
      return { value: target ? Math.min(1, cur / target) : 0, done: cur, total: target, label: `${cur}/${target}${g.unit ? ' ' + g.unit : ''}` }
    }
    default:
      return { value: null, done: 0, total: 0, label: '' }
  }
}

/* ---------- Nhịp: đang kịp hay chậm, mỗi ngày cần bao nhiêu ---------- */

export interface Pace {
  /** phần thời gian đã trôi (0..1) */
  elapsed: number
  state: 'ahead' | 'on' | 'behind'
  /** việc cần làm mỗi ngày để kịp: “40 phút tập trung/ngày”… (null = không tính được) */
  perDay: string | null
}

export function goalPace(g: Goal, p: Progress, target: Target | null, now: number): Pace | null {
  if (!target || g.status !== 'active') return null
  const span = target.at - g.startAt
  const elapsed = span > 0 ? Math.min(1, Math.max(0, (now - g.startAt) / span)) : 1
  if (p.value === null) return { elapsed, state: 'on', perDay: null }
  // vừa bắt đầu (dưới 10% thời gian) → chưa vội kết luận chậm
  const state = p.value >= elapsed + 0.1 ? 'ahead' : p.value < elapsed - 0.12 && elapsed > 0.1 ? 'behind' : 'on'
  // tính cả hôm nay là một ngày làm được
  const days = Math.max(1, daysLeft(target.at, now))
  const left = p.total - p.done
  let perDay: string | null = null
  if (left > 0 && daysLeft(target.at, now) >= 0) {
    if (g.measure === 'focus') {
      const m = Math.ceil(left / days)
      perDay = `${m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`} tập trung mỗi ngày`
    } else if (g.measure === 'count') {
      const n = left / days
      perDay = n >= 1 ? `${Math.ceil(n)} ${g.unit || 'đơn vị'} mỗi ngày` : `${Math.ceil(n * 7)} ${g.unit || 'đơn vị'} mỗi tuần`
    } else if (g.measure === 'tasks' || g.measure === 'milestones') {
      const what = g.measure === 'tasks' ? 'việc' : 'cột mốc'
      const n = left / days
      perDay = n >= 1 ? `${Math.ceil(n)} ${what} mỗi ngày` : `1 ${what} mỗi ${Math.max(1, Math.floor(1 / n))} ngày`
    }
  }
  return { elapsed, state, perDay }
}

/* ---------- Sắp xếp, lọc ---------- */

/** Đang theo đuổi: ghim trước, rồi ngày đích gần trước, không hạn xuống cuối */
export function sortGoals<T extends Goal>(goals: T[], targetOf: (g: T) => Target | null): T[] {
  return [...goals].sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1
    const ta = targetOf(a)?.at ?? Infinity
    const tb = targetOf(b)?.at ?? Infinity
    if (ta !== tb) return ta - tb
    return a.order - b.order
  })
}

/** Mốc nhắc đếm ngược: 30, 7, 3, 1 ngày trước và đúng ngày */
export const REMIND_DAYS = [30, 7, 3, 1, 0]

/** Mục tiêu cần nhắc hôm nay (mỗi mốc một lần — khoá `g:<id>:<ngày>`) */
export function goalReminders(goals: Goal[], events: StudyEvent[], now: number, fired: Record<string, number>) {
  const out: { key: string; g: Goal; days: number; target: Target }[] = []
  for (const g of goals) {
    if (g.status !== 'active') continue
    const t = goalTarget(g, events, now)
    if (!t) continue
    const days = daysLeft(t.at, now)
    if (!REMIND_DAYS.includes(days)) continue
    // ngày đích trước cả lúc tạo mục tiêu (đặt cho kỳ thi tuần sau) vẫn nhắc; mốc 30 ngày chỉ khi mục tiêu đã có trước đó
    if (days === 30 && now - g.createdAt < DAY) continue
    const key = `g:${g.id}:${dayKey(t.at)}:${days}`
    if (fired[key]) continue
    out.push({ key, g, days, target: t })
  }
  return out
}

/** Ngày đích mặc định khi tạo mới: 30 ngày nữa */
export const defaultDue = (now = Date.now()) => dayKey(addDays(now, 30))
