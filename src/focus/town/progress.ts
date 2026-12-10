import { addDays, dayKey, startOfDay, startOfWeek, type FocusSession, type Task } from '@/lib/planner'
import { focusedMinutes, type BuildingKind, type Unlocked } from './model'

/* Điểm kinh nghiệm, cấp, nhiệm vụ và phần thưởng — tính lại hoàn toàn từ dữ liệu sẵn có:
 * phiên tập trung (đồng bộ), việc đã xong (đồng bộ), nhật ký ôn thẻ (trên máy).
 * Không phạt: phiên bỏ dở chỉ không có điểm, nghỉ vài ngày không mất gì. */

export interface Activity {
  focus: FocusSession[]
  tasks: Task[]
  /** thời điểm từng lượt ôn thẻ */
  reviews: number[]
}

export const XP = {
  /** mỗi phiên hoàn thành */
  session: 10,
  /** mỗi phút tập trung */
  minute: 1,
  task: 15,
  review: 1,
  /** trần điểm ôn thẻ mỗi ngày (tránh bấm cho có) */
  reviewCapPerDay: 150,
}

/* ---------- Cấp ---------- */

/** Tổng điểm cần để đạt cấp L (cấp 1 = 0 điểm; mỗi cấp sau cần thêm 100·(L−1)) */
export const xpToReach = (level: number) => (level <= 1 ? 0 : 50 * level * (level - 1))

export function levelOf(xp: number) {
  const level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * Math.max(0, xp)) / 100)) / 2))
  const base = xpToReach(level)
  const next = xpToReach(level + 1)
  return { level, xp, into: xp - base, need: next - base, progress: (xp - base) / (next - base) }
}

const TITLES: [number, string][] = [
  [1, 'Xóm nhỏ'],
  [3, 'Làng ven sông'],
  [5, 'Thị trấn'],
  [8, 'Thị xã'],
  [12, 'Thành phố'],
  [18, 'Đô thị sách'],
]
export const titleOf = (level: number) => TITLES.filter(([l]) => level >= l).pop()![1]

/* ---------- Phần thưởng mở khoá theo cấp ---------- */

export type Decor = 'tree' | 'lamp' | 'bench' | 'flowerbed' | 'fountain' | 'lantern' | 'statue'
export type Special = 'lanterns' | 'blossom'

export interface Reward {
  level: number
  kind: 'building' | 'decor' | 'season'
  id: BuildingKind | Decor | Special
  name: string
}

export const REWARDS: Reward[] = [
  { level: 1, kind: 'decor', id: 'tree', name: 'Cây xanh trong công viên' },
  { level: 2, kind: 'decor', id: 'lamp', name: 'Đèn đường' },
  { level: 2, kind: 'building', id: 'cafe', name: 'Quán nước' },
  { level: 3, kind: 'decor', id: 'bench', name: 'Ghế đá' },
  { level: 3, kind: 'building', id: 'bookshop', name: 'Hiệu sách' },
  { level: 4, kind: 'building', id: 'clocktower', name: 'Tháp đồng hồ' },
  { level: 4, kind: 'decor', id: 'flowerbed', name: 'Bồn hoa' },
  { level: 5, kind: 'decor', id: 'fountain', name: 'Đài phun nước' },
  { level: 5, kind: 'building', id: 'station', name: 'Nhà ga' },
  { level: 6, kind: 'building', id: 'observatory', name: 'Đài thiên văn' },
  { level: 7, kind: 'season', id: 'lanterns', name: 'Đêm đèn lồng (dây đèn trên phố)' },
  { level: 9, kind: 'season', id: 'blossom', name: 'Mùa hoa (công viên nở hoa quanh năm)' },
  { level: 10, kind: 'decor', id: 'statue', name: 'Tượng đài lọ mực' },
]

/** Công trình đã mở ở cấp này? (kiểu không có trong danh sách thưởng thì luôn mở) */
export const unlockedAtLevel =
  (level: number): Unlocked =>
  (k) => {
    const r = REWARDS.find((x) => x.kind === 'building' && x.id === k)
    return !r || level >= r.level
  }
export const hasReward = (level: number, id: Reward['id']) => {
  const r = REWARDS.find((x) => x.id === id)
  return !!r && level >= r.level
}

/* ---------- Nhiệm vụ ---------- */

interface Bucket {
  sessions: number
  minutes: number
  tasks: number
  reviews: number
  days: Set<string>
  /** phiên ≥ 85 phút */
  deep: number
  /** chuỗi ngày tính tới sự kiện mới nhất */
  streak: number
}
const emptyBucket = (): Bucket => ({ sessions: 0, minutes: 0, tasks: 0, reviews: 0, days: new Set(), deep: 0, streak: 0 })

export interface Quest {
  id: string
  period: 'day' | 'week'
  title: string
  target: number
  xp: number
  value: (b: Bucket) => number
  unit?: string
}

