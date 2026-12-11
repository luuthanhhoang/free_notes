import type { FocusSession, StudyEvent, Task } from '@/lib/planner'
import { DAY, LIST_COLORS, occurrences, startOfDay, startOfWeek } from '@/lib/planner'
import { sessionMinutes } from '@/focus/minutes'

/* Môn học (hoặc dự án) — thuần, không đụng DB nên dễ test.
 *
 * Mô hình: một môn = một THƯ MỤC có đánh dấu. Dấu nằm trong bảng `items` (kind 'subject',
 * id cố định `subj-<folderId>` → hai máy cùng đánh dấu một thư mục không sinh hai môn).
 * Tên và biểu tượng môn chính là của thư mục; bản ghi chỉ giữ màu, mã môn, giảng viên, phòng
 * và danh sách việc riêng của môn.
 *
 * Thứ thuộc về môn (không cần trường mới trên dữ liệu cũ):
 *  - trang/sổ/PDF: nằm trong cây thư mục của môn
 *  - thẻ ghi nhớ: nằm trong các trang đó (bộ thẻ = thư mục môn)
 *  - việc: thuộc danh sách việc của môn, hoặc gắn trang thuộc môn
 *  - buổi học/thi: gắn trang thuộc môn (thêm từ trang môn thì gắn chính thư mục)
 *  - phiên tập trung: gắn trang thuộc môn, hoặc gắn việc/buổi học thuộc môn
 *  - ghi âm: gắn trang thuộc môn
 * Thư mục môn lồng trong thư mục môn khác → thứ bên trong thuộc môn gần nhất. */

export interface Subject {
  /** `subj-<folderId>` */
  id: string
  folderId: string
  color: string
  /** mã môn, vd "MATH101" */
  code?: string
  teacher?: string
  room?: string
  /** danh sách việc riêng của môn */
  listId?: string | null
  createdAt: number
}

export const subjectIdFor = (folderId: string) => `subj-${folderId}`

/** cùng bảng màu với danh sách việc và lịch → màu môn khớp ở mọi nơi */
export const SUBJECT_COLORS = LIST_COLORS

export interface PageLike {
  id: string
  parentId: string | null
  kind: string
  title: string
  trashed?: 0 | 1
  deleted?: 0 | 1
}

export interface Resolver {
  /** môn chứa trang (kể cả chính thư mục môn) */
  ofPage: (pageId: string | null | undefined) => Subject | null
  ofTask: (t: Pick<Task, 'listId' | 'pageId'> | null | undefined) => Subject | null
  ofEvent: (e: Pick<StudyEvent, 'pageId'> | null | undefined) => Subject | null
  ofFocus: (s: Pick<FocusSession, 'pageId' | 'taskId' | 'eventId'>) => Subject | null
  byId: Map<string, Subject>
}

/** Môn hợp lệ: thư mục còn sống, không trùng thư mục */
export function liveSubjects(subjects: Subject[], pages: PageLike[]): Subject[] {
  const live = new Map(pages.filter((p) => !p.deleted && !p.trashed).map((p) => [p.id, p]))
  const seen = new Set<string>()
  const out: Subject[] = []
  for (const s of subjects) {
    if (seen.has(s.folderId) || !live.has(s.folderId)) continue
    seen.add(s.folderId)
    out.push(s)
  }
  return out
}

