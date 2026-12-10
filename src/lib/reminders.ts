import { dayKey, occurrences, parseDay, type StudyEvent, type Task } from './planner'

/* Chọn những gì cần nhắc tại thời điểm `now` — logic thuần, Reminders.tsx lo phần hiển thị.
 * - Lịch học: nhắc trước `remind` phút.
 * - Việc có giờ: mặc định nhắc đúng giờ; `remind` > 0 thì nhắc trước; `remind` = -1 là tắt nhắc.
 * - Việc quá hạn: gom thành một lời nhắc nhẹ, mỗi việc nhiều nhất một lần mỗi ngày. */

/** Mở Mực trễ tối đa chừng này sau giờ nhắc vẫn được nhắc bù đúng giờ */
export const LATE = 15 * 60_000
/** Giá trị `remind` nghĩa là “Không nhắc” với việc */
export const REMIND_OFF = -1

export interface EventHit {
  key: string
  e: StudyEvent
  at: number
}
export interface TaskHit {
  key: string
  t: Task
  at: number
  /** nhắc trước bao nhiêu phút (0 = đúng giờ) */
  before: number
}
export interface Picked {
  events: EventHit[]
  tasks: TaskHit[]
  /** việc quá hạn chưa được nhắc hôm nay */
  overdue: Task[]
  overdueKeys: string[]
}

/** Thời điểm hạn của việc (ms) — việc không giờ thì hạn là cuối ngày */
export function taskDueAt(t: Pick<Task, 'due' | 'dueTime'>): number | null {
  if (!t.due) return null
  const d = parseDay(t.due)
  if (!t.dueTime) {
    d.setHours(23, 59, 59, 999)
    return d.getTime()
  }
  const [h, m] = t.dueTime.split(':').map(Number)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

export const taskRemindBefore = (t: Pick<Task, 'remind'>) => (t.remind === REMIND_OFF ? null : Math.max(0, t.remind ?? 0))

export function pickReminders(events: StudyEvent[], tasks: Task[], now: number, fired: Record<string, number>): Picked {
  const out: Picked = { events: [], tasks: [], overdue: [], overdueKeys: [] }
  const inWindow = (at: number) => now >= at && now - at <= LATE

  for (const e of events) {
    if (e.remind === null || e.remind === undefined) continue
    for (const at of occurrences(e, now - LATE - e.remind * 60_000 - 3_600_000, now + e.remind * 60_000 + 3_600_000)) {
      const key = `e:${e.id}:${at}`
      if (!fired[key] && inWindow(at - e.remind * 60_000)) out.events.push({ key, e, at })
    }
  }

  const today = dayKey(now)
  for (const t of tasks) {
    if (t.status === 'done' || t.repeatOf) continue
    const at = taskDueAt(t)
    if (at === null) continue
    const before = taskRemindBefore(t)
    if (t.dueTime && before !== null) {
      // nhắc trước (nếu có) và luôn nhắc lúc đến hạn
      for (const b of before > 0 ? [before, 0] : [0]) {
        const key = `t:${t.id}:${at}:${b}`
        if (!fired[key] && inWindow(at - b * 60_000)) {
          out.tasks.push({ key, t, at, before: b })
          break
        }
      }
    }
    // Quá hạn: có giờ thì quá giờ hơn LATE (đã lỡ lời nhắc đúng giờ); không giờ thì từ hôm sau
    const overdue = t.dueTime ? now - at > LATE : t.due! < today
    // đã nhắc đúng giờ hôm nay rồi thì thôi, tránh nhắc hai lần
    const remindedToday = !!fired[`t:${t.id}:${at}:0`] && dayKey(at) === today
    if (overdue && before !== null && !remindedToday) {
      const key = `o:${today}:${t.id}`
      if (!fired[key]) {
        out.overdue.push(t)
        out.overdueKeys.push(key)
      }
    }
  }
  return out
}

/** Nội dung lời nhắc việc quá hạn: một dòng, không dồn nhiều thông báo */
export function overdueText(list: Pick<Task, 'title'>[]): { title: string; body: string } {
  if (list.length === 1) return { title: `Quá hạn: ${list[0].title}`, body: 'Dời sang hôm nay hoặc đánh dấu xong nhé.' }
  const names = list.slice(0, 2).map((t) => t.title).join(', ')
  return { title: `${list.length} việc đã quá hạn`, body: list.length > 2 ? `${names} và ${list.length - 2} việc khác` : names }
}
