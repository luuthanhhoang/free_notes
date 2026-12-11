import { useLiveQuery } from 'dexie-react-hooks'
import { nanoid } from 'nanoid'
import { db, type ItemKind } from '@/db'

/* Dữ liệu học tập: việc cần làm, danh sách việc, lịch học, phiên tập trung.
 * Lưu trong bảng `items` (đồng bộ như trang). Xoá = đánh dấu deleted để thiết bị khác cũng xoá. */

export type Priority = 0 | 1 | 2 | 3
export type TaskStatus = 'todo' | 'doing' | 'done'

export interface Task {
  id: string
  title: string
  notes?: string
  status: TaskStatus
  /** ngày hạn dạng YYYY-MM-DD (theo giờ máy) */
  due?: string | null
  /** giờ hạn HH:mm — có thì nhắc đúng giờ */
  dueTime?: string | null
  priority: Priority
  listId?: string | null
  tags?: string[]
  /** trang ghi chú liên quan */
  pageId?: string | null
  /** số phiên tập trung dự kiến */
  estimate?: number
  order: number
  createdAt: number
  doneAt?: number | null
  /** phút nhắc trước hạn (khi có dueTime) */
  remind?: number | null
  /** việc con (checklist) */
  subtasks?: Subtask[]
  /** lặp lại: hoàn thành thì nhảy hạn sang lần sau */
  repeat?: TaskRepeat | null
  /** thời lượng dự kiến (phút) — dùng khi xếp vào lịch */
  minutes?: number | null
  /** bản ghi "đã xong" của một lần trong chuỗi lặp → id việc gốc */
  repeatOf?: string | null
  /** mục tiêu mà việc này góp vào */
  goalId?: string | null
}

export interface Subtask {
  id: string
  title: string
  done: boolean
}

export interface TaskRepeat {
  every: 'day' | 'weekday' | 'week' | 'month' | 'year'
  /** mỗi n đơn vị (mặc định 1) */
  n?: number
  /** every = week: các thứ (0 = CN) */
  days?: number[]
}

export interface TaskList {
  id: string
  name: string
  color: string
  order: number
}

export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly'
export interface StudyEvent {
  id: string
  title: string
  /** bắt đầu (ms) của lần đầu tiên */
  start: number
  /** độ dài (phút) */
  minutes: number
  repeat: Repeat
  /** weekly: các thứ trong tuần (0 = CN) */
  days?: number[]
  /** lặp tới ngày (ms), không có = mãi mãi */
  until?: number | null
  /** nhắc trước (phút); null = không nhắc */
  remind: number | null
  color: string
  pageId?: string | null
  notes?: string
  /** các lần đã bỏ (ms bắt đầu) */
  skip?: number[]
  /** loại: buổi học (mặc định), thi, tự học */
  type?: EventType
  /** phòng học / địa điểm */
  place?: string
}

export type EventType = 'class' | 'exam' | 'study'

export interface FocusSession {
  id: string
  start: number
  end: number
  /** thời lượng dự định (ms); 0 = bấm giờ tự do */
  planned: number
  /** grown = hoàn thành, withered = bỏ dở */
  result: 'grown' | 'withered'
  plant: PlantKind
  label?: string
  taskId?: string | null
  pageId?: string | null
  /** buổi học (lịch) đã bắt đầu phiên này */
  eventId?: string | null
  /** thời gian tập trung thật (ms), đã trừ lúc tạm dừng — phiên cũ không có */
  focused?: number
  /** ghi chú sau phiên: đã làm được gì */
  note?: string
  /** mục tiêu mà phiên này dành cho */
  goalId?: string | null
}

export type PlantKind = 'sprout' | 'tulip' | 'bamboo' | 'pine' | 'sakura' | 'cactus' | 'sunflower' | 'maple' | 'lavender' | 'bonsai'

type DataOf<K extends ItemKind> = K extends 'task' ? Task : K extends 'tasklist' ? TaskList : K extends 'event' ? StudyEvent : FocusSession

/* ---------- Đọc / ghi ---------- */

export function useItems<K extends ItemKind>(kind: K): DataOf<K>[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.items.where('kind').equals(kind).toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as object), id: r.id }) as DataOf<K>),
    [kind],
  )
}

