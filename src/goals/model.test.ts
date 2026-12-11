import { describe, expect, it } from 'vitest'
import { DAY, dayKey, type FocusSession, type StudyEvent, type Task } from '@/lib/planner'
import { countdownLabel, countdownParts, daysLeft, goalPace, goalProgress, goalReminders, goalSessions, goalTarget, sortGoals, type Goal } from './model'

const NOW = new Date(2026, 11, 11, 10, 0).getTime()

const goal = (p: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  title: 'Thi cuối kỳ',
  color: '#000',
  measure: 'none',
  status: 'active',
  startAt: NOW - 10 * DAY,
  createdAt: NOW - 10 * DAY,
  order: 0,
  ...p,
})

const task = (p: Partial<Task>): Task => ({ id: 't', title: 'x', status: 'todo', priority: 0, order: 0, createdAt: 0, ...p })
const session = (p: Partial<FocusSession>): FocusSession => ({ id: 's', start: NOW - 3600_000, end: NOW - 1800_000, planned: 0, result: 'grown', plant: 'sprout', ...p })
const exam = (p: Partial<StudyEvent> = {}): StudyEvent => ({ id: 'e1', title: 'Thi Toán', start: NOW + 5 * DAY, minutes: 90, repeat: 'none', remind: null, color: '#f00', type: 'exam', ...p })

describe('ngày đích', () => {
  it('ngày tự đặt', () => {
    const t = goalTarget(goal({ due: dayKey(NOW + 20 * DAY) }), [], NOW)
    expect(t && daysLeft(t.at, NOW)).toBe(20)
    expect(t?.timed).toBe(false)
  })
  it('gắn kỳ thi: theo buổi trên lịch, dời lịch thì dời theo', () => {
    const t = goalTarget(goal({ eventId: 'e1', due: dayKey(NOW + 99 * DAY) }), [exam()], NOW)
    expect(t && daysLeft(t.at, NOW)).toBe(5)
    expect(t?.timed).toBe(true)
  })
  it('kỳ thi đã xoá → quay về ngày tự đặt', () => {
    const t = goalTarget(goal({ eventId: 'gone', due: dayKey(NOW + 3 * DAY) }), [], NOW)
    expect(t && daysLeft(t.at, NOW)).toBe(3)
  })
  it('kỳ thi đã qua vẫn có mốc (âm)', () => {
    const t = goalTarget(goal({ eventId: 'e1' }), [exam({ start: NOW - 2 * DAY })], NOW)
    expect(t && daysLeft(t.at, NOW)).toBe(-2)
  })
  it('không có hạn', () => expect(goalTarget(goal(), [], NOW)).toBeNull())
})

describe('nhãn đếm ngược', () => {
  it('ngày', () => {
    expect(countdownLabel(0)).toBe('Hôm nay')
    expect(countdownLabel(1)).toBe('Ngày mai')
    expect(countdownLabel(-3)).toBe('Quá 3 ngày')
    expect(countdownLabel(12)).toBe('Còn 12 ngày')
  })
  it('số lớn đổi đơn vị', () => {
    expect(countdownParts(45)).toEqual({ n: '45', unit: 'ngày' })
    expect(countdownParts(140)).toEqual({ n: '20', unit: 'tuần' })
    expect(countdownParts(548)).toEqual({ n: '1,5', unit: 'năm' })
  })
})

