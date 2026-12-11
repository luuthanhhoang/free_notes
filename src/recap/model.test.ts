import { describe, expect, it } from 'vitest'
import type { FocusSession, StudyEvent, Task } from '@/lib/planner'
import { activeDays, buildRecap, dayStreak, noteKey, planTomorrow, recapRange, suggestGoal, type RecapInput } from './model'

// Thứ Sáu 15/1/2027, 20 giờ
const NOW = new Date(2027, 0, 15, 20).getTime()
const at = (d: number, h: number, m = 0) => new Date(2027, 0, d, h, m).getTime()
const MIN = 60_000

let seq = 0
const sess = (end: number, min: number, p: Partial<FocusSession> = {}): FocusSession => ({
  id: 's' + seq++,
  start: end - min * MIN,
  end,
  planned: min * MIN,
  result: 'grown',
  plant: 'sprout',
  ...p,
})
const task = (p: Partial<Task>): Task => ({ id: 't' + seq++, title: 'Việc', status: 'todo', priority: 0, order: 0, createdAt: 0, ...p })
const ev = (p: Partial<StudyEvent>): StudyEvent => ({ id: 'e' + seq++, title: 'Buổi', start: 0, minutes: 90, repeat: 'none', remind: null, color: '#000', ...p })

const subjects: Record<string, { key: string; name: string; color: string }> = {
  toan: { key: 'toan', name: 'Toán', color: '#2f80ed' },
  anh: { key: 'anh', name: 'Tiếng Anh', color: '#16a34a' },
}

const base = (p: Partial<RecapInput> = {}): RecapInput => ({
  now: NOW,
  period: 'day',
  sessions: [],
  tasks: [],
  events: [],
  pages: [],
  memos: [],
  logs: [],
  ...p,
})

describe('khoảng thời gian', () => {
  it('ngày và tuần (T2 → CN)', () => {
    expect(recapRange('day', NOW)).toEqual({ from: at(15, 0), to: at(16, 0) })
    expect(recapRange('week', NOW)).toEqual({ from: at(11, 0), to: at(18, 0) })
  })
})

describe('tập trung theo môn', () => {
  const sessions = [
    sess(at(15, 9), 50, { pageId: 'toan' }),
    sess(at(15, 14), 25, { pageId: 'anh' }),
    sess(at(15, 16), 25, { pageId: 'toan' }),
    sess(at(15, 17), 25),
    sess(at(15, 18), 10, { result: 'withered', pageId: 'toan' }),
    sess(at(14, 10), 40, { pageId: 'toan' }),
    sess(at(12, 10), 30, { pageId: 'anh' }),
  ]
  const subjectOf = (s: FocusSession) => (s.pageId ? subjects[s.pageId] : null)
  const buildingOf = (s: FocusSession) => (s.end - s.start >= 50 * MIN ? 'Trường học' : 'Nhà')

  it('hôm nay', () => {
    const r = buildRecap(base({ sessions, subjectOf, buildingOf }))
    expect(r.focus.minutes).toBe(125)
    expect(r.focus.sessions).toBe(4)
    expect(r.focus.withered).toBe(1)
    expect(r.focus.prevMinutes).toBe(40)
    expect(r.focus.bySubject.map((s) => [s.name, s.min])).toEqual([
      ['Toán', 75],
      ['Tiếng Anh', 25],
      ['Không thuộc không gian nào', 25],
    ])
    expect(r.focus.days).toHaveLength(1)
    expect(r.buildings).toEqual({ total: 4, kinds: [{ name: 'Nhà', n: 3 }, { name: 'Trường học', n: 1 }] })
  })

  it('tuần này: cột từng ngày, chia theo môn', () => {
    const r = buildRecap(base({ period: 'week', sessions, subjectOf }))
    expect(r.focus.minutes).toBe(195)
    expect(r.focus.days.map((d) => d.min)).toEqual([0, 30, 0, 40, 125, 0, 0])
    expect(r.focus.days[4].parts.map((p) => [p.key, p.min])).toEqual([
      ['toan', 75],
      ['anh', 25],
      ['-', 25],
    ])
  })
})

