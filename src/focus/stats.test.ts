import { describe, expect, it } from 'vitest'
import type { FocusSession, Task, TaskList } from '@/lib/planner'
import {
  breakdown,
  buckets,
  focusByTask,
  goalDays,
  goldenHours,
  heatmap,
  hm,
  hmCompact,
  hourProfile,
  isUnlocked,
  newlyUnlocked,
  nextTask,
  periodLabel,
  periodRange,
  sessionMinutes,
  shiftPeriod,
  streaks,
  summarize,
  totals,
} from './stats'

// Múi giờ cố định Asia/Ho_Chi_Minh (src/test/setup.ts). Thứ Tư 9/12/2026, 15:00
const NOW = new Date(2026, 11, 9, 15, 0).getTime()
const at = (d: number, h: number, m = 0, month = 11) => new Date(2026, month, d, h, m).getTime()

let n = 0
function sess(end: number, minutes: number, extra: Partial<FocusSession> = {}): FocusSession {
  return { id: 's' + n++, start: end - minutes * 60_000, end, planned: minutes * 60_000, result: 'grown', plant: 'sprout', ...extra }
}

describe('sessionMinutes', () => {
  it('ưu tiên thời gian tập trung thật (trừ tạm dừng)', () => {
    expect(sessionMinutes({ start: 0, end: 30 * 60_000 })).toBe(30)
    expect(sessionMinutes({ start: 0, end: 30 * 60_000, focused: 25 * 60_000 })).toBe(25)
  })
})

describe('kỳ thống kê', () => {
  it('tuần bắt đầu từ thứ Hai', () => {
    const { from, to } = periodRange('week', NOW)
    expect(new Date(from)).toEqual(new Date(2026, 11, 7))
    expect(new Date(to)).toEqual(new Date(2026, 11, 14))
  })
  it('tháng và năm', () => {
    expect(new Date(periodRange('month', NOW).from)).toEqual(new Date(2026, 11, 1))
    expect(new Date(periodRange('month', NOW).to)).toEqual(new Date(2027, 0, 1))
    expect(new Date(periodRange('year', NOW).to)).toEqual(new Date(2027, 0, 1))
  })
  it('lùi/tiến kỳ qua ranh giới năm', () => {
    expect(new Date(shiftPeriod('month', NOW, 1))).toEqual(new Date(2027, 0, 1))
    expect(new Date(shiftPeriod('month', NOW, -12))).toEqual(new Date(2025, 11, 1))
    expect(new Date(shiftPeriod('day', NOW, -9))).toEqual(new Date(2026, 10, 30))
  })
  it('nhãn thân thiện', () => {
    expect(periodLabel('day', NOW, NOW)).toBe('Hôm nay')
    expect(periodLabel('day', shiftPeriod('day', NOW, -1), NOW)).toBe('Hôm qua')
    expect(periodLabel('week', NOW, NOW)).toBe('Tuần này')
    expect(periodLabel('week', shiftPeriod('week', NOW, -1), NOW)).toBe('Tuần trước')
    expect(periodLabel('week', shiftPeriod('week', NOW, -2), NOW)).toBe('23/11 – 29/11')
    expect(periodLabel('month', shiftPeriod('month', NOW, -1), NOW)).toBe('Tháng 11/2026')
    expect(periodLabel('year', NOW, NOW)).toBe('Năm nay')
  })
})

describe('buckets', () => {
  const data = [sess(at(9, 10), 25), sess(at(9, 14), 50), sess(at(8, 9), 30), sess(at(1, 9), 45), sess(at(9, 11), 20, { result: 'withered' })]

  it('tuần: 7 cột, bỏ phiên héo', () => {
    const b = buckets(data, 'week', NOW, NOW)
    expect(b.map((x) => x.label)).toEqual(['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'])
    expect(b.map((x) => x.min)).toEqual([0, 30, 75, 0, 0, 0, 0])
    expect(b.findIndex((x) => x.current)).toBe(2)
  })
  it('tháng: một cột mỗi ngày', () => {
    const b = buckets(data, 'month', NOW, NOW)
    expect(b).toHaveLength(31)
    expect(b[0].min).toBe(45)
    expect(b[8].min).toBe(75)
  })
  it('năm: 12 tháng', () => {
    const b = buckets(data, 'year', NOW, NOW)
    expect(b[11].min).toBe(150)
    expect(b[11].current).toBe(true)
  })
  it('ngày: 24 giờ, phiên vắt qua giờ được chia đúng phần', () => {
    const b = buckets([sess(at(9, 10, 15), 30)], 'day', NOW, NOW)
    expect(b).toHaveLength(24)
    expect(b[9].min).toBe(15)
    expect(b[10].min).toBe(15)
    expect(b[15].current).toBe(true)
  })
})