export async function getItems<K extends ItemKind>(kind: K): Promise<DataOf<K>[]> {
  return (await db.items.where('kind').equals(kind).toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as object), id: r.id }) as DataOf<K>)
}

export async function putItem<K extends ItemKind>(kind: K, value: Omit<DataOf<K>, 'id'> & { id?: string }): Promise<string> {
  const id = value.id ?? nanoid(12)
  const { id: _omit, ...data } = value as { id?: string } & Record<string, unknown>
  await db.items.put({ id, kind, data, deleted: 0 })
  return id
}

export async function patchItem<K extends ItemKind>(kind: K, id: string, patch: Partial<DataOf<K>>) {
  const cur = await db.items.get(id)
  if (!cur || cur.deleted) return
  await db.items.update(id, { data: { ...cur.data, ...(patch as Record<string, unknown>) } })
}

export async function removeItem(id: string) {
  await db.items.update(id, { deleted: 1, data: {} })
}

/** Khôi phục bản ghi vừa xoá (nút Hoàn tác) */
export async function restoreItem<K extends ItemKind>(kind: K, value: DataOf<K>) {
  const { id, ...data } = value as unknown as { id: string } & Record<string, unknown>
  await db.items.put({ id, kind, data, deleted: 0 })
}

/* ---------- Ngày giờ ---------- */

