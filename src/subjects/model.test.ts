import { describe, expect, it } from 'vitest'
import type { FocusSession, StudyEvent, Task } from '@/lib/planner'
import {
  containerOf,
  makeSpacePlan,
  countdownLabel,
  exams,
  focusMinutes,
  gather,
  liveSubjects,
  nextClass,
  openTasks,
  resolver,
  summarize,
  taskStats,
  weekBars,
  whenLabel,
  type PageLike,
  type Subject,
} from './model'

// Múi giờ cố định Asia/Ho_Chi_Minh (src/test/setup.ts). Thứ Tư 9/12/2026, 15:00
const NOW = new Date(2026, 11, 9, 15, 0).getTime()
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()

const page = (id: string, parentId: string | null, kind = 'doc', extra: Partial<PageLike> = {}): PageLike => ({ id, parentId, kind, title: id, ...extra })
const subj = (folderId: string, extra: Partial<Subject> = {}): Subject => ({ id: `subj-${folderId}`, folderId, color: '#123456', createdAt: 0, ...extra })

let n = 0
const task = (extra: Partial<Task> = {}): Task => ({ id: `t${n++}`, title: 'việc', status: 'todo', priority: 0, order: n, createdAt: 0, ...extra })
const ev = (extra: Partial<StudyEvent> = {}): StudyEvent => ({ id: `e${n++}`, title: 'buổi', start: at(10, 8), minutes: 90, repeat: 'none', remind: null, color: '#000', ...extra })
const sess = (end: number, minutes: number, extra: Partial<FocusSession> = {}): FocusSession => ({
  id: `f${n++}`,
  start: end - minutes * 60_000,
  end,
  planned: minutes * 60_000,
  result: 'grown',
  plant: 'sprout',
  ...extra,
})

const pages = [
  page('math', null, 'folder'),
  page('m1', 'math'),
  page('mch', 'math', 'folder'),
  page('m2', 'mch', 'notebook'),
  page('phys', null, 'folder'),
  page('p1', 'phys'),
  page('lab', 'phys', 'folder'), // môn con lồng trong môn Lý
  page('l1', 'lab'),
  page('loose', null),
  page('gone', 'math', 'doc', { trashed: 1 }),
]
const math = subj('math', { listId: 'L-math' })
const phys = subj('phys')
const lab = subj('lab')

describe('liveSubjects', () => {
  it('bỏ môn có thư mục đã xoá và môn trùng thư mục', () => {
    const out = liveSubjects([math, subj('math', { id: 'dup' }), subj('nope'), subj('gone')], pages)
    expect(out.map((s) => s.id)).toEqual(['subj-math'])
  })
})

describe('resolver', () => {
  const r = resolver([math, phys, lab], pages)
  it('trang thuộc môn chứa nó, kể cả lồng sâu và chính thư mục môn', () => {
    expect(r.ofPage('m2')?.id).toBe('subj-math')
    expect(r.ofPage('math')?.id).toBe('subj-math')
    expect(r.ofPage('loose')).toBeNull()
    expect(r.ofPage(null)).toBeNull()
    expect(r.ofPage('không-có')).toBeNull()
  })
  it('môn lồng trong môn: thuộc môn gần nhất', () => {
    expect(r.ofPage('l1')?.id).toBe('subj-lab')
    expect(r.ofPage('p1')?.id).toBe('subj-phys')
  })
  it('việc: theo danh sách của môn trước, rồi theo trang', () => {
    expect(r.ofTask({ listId: 'L-math', pageId: 'p1' })?.id).toBe('subj-math')
    expect(r.ofTask({ listId: 'khác', pageId: 'p1' })?.id).toBe('subj-phys')
    expect(r.ofTask({ listId: null, pageId: null })).toBeNull()
  })
  it('phiên tập trung: theo trang, rồi theo việc, rồi theo buổi học', () => {
    const t = task({ listId: 'L-math' })
    const e = ev({ pageId: 'phys' })
    const r2 = resolver([math, phys], pages, [t], [e])
    expect(r2.ofFocus({ pageId: 'm1' })?.id).toBe('subj-math')
    expect(r2.ofFocus({ taskId: t.id })?.id).toBe('subj-math')
    expect(r2.ofFocus({ eventId: e.id })?.id).toBe('subj-phys')
    expect(r2.ofFocus({})).toBeNull()
  })
  it('chịu được vòng lặp cha–con hỏng', () => {
    const loop = [page('a', 'b', 'folder'), page('b', 'a', 'folder')]
    expect(resolver([], loop).ofPage('a')).toBeNull()
  })
  it('nhanh với cây lớn', () => {
    const big: PageLike[] = [page('root', null, 'folder')]
    for (let i = 0; i < 20_000; i++) big.push(page(`n${i}`, i ? `n${i - 1}` : 'root'))
    const rr = resolver([subj('root')], big)
    const t0 = performance.now()
    for (const p of big) rr.ofPage(p.id)
    expect(rr.ofPage('n19999')?.id).toBe('subj-root')
    expect(performance.now() - t0).toBeLessThan(300)
  })
})

describe('gather', () => {
  it('gom đúng trang, việc, lịch, phiên, ghi âm của môn', () => {
    const tasks = [task({ listId: 'L-math' }), task({ pageId: 'm1' }), task({ pageId: 'p1' }), task()]
    const events = [ev({ pageId: 'math' }), ev({ pageId: 'l1' })]
    const focus = [sess(NOW, 25, { pageId: 'm2' }), sess(NOW, 25, { taskId: tasks[0].id }), sess(NOW, 25)]
    const memos = [{ pageId: 'm1' }, { pageId: 'math', trashedAt: 5 }, { pageId: null }]
    const r = resolver([math, phys, lab], pages, tasks, events)
    const d = gather(math, r, { pages, tasks, events, focus, memos })
    expect(d.pages.map((p) => p.id).sort()).toEqual(['m1', 'm2', 'mch'])
    expect(d.tasks).toHaveLength(2)
    expect(d.events).toHaveLength(1)
    expect(d.focus).toHaveLength(2)
    expect(d.memos).toEqual([{ pageId: 'm1' }])
  })
})