describe('giờ vàng', () => {
  it('tìm 2 giờ liền nhau nhiều phút nhất', () => {
    const p = hourProfile([sess(at(9, 21), 60), sess(at(8, 22), 60), sess(at(7, 9), 30)], 0, Infinity)
    expect(goldenHours(p)).toEqual({ from: 20, to: 22, min: 120 })
    expect(goldenHours(new Array(24).fill(0))).toBeNull()
  })
})

describe('summarize', () => {
  it('đếm phút, cây, héo, tỉ lệ thành công, phiên dài nhất, số ngày', () => {
    const s = summarize([sess(at(9, 10), 25), sess(at(9, 12), 50), sess(at(8, 9), 30), sess(at(8, 10), 5, { result: 'withered' })], 0, Infinity)
    expect(s).toEqual({ minutes: 105, grown: 3, withered: 1, successRate: 0.75, longest: 50, activeDays: 2 })
    expect(summarize([], 0, 1).successRate).toBeNull()
  })
})

describe('chuỗi ngày', () => {
  it('hôm nay chưa tập vẫn giữ chuỗi tới hôm qua', () => {
    const s = streaks([sess(at(8, 10), 25), sess(at(7, 10), 25), sess(at(6, 10), 25)], NOW)
    expect(s).toEqual({ current: 3, best: 3, todayDone: false })
  })
  it('đứt một ngày thì chuỗi hiện tại về 0 nhưng giữ chuỗi dài nhất', () => {
    const data = [at(1, 9), at(2, 9), at(3, 9), at(4, 9), at(7, 9)].map((t) => sess(t, 25))
    expect(streaks(data, NOW)).toEqual({ current: 0, best: 4, todayDone: false })
  })
  it('tính cả hôm nay', () => {
    expect(streaks([sess(at(9, 9), 25), sess(at(8, 9), 25)], NOW)).toMatchObject({ current: 2, todayDone: true })
  })
  it('qua ranh giới tháng, bỏ phiên héo, ngưỡng phút tối thiểu', () => {
    const data = [sess(at(30, 9, 0, 10), 25), sess(at(1, 9), 25), sess(at(2, 9), 25, { result: 'withered' })]
    expect(streaks(data, at(2, 20)).current).toBe(2)
    expect(streaks(data, at(2, 20), 30).current).toBe(0)
  })
  it('số ngày đạt mục tiêu', () => {
    const data = [sess(at(9, 9), 60), sess(at(9, 11), 60), sess(at(8, 9), 100)]
    expect(goalDays(data, 120, 0, Infinity)).toBe(1)
    expect(goalDays(data, 100, 0, Infinity)).toBe(2)
  })
})

describe('bản đồ nhiệt', () => {
  it('lưới tuần × 7 ngày, kết thúc tuần hiện tại, mức theo mục tiêu', () => {
    const h = heatmap([sess(at(9, 9), 120), sess(at(8, 9), 30)], 4, 120, NOW)
    expect(h).toHaveLength(4)
    const last = h[3]
    expect(last[0].key).toBe('2026-12-07')
    expect(last[1]).toMatchObject({ min: 30, level: 1 })
    expect(last[2]).toMatchObject({ min: 120, level: 4, future: false })
    expect(last[3].future).toBe(true)
  })
})