export const DAY = 86_400_000
export const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date | number) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}
export const todayKey = () => dayKey(Date.now())
export const parseDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const startOfDay = (d: Date | number) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
export const addDays = (d: Date | number, n: number) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
/** Thứ Hai đầu tuần */
export const startOfWeek = (d: Date | number) => {
  const x = startOfDay(d)
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}
export const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Nhãn ngày thân thiện: Hôm nay, Mai, Hôm qua, T3 12/12 */
export function dayLabel(k: string) {
  const t = todayKey()
  if (k === t) return 'Hôm nay'
  if (k === dayKey(addDays(Date.now(), 1))) return 'Ngày mai'
  if (k === dayKey(addDays(Date.now(), -1))) return 'Hôm qua'
  const d = parseDay(k)
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}${d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : ''}`
}

/** Nhãn ngày đặt giữa câu: “hôm nay”, “ngày mai”, “T7 12/12” */
export function dayPhrase(k: string) {
  const l = dayLabel(k)
  return /^(Hôm|Ngày)/.test(l) ? l.toLowerCase() : l
}

/** Các lần diễn ra của một lịch trong khoảng [from, to) */
export function occurrences(e: StudyEvent, from: number, to: number): number[] {
  const out: number[] = []
  const first = new Date(e.start)
  const end = Math.min(to, e.until ? e.until + DAY : Infinity)
  if (e.repeat === 'none') {
    if (e.start + e.minutes * 60_000 > from && e.start < to) out.push(e.start)
    return out
  }
  // Đi từng ngày từ max(from, start) — đủ nhanh cho khoảng vài tuần
  let d = startOfDay(Math.max(from - DAY, e.start))
  while (d.getTime() < end) {
    const at = new Date(d)
    at.setHours(first.getHours(), first.getMinutes(), 0, 0)
    const t = at.getTime()
    const wd = at.getDay()
    const ok =
      e.repeat === 'daily' ||
      (e.repeat === 'weekdays' && wd >= 1 && wd <= 5) ||
      (e.repeat === 'weekly' && (e.days?.length ? e.days.includes(wd) : wd === first.getDay()))
    if (ok && t >= e.start && t + e.minutes * 60_000 > from && t < to && !e.skip?.includes(t)) out.push(t)
    d = addDays(d, 1)
  }
  return out
}

/* ---------- Gõ nhanh việc: "Ôn chương 3 mai 9h #Toán !1" ---------- */

const DAY_WORDS: [RegExp, () => Date][] = [
  [/\b(hôm nay|hom nay|today)\b/i, () => new Date()],
  [/\b(ngày mai|ngay mai|mai|tomorrow)\b/i, () => addDays(Date.now(), 1)],
  [/\b(ngày kia|ngay kia|mốt|mot)\b/i, () => addDays(Date.now(), 2)],
  [/\b(tuần sau|tuan sau)\b/i, () => addDays(startOfWeek(Date.now()), 7)],
]
const WD_WORDS: Record<string, number> = { cn: 0, 'chủ nhật': 0, 't2': 1, 'thứ 2': 1, 'thứ hai': 1, 't3': 2, 'thứ 3': 2, 'thứ ba': 2, 't4': 3, 'thứ 4': 3, 'thứ tư': 3, 't5': 4, 'thứ 5': 4, 'thứ năm': 4, 't6': 5, 'thứ 6': 5, 'thứ sáu': 5, 't7': 6, 'thứ 7': 6, 'thứ bảy': 6 }

export interface QuickParse {
  title: string
  due?: string
  dueTime?: string
  priority?: Priority
  tags: string[]
  listName?: string
  repeat?: TaskRepeat
  minutes?: number
}

/** Đổi giờ + buổi sang 0–23. Giờ trần 1–6 coi là chiều (sinh viên hiếm hẹn 1–6h sáng). */
export function to24(h: number, part?: string): number | null {
  if (h > 23) return null
  if (!part) return h >= 1 && h <= 6 ? h + 12 : h
  if (h > 12) return part === 'chiều' || part === 'tối' || part === 'pm' || part === 'trưa' ? h : null
  switch (part) {
    case 'am':
      return h === 12 ? 0 : h
    case 'sáng':
      return h === 12 ? 12 : h
    case 'trưa':
      return h >= 10 ? h : h + 12
    case 'chiều':
    case 'pm':
      return h === 12 ? 12 : h + 12
    case 'tối':
      return h === 12 ? 0 : h < 4 ? h : h + 12
    case 'đêm':
      return h === 12 ? 0 : h >= 8 ? h + 12 : h
  }
  return h
}

const WD_RE = '(chủ nhật|thứ (?:2|3|4|5|6|7|hai|ba|tư|năm|sáu|bảy)|cn|t[2-7])'

export function parseQuick(input: string): QuickParse {
  let s = ` ${input} `
  const tags: string[] = []
  let priority: Priority | undefined
  let due: string | undefined
  let dueTime: string | undefined
  let listName: string | undefined
  let repeat: TaskRepeat | undefined
  let minutes: number | undefined

  // lặp lại: "hằng ngày", "mỗi tuần", "mỗi T2 T5", "ngày thường", "hằng tháng"
  const reps: [RegExp, () => TaskRepeat][] = [
    [/\s(?:hằng|hàng|mỗi) ngày thường(?=\s)|\sngày thường(?=\s)/i, () => ({ every: 'weekday' })],
    [/\s(?:hằng|hàng|mỗi) ngày(?=\s)|\sdaily(?=\s)/i, () => ({ every: 'day' })],
    [/\s(?:hằng|hàng|mỗi) tuần(?=\s)|\sweekly(?=\s)/i, () => ({ every: 'week' })],
    [/\s(?:hằng|hàng|mỗi) tháng(?=\s)|\smonthly(?=\s)/i, () => ({ every: 'month' })],
    [/\s(?:hằng|hàng|mỗi) năm(?=\s)/i, () => ({ every: 'year' })],
  ]
  for (const [re, fn] of reps) {
    if (re.test(s)) {
      repeat = fn()
      s = s.replace(re, ' ')
      break
    }
  }
  if (!repeat) {
    const m = s.match(new RegExp(`\\s(?:mỗi|hằng|hàng)((?:\\s+${WD_RE})+)(?=\\s)`, 'i'))
    if (m) {
      const days = [...m[1].matchAll(new RegExp(WD_RE, 'gi'))].map((x) => WD_WORDS[x[1].toLowerCase()]).filter((x) => x !== undefined)
      if (days.length) {
        repeat = { every: 'week', days: [...new Set(days)].sort() }
        s = s.replace(m[0], ' ')
      }
    }
  }
  // thời lượng: 30p, 45 phút, 1 tiếng
  s = s.replace(/\s(\d{1,3})\s?(p|ph|phút|phut|tiếng|tieng)(?=\s)/i, (_, n, u) => {
    minutes = /^t/i.test(u) ? Number(n) * 60 : Number(n)
    return ' '
  })

  s = s.replace(/\s!([123])(?=\s)/, (_, p) => {
    priority = (4 - Number(p)) as Priority // !1 = quan trọng nhất
    return ' '
  })
  s = s.replace(/\s@([\p{L}\p{N}_-]+)(?=\s)/u, (_, n) => {
    listName = n
    return ' '
  })
  s = s.replace(/\s#([\p{L}\p{N}_-]+)(?=\s)/gu, (_, t) => {
    tags.push(t)
    return ' '
  })
  // giờ: 9h, 9h30, 21:15, 1h chiều, 3 giờ 30 chiều, 8pm, 8:30 am
  const tm =
    s.match(/\s(?:lúc\s+)?(\d{1,2})(?:h|:|g|\s?giờ\s?)(\d{2})?(?:\s*(sáng|trưa|chiều|tối|đêm|am|pm))?(?=\s)/i) ??
    s.match(/\s(?:lúc\s+)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?=\s)/i)
  if (tm) {
    const hh = to24(Number(tm[1]), tm[3]?.toLowerCase())
    const mm = Number(tm[2] ?? 0)
    if (hh !== null && mm < 60) {
      dueTime = `${pad(hh)}:${pad(mm)}`
      s = s.replace(tm[0], ' ')
    }
  }
  for (const [re, fn] of DAY_WORDS) {
    if (re.test(s)) {
      due = dayKey(fn())
      s = s.replace(re, ' ')
      break
    }
  }
  if (!due) {
    const m = s.match(/\s(chủ nhật|thứ (?:2|3|4|5|6|7|hai|ba|tư|năm|sáu|bảy)|cn|t[2-7])(?=\s)/i)
    if (m) {
      const wd = WD_WORDS[m[1].toLowerCase()]
      if (wd !== undefined) {
        const now = new Date()
        let diff = (wd - now.getDay() + 7) % 7
        if (diff === 0) diff = 7
        due = dayKey(addDays(now, diff))
        s = s.replace(m[0], ' ')
      }
    }
  }
  if (!due) {
    // 12/12 hoặc 12/12/2027
    const m = s.match(/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?=\s)/)
    if (m) {
      const now = new Date()
      let y = m[3] ? Number(m[3]) : now.getFullYear()
      const d = new Date(y, Number(m[2]) - 1, Number(m[1]))
      if (!m[3] && d.getTime() < startOfDay(now).getTime()) d.setFullYear(++y)
      due = dayKey(d)
      s = s.replace(m[0], ' ')
    }
  }
  if (dueTime && !due) due = todayKey()
  if (repeat && !due) due = firstRepeatDay(repeat, todayKey())
  const out: QuickParse = { title: s.replace(/\s+/g, ' ').trim(), due, dueTime, priority, tags, listName }
  if (repeat) out.repeat = repeat
  if (minutes) out.minutes = minutes
  return out
}

/** Ngày đầu tiên (kể cả hôm nay) khớp quy tắc lặp */
export function firstRepeatDay(r: TaskRepeat, from: string): string {
  let d = parseDay(from)
  for (let i = 0; i < 8; i++) {
    const wd = d.getDay()
    if (r.every === 'weekday' ? wd >= 1 && wd <= 5 : r.every === 'week' && r.days?.length ? r.days.includes(wd) : true) return dayKey(d)
    d = addDays(d, 1)
  }
  return from
}

export const LIST_COLORS = ['#7c5cff', '#2f80ed', '#16a34a', '#f59e0b', '#ef4444', '#ec4899', '#0ea5e9', '#64748b']
export const PRIORITY: Record<Priority, { label: string; cls: string; dot: string }> = {
  3: { label: 'Cao', cls: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' },
  2: { label: 'Vừa', cls: 'text-amber-700 dark:text-amber-400', dot: 'bg-amber-500' },
  1: { label: 'Thấp', cls: 'text-sky-700 dark:text-sky-400', dot: 'bg-sky-500' },
  0: { label: 'Không', cls: 'text-muted-foreground', dot: 'bg-muted-foreground/40' },
}