describe('lịch', () => {
  it('buổi học tới: bỏ qua kỳ thi, nhận buổi đang diễn ra', () => {
    const exam = ev({ type: 'exam', start: at(9, 16) })
    const cls = ev({ start: at(11, 7) })
    expect(nextClass([exam, cls], NOW)?.e.id).toBe(cls.id)
    const running = ev({ start: at(9, 14, 30), minutes: 60 })
    expect(nextClass([cls, running], NOW)?.e.id).toBe(running.id)
  })
  it('buổi học lặp hằng tuần', () => {
    const weekly = ev({ start: at(1, 9), repeat: 'weekly', days: [1] }) // thứ Hai
    expect(nextClass([weekly], NOW)?.at).toBe(at(14, 9))
  })
  it('đếm ngược kỳ thi', () => {
    const list = exams([ev({ type: 'exam', start: at(9, 18) }), ev({ type: 'exam', start: at(30, 8) }), ev({ type: 'exam', start: at(1, 8) }), ev({ start: at(10, 8) })], NOW)
    expect(list.map((x) => [x.days, x.label, x.urgent])).toEqual([
      [0, 'Hôm nay', true],
      [21, 'Còn 3 tuần', false],
    ])
  })
  it('chữ đếm ngược', () => {
    expect(countdownLabel(1)).toBe('Ngày mai')
    expect(countdownLabel(6)).toBe('Còn 6 ngày')
    expect(countdownLabel(13)).toBe('Còn 13 ngày')
    expect(countdownLabel(90)).toBe('Còn 3 tháng')
  })
  it('chữ thời điểm buổi học', () => {
    expect(whenLabel(at(9, 15, 40), NOW)).toBe('Sau 40 phút')
    expect(whenLabel(at(9, 18), NOW)).toBe('Hôm nay 18:00')
    expect(whenLabel(at(10, 7, 5), NOW)).toBe('Mai 07:05')
    expect(whenLabel(at(12, 9), NOW)).toBe('T7 09:00')
    expect(whenLabel(at(24, 9), NOW)).toBe('T5 24/12 09:00')
    expect(whenLabel(at(9, 14), NOW)).toBe('Đang diễn ra')
  })
})

describe('thống kê', () => {
  it('phút tập trung tuần này, chỉ phiên hoàn thành', () => {
    const s = [sess(at(7, 10), 30), sess(at(9, 10), 50), sess(at(9, 11), 25, { result: 'withered' }), sess(at(6, 23), 60)]
    const monday = new Date(2026, 11, 7).getTime()
    expect(focusMinutes(s, monday, monday + 7 * 86_400_000)).toBe(80)
    const bars = weekBars(s, NOW)
    expect(bars.map((b) => b.min)).toEqual([30, 0, 50, 0, 0, 0, 0])
  })
  it('đếm việc: quá hạn, hôm nay, xong; bỏ bản ghi lần lặp', () => {
    const today = '2026-12-09'
    const st = taskStats(
      [task({ due: '2026-12-01' }), task({ due: today }), task({ status: 'done' }), task(), task({ status: 'done', repeatOf: 'x' })],
      today,
    )
    expect(st).toEqual({ open: 3, done: 1, overdue: 1, dueToday: 1 })
  })
  it('việc chưa xong: hạn gần trước, không hạn sau cùng, ưu tiên cao trước', () => {
    const a = task({ due: '2026-12-20' }), b = task({ due: '2026-12-05' }), c = task(), d = task({ due: '2026-12-20', priority: 3 }), e = task({ status: 'done' })
    expect(openTasks([a, b, c, d, e]).map((t) => t.id)).toEqual([b.id, d.id, a.id, c.id])
  })
  it('tóm tắt môn', () => {
    const s = summarize({ tasks: [task({ due: '2026-12-01' })], events: [ev({ type: 'exam', start: at(12, 8) })] }, NOW, '2026-12-09')
    expect(s.openTasks).toBe(1)
    expect(s.overdue).toBe(1)
    expect(s.nextExam?.label).toBe('Còn 3 ngày')
    expect(s.next).toBeNull()
  })
})

describe('thư mục con thành không gian', () => {
  const pg = (id: string, parentId: string | null, extra: Partial<PageLike> = {}): PageLike => ({ id, parentId, kind: 'folder', title: id, ...extra })
  const pages = [pg('ielts', null), pg('family', 'ielts'), pg('root', null), pg('trashParent', null, { trashed: 1 }), pg('orphan', 'trashParent'), pg('lost', 'gone')]

  it('thư mục ở gốc → đánh dấu ngay, không hỏi', () => {
    expect(makeSpacePlan('root', pages)).toEqual({ nested: false })
  })
  it('thư mục nằm trong thư mục khác → hỏi, kèm thư mục cha', () => {
    const plan = makeSpacePlan('family', pages)
    expect(plan.nested).toBe(true)
    expect(plan.nested && plan.parent.id).toBe('ielts')
  })
  it('cha đã vào thùng rác hoặc không còn → coi như ở gốc', () => {
    expect(makeSpacePlan('orphan', pages)).toEqual({ nested: false })
    expect(makeSpacePlan('lost', pages)).toEqual({ nested: false })
  })
  it('containerOf cho dòng “nằm trong …”', () => {
    expect(containerOf('family', pages)?.title).toBe('ielts')
    expect(containerOf('ielts', pages)).toBeNull()
  })
})
