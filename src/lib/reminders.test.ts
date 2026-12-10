import { describe, expect, it } from 'vitest'
import type { StudyEvent, Task } from './planner'
import { LATE, overdueText, pickReminders, REMIND_OFF, taskDueAt } from './reminders'

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const task = (p: Partial<Task>): Task => ({ id: 't', title: 'Viết', status: 'todo', priority: 0, due: '2026-12-10', dueTime: '13:00', remind: null, tags: [], listId: null, pageId: null, order: 0, createdAt: 0, ...p })
const ev = (p: Partial<StudyEvent>): StudyEvent => ({ id: 'e', title: 'Giải tích', start: at(2026, 12, 10, 9), minutes: 60, repeat: 'none', remind: 10, color: '#000', ...p })

describe('pickReminders — việc có giờ', () => {
  it('mặc định nhắc đúng giờ dù remind trống', () => {
    const r = pickReminders([], [task({ remind: null }), task({ id: 'u', remind: undefined })], at(2026, 12, 10, 13, 0), {})
    expect(r.tasks.map((x) => [x.t.id, x.before])).toEqual([
      ['t', 0],
      ['u', 0],
    ])
  })
  it('nhắc trước N phút, rồi nhắc tiếp lúc đến hạn', () => {
    const t = task({ remind: 30 })
    const first = pickReminders([], [t], at(2026, 12, 10, 12, 31), {})
    expect(first.tasks).toHaveLength(1)
    expect(first.tasks[0].before).toBe(30)
    const fired = { [first.tasks[0].key]: 1 }
    expect(pickReminders([], [t], at(2026, 12, 10, 12, 40), fired).tasks).toHaveLength(0)
    const onTime = pickReminders([], [t], at(2026, 12, 10, 13, 0), fired)
    expect(onTime.tasks.map((x) => x.before)).toEqual([0])
  })
  it('đã nhắc thì không nhắc lại; tắt nhắc thì im', () => {
    const r1 = pickReminders([], [task({})], at(2026, 12, 10, 13, 2), {})
    expect(pickReminders([], [task({})], at(2026, 12, 10, 13, 5), { [r1.tasks[0].key]: 1 }).tasks).toHaveLength(0)
    expect(pickReminders([], [task({ remind: REMIND_OFF })], at(2026, 12, 10, 13, 0), {}).tasks).toHaveLength(0)
  })
  it('bỏ qua việc xong, bản sao việc lặp, việc chưa tới giờ', () => {
    const now = at(2026, 12, 10, 13, 0)
    expect(pickReminders([], [task({ status: 'done' }), task({ id: 'c', repeatOf: 't' }), task({ id: 'l', dueTime: '15:00' })], now, {}).tasks).toHaveLength(0)
  })
})

describe('pickReminders — quá hạn', () => {
  it('mở app trễ: việc 01:00 lúc 14h thành lời nhắc quá hạn, không nhắc “đúng giờ”', () => {
    const r = pickReminders([], [task({ dueTime: '01:00' })], at(2026, 12, 10, 14), {})
    expect(r.tasks).toHaveLength(0)
    expect(r.overdue.map((t) => t.id)).toEqual(['t'])
    expect(r.overdueKeys).toEqual(['o:2026-12-10:t'])
  })
  it('mỗi việc chỉ nhắc quá hạn một lần mỗi ngày', () => {
    const t = task({ dueTime: '01:00' })
    expect(pickReminders([], [t], at(2026, 12, 10, 15), { 'o:2026-12-10:t': 1 }).overdue).toHaveLength(0)
    expect(pickReminders([], [t], at(2026, 12, 11, 9), { 'o:2026-12-10:t': 1 }).overdue).toHaveLength(1)
  })
  it('vừa nhắc đúng giờ hôm nay thì không nhắc quá hạn thêm', () => {
    const t = task({})
    const key = `t:t:${taskDueAt(t)}:0`
    expect(pickReminders([], [t], at(2026, 12, 10, 13) + LATE + 60_000, { [key]: 1 }).overdue).toHaveLength(0)
  })
  it('việc không giờ quá hạn từ hôm sau; tắt nhắc thì không', () => {
    const t = task({ dueTime: null, due: '2026-12-09' })
    expect(pickReminders([], [t], at(2026, 12, 9, 22), {}).overdue).toHaveLength(0)
    expect(pickReminders([], [t], at(2026, 12, 10, 8), {}).overdue).toHaveLength(1)
    expect(pickReminders([], [{ ...t, remind: REMIND_OFF }], at(2026, 12, 10, 8), {}).overdue).toHaveLength(0)
  })
  it('gom nội dung thành một dòng', () => {
    expect(overdueText([{ title: 'A' }]).title).toBe('Quá hạn: A')
    expect(overdueText([{ title: 'A' }, { title: 'B' }, { title: 'C' }])).toEqual({ title: '3 việc đã quá hạn', body: 'A, B và 1 việc khác' })
  })
})

describe('pickReminders — lịch học', () => {
  it('nhắc trước remind phút, trong cửa sổ trễ', () => {
    const e = ev({})
    expect(pickReminders([e], [], at(2026, 12, 10, 8, 49), {}).events).toHaveLength(0)
    expect(pickReminders([e], [], at(2026, 12, 10, 8, 50), {}).events).toHaveLength(1)
    expect(pickReminders([e], [], at(2026, 12, 10, 9, 10), {}).events).toHaveLength(0)
  })
  it('lịch thi nhắc trước 1 ngày', () => {
    const e = ev({ remind: 1440, start: at(2026, 12, 11, 9) })
    expect(pickReminders([e], [], at(2026, 12, 10, 9, 5), {}).events).toHaveLength(1)
  })
})