export function resolver(subjects: Subject[], pages: PageLike[], tasks: Pick<Task, 'id' | 'listId' | 'pageId'>[] = [], events: Pick<StudyEvent, 'id' | 'pageId'>[] = []): Resolver {
  const byFolder = new Map(subjects.map((s) => [s.folderId, s]))
  const byList = new Map(subjects.filter((s) => s.listId).map((s) => [s.listId!, s]))
  const parent = new Map(pages.map((p) => [p.id, p.parentId]))
  const memo = new Map<string, Subject | null>()
  const ofPage = (id: string | null | undefined): Subject | null => {
    if (!id) return null
    if (memo.has(id)) return memo.get(id)!
    // đi ngược lên tới thư mục môn gần nhất; ghi nhớ cho cả đường đi → O(n) cho cả cây
    const path: string[] = []
    let cur: string | null | undefined = id
    let found: Subject | null = null
    const seen = new Set<string>()
    while (cur && !seen.has(cur)) {
      if (memo.has(cur)) {
        found = memo.get(cur)!
        break
      }
      seen.add(cur)
      path.push(cur)
      const s = byFolder.get(cur)
      if (s) {
        found = s
        break
      }
      cur = parent.get(cur)
    }
    for (const p of path) memo.set(p, found)
    return found
  }
  const ofTask = (t: Pick<Task, 'listId' | 'pageId'> | null | undefined) => (t ? (t.listId && byList.get(t.listId)) || ofPage(t.pageId) : null)
  const ofEvent = (e: Pick<StudyEvent, 'pageId'> | null | undefined) => (e ? ofPage(e.pageId) : null)
  const taskById = new Map(tasks.map((t) => [t.id, t]))
  const eventById = new Map(events.map((e) => [e.id, e]))
  const ofFocus = (s: Pick<FocusSession, 'pageId' | 'taskId' | 'eventId'>) =>
    ofPage(s.pageId) || (s.taskId ? ofTask(taskById.get(s.taskId)) : null) || (s.eventId ? ofEvent(eventById.get(s.eventId)) : null)
  return { ofPage, ofTask, ofEvent, ofFocus, byId: new Map(subjects.map((s) => [s.id, s])) }
}

/* ---------- Gom dữ liệu của một môn ---------- */

export interface SubjectData<P extends PageLike = PageLike, M extends { pageId?: string | null } = { pageId?: string | null }> {
  pages: P[]
  tasks: Task[]
  events: StudyEvent[]
  focus: FocusSession[]
  memos: M[]
}

export function gather<P extends PageLike, M extends { pageId?: string | null; trashedAt?: number | null }>(
  subject: Subject,
  r: Resolver,
  all: { pages: P[]; tasks: Task[]; events: StudyEvent[]; focus: FocusSession[]; memos: M[] },
): SubjectData<P, M> {
  const mine = (s: Subject | null) => s?.id === subject.id
  return {
    pages: all.pages.filter((p) => p.id !== subject.folderId && !p.trashed && !p.deleted && mine(r.ofPage(p.id))),
    tasks: all.tasks.filter((t) => mine(r.ofTask(t))),
    events: all.events.filter((e) => mine(r.ofEvent(e))),
    focus: all.focus.filter((f) => mine(r.ofFocus(f))),
    memos: all.memos.filter((m) => !m.trashedAt && mine(r.ofPage(m.pageId))),
  }
}

/* ---------- Lịch: buổi tới, kỳ thi ---------- */

export interface Occ {
  e: StudyEvent
  at: number
}

/** Các lần diễn ra trong [from, to), sắp theo giờ */
export function upcoming(events: StudyEvent[], from: number, to: number, filter?: (e: StudyEvent) => boolean): Occ[] {
  const out: Occ[] = []
  for (const e of events) if (!filter || filter(e)) for (const at of occurrences(e, from, to)) out.push({ e, at })
  return out.sort((a, b) => a.at - b.at)
}

/** Buổi học (không phải thi) đang diễn ra hoặc sắp tới gần nhất, trong 3 tuần tới */
export function nextClass(events: StudyEvent[], now: number): Occ | null {
  const list = upcoming(events, now - 6 * 3_600_000, now + 21 * DAY, (e) => e.type !== 'exam')
  return list.find((o) => o.at + o.e.minutes * 60_000 > now) ?? null
}

export interface ExamCountdown extends Occ {
  /** số ngày lịch còn lại (0 = hôm nay) */
  days: number
  /** chữ hiển thị: "Hôm nay", "Ngày mai", "Còn 5 ngày", "Còn 3 tuần" */
  label: string
  /** gấp: trong 7 ngày */
  urgent: boolean
}

export const daysBetween = (t: number, now: number) => Math.round((startOfDay(t).getTime() - startOfDay(now).getTime()) / DAY)

export function countdownLabel(days: number): string {
  if (days <= 0) return 'Hôm nay'
  if (days === 1) return 'Ngày mai'
  if (days < 14) return `Còn ${days} ngày`
  if (days < 60) return `Còn ${Math.round(days / 7)} tuần`
  return `Còn ${Math.round(days / 30)} tháng`
}

/** Các kỳ thi sắp tới (chưa kết thúc), trong một năm */
export function exams(events: StudyEvent[], now: number, limit = 5): ExamCountdown[] {
  return upcoming(events, now - DAY, now + 366 * DAY, (e) => e.type === 'exam')
    .filter((o) => o.at + o.e.minutes * 60_000 > now)
    .slice(0, limit)
    .map((o) => {
      const days = daysBetween(o.at, now)
      return { ...o, days, label: countdownLabel(days), urgent: days <= 7 }
    })
}

