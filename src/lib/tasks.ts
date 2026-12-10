import { addDays, dayKey, parseDay, WEEKDAYS, type Task, type TaskRepeat } from './planner'

/* Logic thuần cho Việc cần làm (không đụng DB/DOM) — lặp lại, việc con, sắp xếp, nhóm. */

/* ---------- Lặp lại ---------- */

/** Một bước của quy tắc lặp, tính từ ngày `k` (YYYY-MM-DD) */
export function stepRepeat(k: string, r: TaskRepeat): string {
  const n = Math.max(1, r.n ?? 1)
  const d = parseDay(k)
  if (r.every === 'day') return dayKey(addDays(d, n))
  if (r.every === 'weekday') {
    let x = addDays(d, 1)
    while (x.getDay() === 0 || x.getDay() === 6) x = addDays(x, 1)
    return dayKey(x)
  }
  if (r.every === 'week') {
    const days = r.days?.length ? [...r.days].sort((a, b) => a - b) : [d.getDay()]
    // còn thứ nào sau hôm nay trong cùng tuần (tuần tính từ T2) thì lấy, không thì sang tuần thứ n
    const wd = (d.getDay() + 6) % 7 // 0 = T2
    const mon = days.map((x) => (x + 6) % 7).sort((a, b) => a - b)
    const later = mon.find((x) => x > wd)
    if (later !== undefined) return dayKey(addDays(d, later - wd))
    return dayKey(addDays(d, 7 * n - wd + mon[0]))
  }
  if (r.every === 'month') {
    const day = d.getDate()
    const x = new Date(d.getFullYear(), d.getMonth() + n, 1)
    // 31/1 → 28/2 (ngày cuối tháng nếu tháng sau ngắn hơn)
    x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()))
    return dayKey(x)
  }
  const x = new Date(d.getFullYear() + n, d.getMonth(), 1)
  x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()))
  return dayKey(x)
}

/** Hạn kế tiếp sau khi hoàn thành: luôn sau hạn cũ, và sau hôm nay (bỏ qua các lần đã lỡ) */
export function nextDue(due: string, r: TaskRepeat, today: string): string {
  let k = stepRepeat(due, r)
  for (let i = 0; k <= today && i < 1000; i++) k = stepRepeat(k, r)
  return k
}

export function repeatLabel(r: TaskRepeat | null | undefined): string {
  if (!r) return ''
  const n = Math.max(1, r.n ?? 1)
  if (r.every === 'day') return n === 1 ? 'Hằng ngày' : `Mỗi ${n} ngày`
  if (r.every === 'weekday') return 'Ngày thường (T2–T6)'
  if (r.every === 'week') {
    const days = r.days?.length ? [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS[d]).join(', ') : ''
    return (n === 1 ? 'Hằng tuần' : `Mỗi ${n} tuần`) + (days ? ` · ${days}` : '')
  }
  if (r.every === 'month') return n === 1 ? 'Hằng tháng' : `Mỗi ${n} tháng`
  return n === 1 ? 'Hằng năm' : `Mỗi ${n} năm`
}

/**
 * Hoàn thành một việc.
 * - Việc thường: chỉ đổi trạng thái.
 * - Việc lặp có hạn: tạo một bản “đã xong” (để thống kê/lịch sử) và dời việc gốc sang lần sau, việc con reset.
 */
export function completeTask(t: Task, now: number): { patch: Partial<Task>; doneCopy?: Omit<Task, 'id'> } {
  if (!t.repeat || !t.due) return { patch: { status: 'done', doneAt: now } }
  const { id: _id, ...rest } = t
  return {
    patch: {
      due: nextDue(t.due, t.repeat, dayKey(now)),
      status: 'todo',
      doneAt: null,
      subtasks: t.subtasks?.map((s) => ({ ...s, done: false })),
    },
    doneCopy: { ...rest, status: 'done', doneAt: now, repeat: null, repeatOf: t.id, order: now },
  }
}

/* ---------- Việc con ---------- */

export function subtaskProgress(t: Pick<Task, 'subtasks'>): { done: number; total: number } {
  const s = t.subtasks ?? []
  return { done: s.filter((x) => x.done).length, total: s.length }
}

/* ---------- Thứ tự thủ công (số thực: chèn giữa hai việc không phải đánh số lại cả danh sách) ---------- */

export function orderBetween(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return Date.now()
  if (prev === undefined) return next! - 1024
  if (next === undefined) return prev + 1024
  return (prev + next) / 2
}

/**
 * Thứ tự mới cho việc `id` khi thả vào trước `beforeId` (null = cuối) trong danh sách `items` (đã sắp theo thứ tự hiển thị).
 * Trả về null nếu vị trí không đổi.
 */