describe('việc, ôn thẻ, trang, ghi âm', () => {
  const tasks = [
    task({ title: 'Xong hôm nay', status: 'done', doneAt: at(15, 10) }),
    task({ title: 'Xong hôm qua', status: 'done', doneAt: at(14, 10) }),
    task({ title: 'Quá hạn', due: '2027-01-13' }),
    task({ title: 'Hạn hôm nay', due: '2027-01-15', priority: 2 }),
    task({ title: 'Hạn mai', due: '2027-01-16', dueTime: '09:00', estimate: 2 }),
    task({ title: 'Không hạn' }),
  ]
  const logs = [
    { t: at(15, 8), cardId: 'a', g: 3 as const, st: 2 },
    { t: at(15, 8, 1), cardId: 'b', g: 1 as const, st: 2 },
    { t: at(15, 8, 2), cardId: 'c', g: 3 as const, st: 0 },
    { t: at(15, 8, 3), cardId: 'c', g: 4 as const, st: 1 },
    { t: at(15, 8, 4), cardId: 'd', g: 1 as const, st: 2, cram: 1 as const },
    { t: at(14, 8), cardId: 'e', g: 3 as const, st: 2 },
  ]
  const pages = [
    { id: 'p1', title: 'Sinh học', kind: 'doc', createdAt: at(1, 1), updatedAt: at(15, 11) },
    { id: 'p2', title: 'Mới', kind: 'notebook', createdAt: at(15, 9), updatedAt: at(15, 12) },
    { id: 'p3', title: 'Cũ', kind: 'doc', createdAt: at(1, 1), updatedAt: at(10, 12) },
    { id: 'f', title: 'Thư mục', kind: 'folder', createdAt: at(15, 1), updatedAt: at(15, 1) },
    { id: 'p4', title: 'Rác', kind: 'doc', createdAt: at(1, 1), updatedAt: at(15, 13), trashed: 1 as const },
  ]
  const memos = [
    { id: 'm1', title: 'Bài giảng', createdAt: at(15, 9), duration: 60_000 },
    { id: 'm2', title: 'Đã xoá', createdAt: at(15, 9), duration: 1, trashedAt: at(15, 10) },
  ]
  const r = buildRecap(base({ tasks, logs, pages, memos }))

  it('việc xong và việc còn lại', () => {
    expect(r.tasks.done.map((t) => t.title)).toEqual(['Xong hôm nay'])
    expect(r.tasks.open.map((t) => t.title)).toEqual(['Quá hạn', 'Hạn hôm nay'])
    expect(r.tasks.overdue).toBe(1)
  })

  it('ôn thẻ: tỷ lệ nhớ chỉ tính thẻ ôn, bỏ ôn ngoài lịch', () => {
    expect(r.review).toEqual({ reviews: 5, cards: 4, recall: 0.5, newCards: 1 })
    expect(buildRecap(base()).review.recall).toBeNull()
  })

  it('trang đã sửa, ghi âm mới', () => {
    expect(r.pages.edited.map((p) => p.id)).toEqual(['p2', 'p1'])
    expect(r.pages.created).toBe(1)
    expect(r.memos.map((m) => m.id)).toEqual(['m1'])
  })
})

describe('chuỗi ngày học', () => {
  it('đếm liên tiếp, hôm nay chưa học vẫn giữ chuỗi', () => {
    const days = new Set(['2027-01-12', '2027-01-13', '2027-01-14'])
    expect(dayStreak(days, NOW)).toEqual({ current: 3, activeToday: false })
    days.add('2027-01-15')
    expect(dayStreak(days, NOW)).toEqual({ current: 4, activeToday: true })
    expect(dayStreak(new Set(['2027-01-10']), NOW).current).toBe(0)
  })

  it('mọi loại hoạt động đều tính', () => {
    const d = activeDays({
      sessions: [sess(at(10, 9), 25), sess(at(9, 9), 25, { result: 'withered' })],
      logs: [{ t: at(11, 9), cardId: 'a', g: 3, st: 2 }],
      tasks: [task({ status: 'done', doneAt: at(12, 9) })],
      memos: [{ id: 'm', title: '', createdAt: at(13, 9), duration: 1 }],
      pages: [{ id: 'p', title: '', kind: 'doc', createdAt: 0, updatedAt: at(14, 9) }],
    })
    expect([...d].sort()).toEqual(['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'])
  })
})

describe('gợi ý ngày mai', () => {
  it('việc, buổi học, kỳ thi, thẻ đến hạn', () => {
    const events = [
      ev({ title: 'Giải tích', start: at(16, 7, 30), type: 'class' }),
      ev({ title: 'Thi giữa kỳ', start: at(20, 8), type: 'exam' }),
      ev({ title: 'Tiếng Anh', start: at(4, 13), repeat: 'weekly', days: [6] }),
    ]
    const t = planTomorrow(
      base({
        events,
        tasks: [task({ title: 'Mai', due: '2027-01-16' }), task({ title: 'Còn nợ', due: '2027-01-15' }), task({ title: 'Xong', due: '2027-01-16', status: 'done' })],
        forecast: [12, 7, 3],
      }),
    )
    expect(t.day).toBe(at(16, 0))
    expect(t.tasks.map((x) => x.title)).toEqual(['Mai'])
    expect(t.overdue.map((x) => x.title)).toEqual(['Còn nợ'])
    expect(t.classes.map((o) => o.e.title)).toEqual(['Giải tích', 'Tiếng Anh'])
    expect(t.exams.map((x) => [x.e.title, x.days, x.label])).toEqual([['Thi giữa kỳ', 5, 'Còn 5 ngày']])
    expect(t.cards).toBe(7)
  })

  it('mục tiêu tập trung đề xuất', () => {
    // đủ cho việc đến hạn
    expect(suggestGoal([], [task({ estimate: 3 }), task({})], NOW).minutes).toBe(100)
    // nhỉnh hơn trung bình tuần qua: (60 + 40) / 2 = 50 → 55 → làm tròn 50
    const s = [sess(at(14, 9), 60), sess(at(12, 9), 40), sess(at(1, 9), 300)]
    expect(suggestGoal(s, [], NOW).minutes).toBe(50)
    expect(suggestGoal([sess(at(14, 9), 100)], [], NOW).minutes).toBe(100)
    // chưa có dữ liệu → theo mục tiêu, hoặc 50 phút
    expect(suggestGoal([], [], NOW, 90)).toMatchObject({ minutes: 100 })
    expect(suggestGoal([], [], NOW).minutes).toBe(50)
  })

  it('khoá lưu tự nhận xét', () => {
    expect(noteKey('day', at(15, 0))).toBe('d:2027-01-15')
    expect(noteKey('week', at(11, 0))).toBe('w:2027-01-11')
  })
})