export const QUESTS: Quest[] = [
  { id: 'd-sessions', period: 'day', title: 'Hoàn thành 3 phiên tập trung', target: 3, xp: 30, value: (b) => b.sessions, unit: 'phiên' },
  { id: 'd-minutes', period: 'day', title: 'Tập trung 60 phút', target: 60, xp: 20, value: (b) => b.minutes, unit: 'phút' },
  { id: 'd-tasks', period: 'day', title: 'Xong 2 việc', target: 2, xp: 20, value: (b) => b.tasks, unit: 'việc' },
  { id: 'd-review', period: 'day', title: 'Ôn 30 thẻ', target: 30, xp: 20, value: (b) => b.reviews, unit: 'thẻ' },
  { id: 'w-streak', period: 'week', title: 'Giữ chuỗi 7 ngày', target: 7, xp: 80, value: (b) => b.streak, unit: 'ngày' },
  { id: 'w-tasks', period: 'week', title: 'Xong 5 việc', target: 5, xp: 50, value: (b) => b.tasks, unit: 'việc' },
  { id: 'w-review', period: 'week', title: 'Ôn 100 thẻ', target: 100, xp: 60, value: (b) => b.reviews, unit: 'thẻ' },
  { id: 'w-deep', period: 'week', title: 'Một phiên dài từ 90 phút', target: 1, xp: 50, value: (b) => b.deep, unit: 'phiên' },
]

/* ---------- Dòng thời gian điểm ---------- */

type Ev = { t: number; kind: 'focus'; min: number } | { t: number; kind: 'task' } | { t: number; kind: 'review' }

export interface XpEntry {
  t: number
  xp: number
  reason: 'focus' | 'task' | 'review' | 'quest'
  quest?: string
}

function events(a: Activity): Ev[] {
  const out: Ev[] = []
  for (const s of a.focus) if (s.result === 'grown') out.push({ t: s.end, kind: 'focus', min: focusedMinutes(s) })
  for (const t of a.tasks) if (t.status === 'done' && t.doneAt) out.push({ t: t.doneAt, kind: 'task' })
  for (const t of a.reviews) out.push({ t, kind: 'review' })
  return out.sort((x, y) => x.t - y.t)
}

/** Chuỗi ngày liên tiếp kết thúc ở ngày `k`, trong tập ngày đã có tập trung */
function runEnding(days: Set<string>, t: number) {
  let n = 0
  let d = new Date(t)
  while (days.has(dayKey(d))) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/**
 * Một lượt duyệt theo thời gian: điểm của từng sự kiện + điểm thưởng nhiệm vụ (cộng ngay lúc hoàn thành).
 * Trả về cả trạng thái kỳ hiện tại để hiện danh sách nhiệm vụ.
 */
export function timeline(a: Activity, now = Date.now()) {
  const entries: XpEntry[] = []
  const focusDays = new Set<string>()
  const reviewToday = new Map<string, number>()
  const buckets = new Map<string, Bucket>()
  const awarded = new Set<string>()
  const bucket = (k: string) => {
    let b = buckets.get(k)
    if (!b) buckets.set(k, (b = emptyBucket()))
    return b
  }
  for (const e of events(a)) {
    if (e.t > now) continue
    const dk = dayKey(e.t)
    const wk = 'w' + dayKey(startOfWeek(e.t))
    const day = bucket('d' + dk)
    const week = bucket(wk)
    if (e.kind === 'focus') {
      focusDays.add(dk)
      const streak = runEnding(focusDays, e.t)
      for (const b of [day, week]) {
        b.sessions++
        b.minutes += e.min
        b.days.add(dk)
        if (e.min >= 85) b.deep++
        b.streak = streak
      }
      entries.push({ t: e.t, xp: XP.session + XP.minute * e.min, reason: 'focus' })
    } else if (e.kind === 'task') {
      day.tasks++
      week.tasks++
      entries.push({ t: e.t, xp: XP.task, reason: 'task' })
    } else {
      day.reviews++
      week.reviews++
      const n = (reviewToday.get(dk) ?? 0) + 1
      reviewToday.set(dk, n)
      if (n <= XP.reviewCapPerDay) entries.push({ t: e.t, xp: XP.review, reason: 'review' })
    }
    for (const q of QUESTS) {
      const key = q.id + (q.period === 'day' ? 'd' + dk : wk)
      if (awarded.has(key)) continue
      if (q.value(q.period === 'day' ? day : week) >= q.target) {
        awarded.add(key)
        entries.push({ t: e.t, xp: q.xp, reason: 'quest', quest: q.id })
      }
    }
  }
  const total = entries.reduce((n, e) => n + e.xp, 0)
  const today = buckets.get('d' + dayKey(now)) ?? emptyBucket()
  const thisWeek = buckets.get('w' + dayKey(startOfWeek(now))) ?? emptyBucket()
  // chuỗi hiện tại: hôm nay chưa tập thì vẫn tính tới hôm qua
  const streakNow = Math.max(runEnding(focusDays, now), runEnding(focusDays, addDays(now, -1).getTime()))
  const quests = QUESTS.map((q) => {
    const b = q.period === 'day' ? today : { ...thisWeek, streak: q.id === 'w-streak' ? streakNow : thisWeek.streak }
    const value = q.value(b)
    return { ...q, now: Math.min(q.target, value), done: value >= q.target }
  })
  return { entries, total, quests }
}

/** Cấp tại một thời điểm (để biết công trình nào đã mở khoá lúc phiên đó kết thúc) */
export function levelAt(entries: XpEntry[], t: number) {
  let xp = 0
  for (const e of entries) {
    if (e.t > t) break
    xp += e.xp
  }
  return levelOf(xp).level
}

/** Điểm kiếm được trong khoảng [from, to) */
export const xpBetween = (entries: XpEntry[], from: number, to: number) => entries.filter((e) => e.t >= from && e.t < to).reduce((n, e) => n + e.xp, 0)

export const todayStart = (now = Date.now()) => startOfDay(now).getTime()