/* ---------- Thống kê ---------- */

/** Phút tập trung (phiên hoàn thành) trong [from, to) — như khu Tập trung: tính theo lúc kết thúc */
export function focusMinutes(sessions: FocusSession[], from: number, to: number): number {
  let m = 0
  for (const s of sessions) if (s.result === 'grown' && s.end >= from && s.end < to) m += sessionMinutes(s)
  return m
}

/** Phút tập trung từng ngày trong tuần chứa `now` (T2 → CN) */
export function weekBars(sessions: FocusSession[], now: number): { day: number; min: number }[] {
  const start = startOfWeek(now).getTime()
  const out = Array.from({ length: 7 }, (_, i) => ({ day: start + i * DAY, min: 0 }))
  for (const s of sessions) {
    if (s.result !== 'grown') continue
    const i = Math.round((startOfDay(s.end).getTime() - start) / DAY)
    if (i >= 0 && i < 7) out[i].min += sessionMinutes(s)
  }
  return out
}

export interface TaskStats {
  open: number
  done: number
  overdue: number
  dueToday: number
}

export function taskStats(tasks: Task[], today: string): TaskStats {
  const st: TaskStats = { open: 0, done: 0, overdue: 0, dueToday: 0 }
  for (const t of tasks) {
    if (t.repeatOf) continue
    if (t.status === 'done') st.done++
    else {
      st.open++
      if (t.due && t.due < today) st.overdue++
      else if (t.due === today) st.dueToday++
    }
  }
  return st
}

/** Việc chưa xong của môn, quan trọng nhất trước: quá hạn → hôm nay → có hạn gần → không hạn */
export function openTasks(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => t.status !== 'done' && !t.repeatOf)
    .sort((a, b) => {
      const da = a.due ?? '9999', db = b.due ?? '9999'
      return da < db ? -1 : da > db ? 1 : b.priority - a.priority || a.order - b.order
    })
}

/** Tóm tắt nhanh cho thanh bên / danh sách môn */
export interface SubjectSummary {
  openTasks: number
  overdue: number
  nextExam: ExamCountdown | null
  next: Occ | null
}

export function summarize(d: Pick<SubjectData, 'tasks' | 'events'>, now: number, today: string): SubjectSummary {
  const st = taskStats(d.tasks, today)
  return { openTasks: st.open, overdue: st.overdue, nextExam: exams(d.events, now, 1)[0] ?? null, next: nextClass(d.events, now) }
}

/** Chữ "trong x phút / lúc 14:00 thứ Năm" cho buổi học tới */
export function whenLabel(at: number, now: number): string {
  const d = daysBetween(at, now)
  const t = new Date(at)
  const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  if (at <= now) return 'Đang diễn ra'
  const mins = Math.round((at - now) / 60_000)
  if (d === 0) return mins < 60 ? `Sau ${mins} phút` : `Hôm nay ${hm}`
  if (d === 1) return `Mai ${hm}`
  const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][t.getDay()]
  return d < 7 ? `${wd} ${hm}` : `${wd} ${t.getDate()}/${t.getMonth() + 1} ${hm}`
}

/* ---------- Thư mục con thành không gian ---------- */

/** Thư mục cha còn sống của một trang (null nếu nằm ở gốc hoặc cha đã vào thùng rác) */
export function containerOf<P extends PageLike>(id: string, pages: readonly P[]): P | null {
  const me = pages.find((p) => p.id === id)
  if (!me?.parentId) return null
  const parent = pages.find((p) => p.id === me.parentId)
  return parent && !parent.trashed && !parent.deleted ? parent : null
}

/** Đánh dấu thư mục thành không gian: ở gốc → làm ngay; nằm trong thư mục khác → hỏi trước (chuyển ra ngoài hay giữ chỗ cũ) */
export type MakeSpacePlan<P extends PageLike = PageLike> = { nested: false } | { nested: true; parent: P }

export function makeSpacePlan<P extends PageLike>(folderId: string, pages: readonly P[]): MakeSpacePlan<P> {
  const parent = containerOf(folderId, pages)
  return parent ? { nested: true, parent } : { nested: false }
}
