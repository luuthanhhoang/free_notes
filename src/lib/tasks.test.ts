import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from './planner'
import { completeTask, dropPatch, dueGroups, isInbox, listGroups, matchTask, nextDue, orderBetween, orderForDrop, priorityGroups, repeatLabel, stepRepeat, subtaskProgress, tagCounts, todayGroups, todaySummary, upcomingGroups } from './tasks'

// Thứ Tư 9/12/2026
const NOW = new Date(2026, 11, 9, 10, 0)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

const task = (p: Partial<Task>): Task => ({ id: 'a', title: 'Việc', status: 'todo', priority: 0, order: 0, createdAt: 0, ...p })

describe('stepRepeat', () => {
  it('ngày, mỗi n ngày', () => {
    expect(stepRepeat('2026-12-09', { every: 'day' })).toBe('2026-12-10')
    expect(stepRepeat('2026-12-30', { every: 'day', n: 3 })).toBe('2027-01-02')
  })
  it('ngày thường bỏ qua T7, CN', () => {
    expect(stepRepeat('2026-12-11', { every: 'weekday' })).toBe('2026-12-14') // T6 → T2
    expect(stepRepeat('2026-12-09', { every: 'weekday' })).toBe('2026-12-10')
  })
  it('tuần: các thứ đã chọn, tuần sau khi hết thứ trong tuần', () => {
    expect(stepRepeat('2026-12-09', { every: 'week' })).toBe('2026-12-16')
    expect(stepRepeat('2026-12-07', { every: 'week', days: [1, 4] })).toBe('2026-12-10') // T2 → T5
    expect(stepRepeat('2026-12-10', { every: 'week', days: [1, 4] })).toBe('2026-12-14') // T5 → T2 tuần sau
    expect(stepRepeat('2026-12-10', { every: 'week', days: [1, 4], n: 2 })).toBe('2026-12-21')
    expect(stepRepeat('2026-12-12', { every: 'week', days: [0, 6] })).toBe('2026-12-13') // T7 → CN cùng tuần
  })
  it('tháng: ngày 31 sang tháng ngắn thì lấy ngày cuối', () => {
    expect(stepRepeat('2026-01-31', { every: 'month' })).toBe('2026-02-28')
    expect(stepRepeat('2026-12-15', { every: 'month' })).toBe('2027-01-15')
    expect(stepRepeat('2028-02-29', { every: 'year' })).toBe('2029-02-28')
  })
})

describe('nextDue', () => {
  it('bỏ qua các lần đã lỡ, luôn sau hôm nay', () => {
    expect(nextDue('2026-12-01', { every: 'day' }, '2026-12-09')).toBe('2026-12-10')
    expect(nextDue('2026-12-07', { every: 'week' }, '2026-12-09')).toBe('2026-12-14')
  })
  it('làm sớm thì sang lần kế của hạn cũ', () => {
    expect(nextDue('2026-12-11', { every: 'week' }, '2026-12-09')).toBe('2026-12-18')
  })
})

describe('completeTask', () => {
  it('việc thường chỉ đổi trạng thái', () => {
    expect(completeTask(task({}), 5)).toEqual({ patch: { status: 'done', doneAt: 5 } })
  })
  it('việc lặp: dời hạn, reset việc con và tạo bản đã xong', () => {
    const t = task({ id: 'r', due: '2026-12-09', repeat: { every: 'day' }, subtasks: [{ id: 's', title: 'x', done: true }] })
    const r = completeTask(t, NOW.getTime())
    expect(r.patch).toMatchObject({ due: '2026-12-10', status: 'todo', doneAt: null, subtasks: [{ id: 's', title: 'x', done: false }] })
    expect(r.doneCopy).toMatchObject({ status: 'done', repeat: null, repeatOf: 'r', due: '2026-12-09' })
    expect(r.doneCopy).not.toHaveProperty('id')
  })
})