describe('tiến độ', () => {
  const ctx = { tasks: [] as Task[], sessions: [] as FocusSession[] }
  it('cột mốc', () => {
    const p = goalProgress(goal({ measure: 'milestones', milestones: [{ id: 'a', title: 'a', done: true }, { id: 'b', title: 'b', done: false }] }), ctx)
    expect(p.value).toBe(0.5)
    expect(p.label).toBe('1/2 cột mốc')
  })
  it('việc: kể cả bản ghi đã xong của việc lặp', () => {
    const tasks = [task({ id: 'a', goalId: 'g1', status: 'done' }), task({ id: 'b', goalId: 'g1' }), task({ id: 'c', goalId: 'g1', status: 'done', repeatOf: 'b' }), task({ id: 'd' })]
    const p = goalProgress(goal({ measure: 'tasks' }), { ...ctx, tasks })
    expect(p.done).toBe(2)
    expect(p.total).toBe(3)
  })
  it('giờ tập trung: gắn thẳng, qua việc, qua buổi thi, qua không gian; bỏ phiên héo và phiên trước khi bắt đầu', () => {
    const g = goal({ measure: 'focus', target: 10, eventId: 'e1', folderId: 'f1' })
    const tasks = [task({ id: 't1', goalId: 'g1' })]
    const sessions = [
      session({ id: '1', goalId: 'g1' }),
      session({ id: '2', taskId: 't1' }),
      session({ id: '3', eventId: 'e1' }),
      session({ id: '4', pageId: 'p-in-space' }),
      session({ id: '5', goalId: 'g1', result: 'withered' }),
      session({ id: '6', goalId: 'g1', start: NOW - 30 * DAY, end: NOW - 30 * DAY + 1800_000 }),
      session({ id: '7' }),
    ]
    const inSpace = (s: FocusSession, f: string) => f === 'f1' && s.pageId === 'p-in-space'
    expect(goalSessions(g, { tasks, sessions, inSpace }).map((s) => s.id)).toEqual(['1', '2', '3', '4'])
    const p = goalProgress(g, { tasks, sessions, inSpace })
    expect(p.done).toBe(120)
    expect(p.label).toBe('2/10 giờ')
  })
  it('con số', () => {
    const p = goalProgress(goal({ measure: 'count', current: 3, target: 12, unit: 'cuốn' }), ctx)
    expect(p.value).toBe(0.25)
    expect(p.label).toBe('3/12 cuốn')
  })
  it('đã hoàn thành → đầy', () => expect(goalProgress(goal({ measure: 'count', current: 1, target: 12, status: 'done' }), ctx).value).toBe(1))
  it('chỉ đếm ngược → không đo', () => expect(goalProgress(goal(), ctx).value).toBeNull())
})

describe('nhịp', () => {
  // bắt đầu 10 ngày trước, đích 10 ngày nữa → đã trôi 50%
  const target = { at: NOW + 10 * DAY, timed: false }
  it('chậm và số cần mỗi ngày', () => {
    const g = goal({ measure: 'count', current: 2, target: 20, unit: 'bài' })
    const pace = goalPace(g, goalProgress(g, { tasks: [], sessions: [] }), target, NOW)
    expect(pace?.state).toBe('behind')
    expect(pace?.perDay).toBe('2 bài mỗi ngày')
  })
  it('vượt', () => {
    const g = goal({ measure: 'count', current: 15, target: 20 })
    expect(goalPace(g, goalProgress(g, { tasks: [], sessions: [] }), target, NOW)?.state).toBe('ahead')
  })
  it('giờ tập trung → phút mỗi ngày', () => {
    const g = goal({ measure: 'focus', target: 5 })
    expect(goalPace(g, goalProgress(g, { tasks: [], sessions: [] }), target, NOW)?.perDay).toBe('30 phút tập trung mỗi ngày')
  })
  it('trên 1 giờ mỗi ngày → giờ và phút', () => {
    const g = goal({ measure: 'focus', target: 40 })
    expect(goalPace(g, goalProgress(g, { tasks: [], sessions: [] }), { at: NOW + 29 * DAY, timed: false }, NOW)?.perDay).toBe('1 giờ 23 phút tập trung mỗi ngày')
  })
  it('không hạn → không có nhịp', () => expect(goalPace(goal(), goalProgress(goal(), { tasks: [], sessions: [] }), null, NOW)).toBeNull())
})

describe('sắp xếp và nhắc', () => {
  it('ghim trước, rồi hạn gần trước, không hạn cuối', () => {
    const a = goal({ id: 'a', due: dayKey(NOW + 9 * DAY) })
    const b = goal({ id: 'b', due: dayKey(NOW + 2 * DAY) })
    const c = goal({ id: 'c' })
    const d = goal({ id: 'd', pinned: true, due: dayKey(NOW + 50 * DAY) })
    expect(sortGoals([a, b, c, d], (g) => goalTarget(g, [], NOW)).map((g) => g.id)).toEqual(['d', 'b', 'a', 'c'])
  })
  it('nhắc đúng mốc, mỗi mốc một lần', () => {
    const g = goal({ due: dayKey(NOW + 7 * DAY) })
    const first = goalReminders([g, goal({ id: 'x', due: dayKey(NOW + 6 * DAY) })], [], NOW, {})
    expect(first.map((r) => r.g.id)).toEqual(['g1'])
    expect(goalReminders([g], [], NOW, { [first[0].key]: NOW })).toEqual([])
  })
  it('không nhắc mục tiêu đã xong', () => expect(goalReminders([goal({ due: dayKey(NOW), status: 'done' })], [], NOW, {})).toEqual([]))
})