export function orderForDrop(items: Pick<Task, 'id' | 'order'>[], id: string, beforeId: string | null): number | null {
  const rest = items.filter((t) => t.id !== id)
  const idx = beforeId ? rest.findIndex((t) => t.id === beforeId) : rest.length
  const at = idx < 0 ? rest.length : idx
  const curIdx = items.findIndex((t) => t.id === id)
  if (curIdx >= 0 && curIdx === at && items.length === rest.length + 1) return null
  return orderBetween(rest[at - 1]?.order, rest[at]?.order)
}

/* ---------- Sắp xếp & nhóm ---------- */

export function byDue(a: Task, b: Task) {
  if (a.status === 'done' !== (b.status === 'done')) return a.status === 'done' ? 1 : -1
  const da = a.due ? a.due + (a.dueTime ?? '99') : '9999'
  const db = b.due ? b.due + (b.dueTime ?? '99') : '9999'
  return da.localeCompare(db) || b.priority - a.priority || a.order - b.order
}

export const byOrder = (a: Task, b: Task) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || a.order - b.order

export interface Group {
  key: string
  label: string
  items: Task[]
  /** thả việc vào nhóm này thì đặt hạn = key */
  due?: string | null
  /** thả việc vào nhóm này thì gán các trường này (ưu tiên, danh sách, trạng thái…) */
  set?: Partial<Pick<Task, 'priority' | 'listId' | 'status' | 'dueTime'>>
  /** chấm màu ở tiêu đề cột (Bảng) */
  dot?: string
  /** dòng phụ dưới tiêu đề, vd “T7 12/12” */
  hint?: string
}

/** Nhóm theo ngày cho khung Sắp tới: luôn hiện đủ `days` ngày tới (để kéo thả vào), rồi “Sau đó” */
export function upcomingGroups(tasks: Task[], today: string, days: number, label: (k: string) => string): Group[] {
  const open = tasks.filter((t) => t.status !== 'done' && t.due)
  const out: Group[] = []
  const overdue = open.filter((t) => t.due! < today).sort(byDue)
  if (overdue.length) out.push({ key: 'overdue', label: 'Quá hạn', items: overdue })
  const last = dayKey(addDays(parseDay(today), days - 1))
  for (let i = 0; i < days; i++) {
    const k = dayKey(addDays(parseDay(today), i))
    out.push({ key: k, label: label(k), due: k, items: open.filter((t) => t.due === k).sort(byOrderInDay) })
  }
  const later = open.filter((t) => t.due! > last).sort(byDue)
  if (later.length) out.push({ key: 'later', label: 'Sau đó', items: later })
  return out
}

/** Trong cùng ngày: có giờ trước theo giờ, rồi theo thứ tự thủ công */
export const byOrderInDay = (a: Task, b: Task) =>
  (a.dueTime ? 0 : 1) - (b.dueTime ? 0 : 1) || (a.dueTime ?? '').localeCompare(b.dueTime ?? '') || a.order - b.order

/** Nhóm theo hạn (Tất cả / danh sách xếp theo hạn) */
export function dueGroups(tasks: Task[], today: string, label: (k: string) => string): Group[] {
  const m = new Map<string, Task[]>()
  for (const t of tasks) {
    const k = t.status === 'done' ? 'done' : !t.due ? 'none' : t.due < today ? 'overdue' : t.due
    m.set(k, [...(m.get(k) ?? []), t])
  }
  const rank = (k: string) => (k === 'overdue' ? '0' : k === 'none' ? 'z' : k === 'done' ? 'zz' : k)
  return [...m.entries()]
    .sort((a, b) => rank(a[0]).localeCompare(rank(b[0])))
    .map(([k, items]) => ({
      key: k,
      label: k === 'overdue' ? 'Quá hạn' : k === 'none' ? 'Chưa có hạn' : k === 'done' ? 'Vừa xong' : label(k),
      items: items.sort(k === 'none' ? byOrder : byDue),
      due: k === 'none' ? null : k === 'overdue' || k === 'done' ? undefined : k,
    }))
}