describe('repeatLabel', () => {
  it('nhãn dễ đọc', () => {
    expect(repeatLabel({ every: 'week', days: [4, 1] })).toBe('Hằng tuần · T2, T5')
    expect(repeatLabel({ every: 'day', n: 2 })).toBe('Mỗi 2 ngày')
    expect(repeatLabel(null)).toBe('')
  })
})

describe('thứ tự thủ công', () => {
  it('orderBetween', () => {
    expect(orderBetween(1, 3)).toBe(2)
    expect(orderBetween(undefined, 10)).toBeLessThan(10)
    expect(orderBetween(10, undefined)).toBeGreaterThan(10)
  })
  const items = [
    { id: 'a', order: 10 },
    { id: 'b', order: 20 },
    { id: 'c', order: 30 },
  ]
  it('kéo lên đầu, xuống cuối, vào giữa', () => {
    expect(orderForDrop(items, 'c', 'a')).toBeLessThan(10)
    expect(orderForDrop(items, 'a', null)).toBeGreaterThan(30)
    expect(orderForDrop(items, 'a', 'c')).toBe(25)
  })
  it('thả về đúng chỗ cũ → null', () => {
    expect(orderForDrop(items, 'b', 'c')).toBeNull()
    expect(orderForDrop(items, 'c', null)).toBeNull()
  })
  it('việc từ nhóm khác thả vào', () => {
    expect(orderForDrop(items, 'z', 'b')).toBe(15)
  })
})