describe('phân bổ theo nhóm', () => {
  const lists: TaskList[] = [{ id: 'L1', name: 'Toán', color: '#f00', order: 0 }]
  const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: 'Việc ' + id, status: 'todo', priority: 0, order: 0, createdAt: 0, ...extra })
  const tasks = [task('a', { listId: 'L1', tags: ['ôn-thi', 'chương3'], pageId: 'P1' }), task('b')]
  const pages = [{ id: 'P1', title: 'Giải tích', kind: 'doc' }, { id: 'P2', title: '', kind: 'notebook' }]
  const data = [
    sess(at(9, 9), 25, { taskId: 'a' }),
    sess(at(9, 10), 25, { taskId: 'a' }),
    sess(at(9, 11), 20, { taskId: 'b' }),
    sess(at(9, 12), 15, { label: 'Đọc sách' }),
    sess(at(9, 13), 10, { label: 'đọc sách', pageId: 'P2' }),
    sess(at(9, 14), 30),
  ]
  const look = { tasks, lists, pages, pageTitle: (p: { title: string; kind: string }) => p.title || (p.kind === 'notebook' ? 'Sổ tay' : 'Trang') }

  it('theo nội dung: việc trước, nhãn gộp không phân biệt hoa thường', () => {
    const b = breakdown(data, 'label', 0, Infinity, look)
    expect(b.map((x) => [x.name, x.min])).toEqual([
      ['Việc a', 50],
      ['Không ghi nội dung', 30],
      ['Đọc sách', 25],
      ['Việc b', 20],
    ])
    expect(b[0].taskId).toBe('a')
  })
  it('theo danh sách', () => {
    const b = breakdown(data, 'list', 0, Infinity, look)
    expect(b.map((x) => [x.name, x.min])).toEqual([['Không gắn việc', 55], ['Toán', 50], ['Hộp thư (chưa xếp danh sách)', 20]])
    expect(b[1].color).toBe('#f00')
  })
  it('theo thẻ: một phiên nhiều thẻ tính cho mỗi thẻ', () => {
    const b = breakdown(data, 'tag', 0, Infinity, look)
    expect(b.find((x) => x.name === '#ôn-thi')?.min).toBe(50)
    expect(b.find((x) => x.name === '#chương3')?.min).toBe(50)
  })
  it('theo trang: lấy trang của phiên hoặc của việc, cả sổ viết tay', () => {
    const b = breakdown(data, 'page', 0, Infinity, look)
    expect(b.find((x) => x.pageId === 'P1')?.min).toBe(50)
    expect(b.find((x) => x.pageId === 'P2')).toMatchObject({ name: 'Sổ tay', min: 10 })
  })
  it('đếm phiên theo việc và gợi ý việc tiếp theo', () => {
    expect(focusByTask(data).get('a')).toEqual({ count: 2, minutes: 50 })
    const list = [task('x', { due: '2026-12-09', priority: 1, estimate: 2 }), task('y', { due: '2026-12-08', priority: 3, estimate: 1 }), task('z', { due: '2026-12-20', priority: 3 })]
    const s = [sess(at(9, 9), 25, { taskId: 'y' })]
    // y đã đủ phiên dự kiến, z chưa tới hạn → x
    expect(nextTask(list, s, '2026-12-09')?.id).toBe('x')
    expect(nextTask(list, s, '2026-12-09')?.done).toBe(0)
  })
})

describe('mở khoá loài cây', () => {
  it('theo cột mốc', () => {
    const many = Array.from({ length: 10 }, (_, i) => sess(at(1 + i, 9), 60))
    const t = totals(many, 60, NOW)
    expect(t).toEqual({ trees: 10, minutes: 600, bestStreak: 10, goalDays: 10 })
    expect(isUnlocked('sunflower', t)).toBe(true)
    expect(isUnlocked('maple', t)).toBe(true)
    expect(isUnlocked('lavender', t)).toBe(true)
    expect(isUnlocked('bonsai', t)).toBe(false)
    expect(isUnlocked('sprout', t)).toBe(true)
    const before = totals(many.slice(0, 9), 60, NOW)
    expect(newlyUnlocked(before, t)).toEqual(['sunflower', 'maple'])
  })
  it('định dạng giờ phút', () => {
    expect(hm(45)).toBe('45 phút')
    expect(hm(60)).toBe('1 giờ')
    expect(hm(125)).toBe('2 giờ 5 phút')
    expect(hmCompact(125)).toBe('2 giờ 5 phút')
    expect(hmCompact(2660)).toBe('44,3 giờ')
    expect(hmCompact(600)).toBe('10 giờ')
  })
})

describe('breakdown theo môn', () => {
  it('gom phiên theo môn, phiên không thuộc môn vào một nhóm', () => {
    const a = sess(NOW - 3_600_000, 30, { pageId: 'p-math' })
    const b = sess(NOW - 1_800_000, 20, { pageId: 'p-math' })
    const c = sess(NOW - 600_000, 10)
    const subjectOf = (x: FocusSession) => (x.pageId === 'p-math' ? { folderId: 'math', name: 'Toán', color: '#f00' } : null)
    const out = breakdown([a, b, c], 'subject', NOW - 86_400_000, NOW + 1, { subjectOf })
    expect(out).toEqual([
      { key: 'math', name: 'Toán', color: '#f00', min: 50, subjectId: 'math' },
      { key: '-', name: 'Không thuộc không gian nào', min: 10 },
    ])
  })
})