/** Tất cả nhãn đang dùng (việc chưa xong), nhiều việc nhất trước */
export function tagCounts(tasks: Task[]): { tag: string; count: number }[] {
  const m = new Map<string, { tag: string; count: number }>()
  for (const t of tasks) {
    if (t.status === 'done') continue
    for (const tag of t.tags ?? []) {
      const k = tag.toLowerCase()
      const cur = m.get(k) ?? { tag, count: 0 }
      cur.count++
      m.set(k, cur)
    }
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** Tìm trong tên, ghi chú, nhãn, việc con — không phân biệt dấu */
export function matchTask(t: Task, q: string): boolean {
  const n = fold(q.trim())
  if (!n) return true
  const hay = fold([t.title, t.notes ?? '', ...(t.tags ?? []).map((x) => '#' + x), ...(t.subtasks ?? []).map((s) => s.title)].join(' '))
  return n.split(/\s+/).every((w) => hay.includes(w))
}

export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')

/* ---------- Nhóm theo từng khung xem ---------- */

/** Hôm nay: Quá hạn → Theo giờ → Không giờ */
export function todayGroups(tasks: Task[], today: string): Group[] {
  const open = tasks.filter((t) => t.status !== 'done' && t.due)
  const out: Group[] = []
  const overdue = open.filter((t) => t.due! < today).sort(byDue)
  if (overdue.length) out.push({ key: 'overdue', label: 'Quá hạn', items: overdue })
  const todays = open.filter((t) => t.due === today)
  out.push({ key: 'timed', label: 'Theo giờ', due: today, items: todays.filter((t) => t.dueTime).sort(byOrderInDay) })
  out.push({ key: 'anytime', label: 'Không giờ', due: today, set: { dueTime: null }, items: todays.filter((t) => !t.dueTime).sort(byOrder) })
  return out
}

/** Số phiên Tập trung (25′) ước tính cho một việc */
export const taskSessions = (t: Pick<Task, 'estimate' | 'minutes'>) => t.estimate || (t.minutes ? Math.max(1, Math.round(t.minutes / 25)) : 1)

/** Tóm tắt Hôm nay: bao nhiêu việc, bao nhiêu có giờ, ước tính bao nhiêu phiên */
export function todaySummary(tasks: Task[], today: string) {
  const open = tasks.filter((t) => t.status !== 'done' && t.due && t.due <= today)
  const done = tasks.filter((t) => t.status === 'done' && t.doneAt && dayKey(t.doneAt) === today).length
  return {
    open: open.length,
    overdue: open.filter((t) => t.due! < today).length,
    timed: open.filter((t) => t.due === today && t.dueTime).length,
    sessions: open.reduce((n, t) => n + taskSessions(t), 0),
    done,
  }
}

export const PRIORITY_GROUPS = [
  { p: 3, label: 'Cao', dot: 'bg-red-500' },
  { p: 2, label: 'Vừa', dot: 'bg-amber-500' },
  { p: 1, label: 'Thấp', dot: 'bg-sky-500' },
  { p: 0, label: 'Chưa đặt', dot: 'bg-muted-foreground/40' },
] as const

/** Quan trọng: nhóm theo độ ưu tiên (bỏ “Chưa đặt” trừ khi `withNone`) */
export function priorityGroups(tasks: Task[], withNone = false): Group[] {
  const open = tasks.filter((t) => t.status !== 'done')
  return PRIORITY_GROUPS.filter((g) => withNone || g.p > 0).map((g) => ({
    key: `p${g.p}`,
    label: g.p ? `Ưu tiên ${g.label.toLowerCase()}` : g.label,
    dot: g.dot,
    set: { priority: g.p },
    items: open.filter((t) => (t.priority ?? 0) === g.p).sort(byDue),
  }))
}

/** Hộp thư: việc chưa được sắp xếp — chưa có ngày và chưa vào danh sách nào */
export const isInbox = (t: Task) => t.status !== 'done' && !t.due && !t.listId && !t.repeatOf

/** Tất cả: nhóm theo danh sách (Hộp thư/không danh sách trước), trong nhóm xếp theo hạn */
export function listGroups(tasks: Task[], lists: { id: string; name: string; color: string }[]): Group[] {
  const open = tasks.filter((t) => t.status !== 'done')
  const known = new Set(lists.map((l) => l.id))
  const out: Group[] = [{ key: 'list:none', label: 'Không danh sách', set: { listId: null }, items: open.filter((t) => !t.listId || !known.has(t.listId)).sort(byDue) }]
  for (const l of lists) out.push({ key: `list:${l.id}`, label: l.name, dot: l.color, set: { listId: l.id }, items: open.filter((t) => t.listId === l.id).sort(byDue) })
  return out
}

/** Bảng theo trạng thái — dùng cho một danh sách cụ thể hoặc một nhãn */
export const STATUS_COLS = [
  { id: 'todo', label: 'Cần làm', dot: 'bg-muted-foreground/50' },
  { id: 'doing', label: 'Đang làm', dot: 'bg-emerald-500' },
  { id: 'done', label: 'Xong', dot: 'bg-ink' },
] as const

/** Bản vá khi thả việc vào nhóm `g` — null nếu không đổi gì */
export function dropPatch(t: Task, g: Group): Partial<Task> | null {
  const p: Partial<Task> = {}
  if (g.due !== undefined && g.due !== (t.due ?? null)) {
    p.due = g.due
    if (!g.due) p.dueTime = null
  }
  for (const [k, v] of Object.entries(g.set ?? {}) as [keyof Task, unknown][]) {
    if ((t[k] ?? null) !== v) (p as Record<string, unknown>)[k] = v
  }
  if (p.status) p.doneAt = p.status === 'done' ? (t.doneAt ?? Date.now()) : null
  return Object.keys(p).length ? p : null
}