describe('nhóm việc', () => {
  const label = (k: string) => k
  it('Sắp tới: đủ số ngày (kể cả ngày trống), quá hạn và sau đó', () => {
    const g = upcomingGroups(
      [task({ id: '1', due: '2026-12-01' }), task({ id: '2', due: '2026-12-10' }), task({ id: '3', due: '2027-01-01' }), task({ id: '4', due: '2026-12-10', status: 'done' })],
      '2026-12-09',
      7,
      label,
    )
    expect(g.map((x) => x.key)).toEqual(['overdue', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', 'later'])
    expect(g[2].items.map((t) => t.id)).toEqual(['2'])
    expect(g[2].due).toBe('2026-12-10')
  })
  it('theo hạn: quá hạn trước, chưa có hạn rồi đã xong cuối', () => {
    const g = dueGroups([task({ id: 'n' }), task({ id: 'd', status: 'done' }), task({ id: 'o', due: '2026-12-01' }), task({ id: 't', due: '2026-12-09' })], '2026-12-09', label)
    expect(g.map((x) => x.key)).toEqual(['overdue', '2026-12-09', 'none', 'done'])
    expect(g.find((x) => x.key === 'none')!.due).toBeNull()
    expect(g.find((x) => x.key === 'overdue')!.due).toBeUndefined()
  })
  it('đếm nhãn không phân biệt hoa thường, bỏ việc đã xong', () => {
    expect(tagCounts([task({ tags: ['Toán'] }), task({ tags: ['toán', 'lý'] }), task({ tags: ['hoá'], status: 'done' })])).toEqual([
      { tag: 'Toán', count: 2 },
      { tag: 'lý', count: 1 },
    ])
  })
})

describe('matchTask & việc con', () => {
  it('tìm không dấu trong tên, nhãn, việc con', () => {
    const t = task({ title: 'Ôn Giải tích', tags: ['toán'], subtasks: [{ id: '1', title: 'Đạo hàm', done: false }] })
    expect(matchTask(t, 'giai tich')).toBe(true)
    expect(matchTask(t, '#toan')).toBe(true)
    expect(matchTask(t, 'dao ham')).toBe(true)
    expect(matchTask(t, 'hoá')).toBe(false)
  })
  it('tiến độ việc con', () => {
    expect(subtaskProgress(task({ subtasks: [{ id: '1', title: '', done: true }, { id: '2', title: '', done: false }] }))).toEqual({ done: 1, total: 2 })
    expect(subtaskProgress(task({}))).toEqual({ done: 0, total: 0 })
  })
})

describe('nhóm theo khung xem', () => {
  const T = (p: Partial<Task>): Task => ({ id: Math.random().toString(36).slice(2), title: 'x', status: 'todo', priority: 0, due: null, dueTime: null, remind: null, tags: [], listId: null, pageId: null, order: 0, createdAt: 0, ...p })
  const today = '2026-12-09'

  it('Hôm nay: quá hạn, theo giờ (xếp theo giờ), không giờ', () => {
    const g = todayGroups([T({ id: 'a', due: '2026-12-08' }), T({ id: 'b', due: today, dueTime: '15:00' }), T({ id: 'c', due: today, dueTime: '08:00' }), T({ id: 'd', due: today }), T({ id: 'e', due: '2026-12-10' })], today)
    expect(g.map((x) => [x.key, x.items.map((t) => t.id)])).toEqual([
      ['overdue', ['a']],
      ['timed', ['c', 'b']],
      ['anytime', ['d']],
    ])
    expect(g[2].set).toEqual({ dueTime: null })
  })

  it('tóm tắt Hôm nay đếm việc, có giờ, phiên ước tính', () => {
    const s = todaySummary([T({ due: today, estimate: 3 }), T({ due: today, dueTime: '9:00', minutes: 50 }), T({ due: '2026-12-01' }), T({ due: today, status: 'done', doneAt: NOW.getTime() })], today)
    expect(s).toEqual({ open: 3, overdue: 1, timed: 1, sessions: 3 + 2 + 1, done: 1 })
  })

  it('Quan trọng: nhóm theo ưu tiên, thả vào thì đổi ưu tiên', () => {
    const tasks = [T({ id: 'h', priority: 3 }), T({ id: 'm', priority: 2 }), T({ id: 'n', priority: 0 })]
    expect(priorityGroups(tasks).map((g) => [g.key, g.items.map((t) => t.id)])).toEqual([
      ['p3', ['h']],
      ['p2', ['m']],
      ['p1', []],
    ])
    expect(priorityGroups(tasks, true)).toHaveLength(4)
    expect(dropPatch(tasks[2], priorityGroups(tasks)[0])).toEqual({ priority: 3 })
  })

  it('Hộp thư: chưa có ngày và chưa vào danh sách', () => {
    expect(isInbox(T({}))).toBe(true)
    expect(isInbox(T({ due: today }))).toBe(false)
    expect(isInbox(T({ listId: 'l' }))).toBe(false)
    expect(isInbox(T({ status: 'done' }))).toBe(false)
  })

  it('Tất cả: nhóm theo danh sách, danh sách đã xoá về nhóm không danh sách', () => {
    const g = listGroups([T({ id: 'a' }), T({ id: 'b', listId: 'L1' }), T({ id: 'c', listId: 'gone' })], [{ id: 'L1', name: 'Toán', color: '#000' }])
    expect(g.map((x) => [x.label, x.items.map((t) => t.id)])).toEqual([
      ['Không danh sách', ['a', 'c']],
      ['Toán', ['b']],
    ])
    expect(dropPatch(T({ listId: null }), g[1])).toEqual({ listId: 'L1' })
  })

  it('dropPatch: đổi ngày, trạng thái, không đổi thì null', () => {
    const t = T({ due: today, dueTime: '9:00' })
    expect(dropPatch(t, { key: 'x', label: '', items: [], due: today })).toBeNull()
    expect(dropPatch(t, { key: 'x', label: '', items: [], due: null })).toEqual({ due: null, dueTime: null })
    expect(dropPatch(t, { key: 'x', label: '', items: [], due: today, set: { dueTime: null } })).toEqual({ dueTime: null })
    expect(dropPatch(t, { key: 'x', label: '', items: [], set: { status: 'done' } })).toEqual({ status: 'done', doneAt: NOW.getTime() })
  })
})
