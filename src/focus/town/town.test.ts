import { afterEach, describe, expect, it } from 'vitest'
import type { FocusSession, StudyEvent, Task, TaskList } from '@/lib/planner'
import {
  BLOCK,
  buildingFor,
  COMMON,
  districtOf,
  isDormant,
  isReserved,
  layoutTown,
  RIVER_BX,
  seasonOf,
  sessionsInMonth,
  setSubjectResolver,
  spiral,
  STRIDE,
  styleFor,
  tierOf,
} from './model'
import { levelAt, levelOf, QUESTS, timeline, titleOf, unlockedAtLevel, xpToReach, type Activity } from './progress'

// Múi giờ Asia/Ho_Chi_Minh (src/test/setup.ts). Thứ Năm 10/12/2026
const NOW = new Date(2026, 11, 10, 21, 0).getTime()
const at = (d: number, h: number, m = 0, month = 11) => new Date(2026, month, d, h, m).getTime()
let n = 0
const sess = (end: number, minutes: number, extra: Partial<FocusSession> = {}): FocusSession => ({
  id: 's' + String(n++).padStart(4, '0'),
  start: end - minutes * 60_000,
  end,
  planned: minutes * 60_000,
  result: 'grown',
  plant: 'sprout',
  ...extra,
})
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: 'Việc ' + id, status: 'todo', priority: 0, order: 0, createdAt: 0, ...extra })

afterEach(() => setSubjectResolver(null))

describe('chọn công trình theo thời lượng', () => {
  it('bậc theo phút', () => {
    expect([15, 25, 34, 35, 45, 54, 55, 60, 84, 85, 90, 180].map(tierOf)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4])
  })
  it('25′ nhà nhỏ, 45′ cửa hàng/quán, 60′ trường, 90′ thư viện/tháp; bỏ dở → đổ nát', () => {
    expect(buildingFor(sess(at(1, 9), 25))).toBe('house')
    expect(['shop', 'cafe']).toContain(buildingFor(sess(at(1, 9), 45)))
    expect(buildingFor(sess(at(1, 9), 60))).toBe('school')
    expect(['library', 'clocktower']).toContain(buildingFor(sess(at(1, 9), 90)))
    expect(buildingFor(sess(at(1, 9), 90, { result: 'withered' }))).toBe('ruin')
  })
  it('dùng thời gian thật (trừ tạm dừng)', () => {
    expect(buildingFor(sess(at(1, 9), 70, { focused: 25 * 60_000 }))).toBe('house')
  })
  it('kiểu riêng theo khu phố, kiểu chưa mở khoá thay bằng kiểu cơ bản', () => {
    expect(buildingFor(sess(at(1, 9), 60), 'travel')).toBe('station')
    expect(buildingFor(sess(at(1, 9), 60), 'travel', unlockedAtLevel(1))).toBe('school')
    expect(buildingFor(sess(at(1, 9), 95), 'science', unlockedAtLevel(1))).toBe('library')
    expect(['observatory', 'clocktower']).toContain(buildingFor(sess(at(1, 9), 95), 'science', unlockedAtLevel(20)))
  })
  it('cùng phiên luôn ra cùng kiểu', () => {
    const s = sess(at(1, 9), 45)
    expect(buildingFor(s)).toBe(buildingFor({ ...s }))
  })
})

describe('ánh xạ khu phố', () => {
  const lists: TaskList[] = [{ id: 'L1', name: 'Vật lý', color: '#123456', order: 0 }]
  const tasks = [task('a', { listId: 'L1' }), task('b', { tags: ['Ngữ-văn'] }), task('c', { title: 'Ôn tiếng Anh' })]
  const events: StudyEvent[] = [{ id: 'E', title: 'Lịch sử', start: 0, minutes: 60, repeat: 'none', remind: null, color: '#abcdef' }]
  const look = { tasks, lists, events }

  it('theo danh sách → thẻ → lịch học → nhãn → trung tâm', () => {
    expect(districtOf(sess(1, 25, { taskId: 'a' }), look)).toMatchObject({ key: 'l:L1', name: 'Vật lý', color: '#123456', style: 'science' })
    expect(districtOf(sess(1, 25, { taskId: 'b' }), look)).toMatchObject({ key: 't:ngữ-văn', name: '#Ngữ-văn' })
    expect(districtOf(sess(1, 25, { eventId: 'E' }), look)).toMatchObject({ name: 'Lịch sử', style: 'letters', color: '#abcdef' })
    expect(districtOf(sess(1, 25, { taskId: 'c' }), look)).toMatchObject({ name: 'Ôn tiếng Anh', style: 'travel' })
    expect(districtOf(sess(1, 25, { label: '  đọc  SÁCH ' }), look).key).toBe(districtOf(sess(1, 25, { label: 'Đọc sách' }), look).key)
    expect(districtOf(sess(1, 25), look)).toEqual(COMMON)
  })
  it('cắm được bộ ánh xạ môn học, ưu tiên trước mọi cách khác', () => {
    setSubjectResolver((s) => (s.taskId === 'a' ? { key: 'physics', name: 'Môn Lý' } : null))
    expect(districtOf(sess(1, 25, { taskId: 'a' }), look)).toMatchObject({ key: 'm:physics', name: 'Môn Lý', style: 'science' })
    expect(districtOf(sess(1, 25, { taskId: 'b' }), look).key).toBe('t:ngữ-văn')
  })
  it('đoán phong cách từ tên môn', () => {
    expect(styleFor('Toán cao cấp')).toBe('science')
    expect(styleFor('Ngữ văn 12')).toBe('letters')
    expect(styleFor('Tiếng Nhật')).toBe('travel')
  })
})

describe('xếp chỗ trên bản đồ', () => {
  it('vòng xoáy bỏ công viên và sông, không trùng', () => {
    const s = spiral(60)
    expect(s).toHaveLength(60)
    expect(new Set(s.map((b) => b.join())).size).toBe(60)
    expect(s.some(isReserved)).toBe(false)
    expect(s.some(([bx]) => bx === RIVER_BX)).toBe(false)
  })

  const many = (k: number, label: (i: number) => string) => Array.from({ length: k }, (_, i) => sess(at(1 + (i % 28), 6 + (i % 12)) + i, 25 + (i % 4) * 20, { label: label(i) }))

  it('không công trình nào chồng nhau, không nằm trên đường/sông/công viên', () => {
    const data = many(150, (i) => ['Toán', 'Văn', 'Anh', 'Sinh', 'Sử'][i % 5])
    const { buildings } = layoutTown(data)
    expect(buildings).toHaveLength(150)
    const keys = new Set(buildings.map((b) => `${b.x},${b.y}`))
    expect(keys.size).toBe(150)
    for (const b of buildings) {
      expect(((b.x % STRIDE) + STRIDE) % STRIDE).toBeLessThan(BLOCK)
      expect(((b.y % STRIDE) + STRIDE) % STRIDE).toBeLessThan(BLOCK)
      expect(isReserved([Math.floor(b.x / STRIDE), Math.floor(b.y / STRIDE)])).toBe(false)
    }
  })
  it('ổn định: thêm phiên mới không làm xê dịch công trình cũ', () => {
    // phiên mới luôn đến sau phiên cũ
    const data = many(80, (i) => ['Toán', 'Văn', 'Anh'][i % 3]).sort((a, b) => a.end - b.end)
    const before = new Map(layoutTown(data.slice(0, 50)).buildings.map((b) => [b.session.id, `${b.x},${b.y},${b.kind}`]))
    const after = layoutTown(data).buildings
    for (const b of after) if (before.has(b.session.id)) expect(`${b.x},${b.y},${b.kind}`).toBe(before.get(b.session.id))
  })
  it('không phụ thuộc thứ tự đầu vào', () => {
    const data = many(40, (i) => (i % 2 ? 'Toán' : 'Văn'))
    const a = layoutTown(data).buildings.map((b) => `${b.session.id}@${b.x},${b.y}`).sort()
    const b = layoutTown(data.slice().reverse()).buildings.map((b) => `${b.session.id}@${b.x},${b.y}`).sort()
    expect(b).toEqual(a)
  })
  it('mỗi khu phố ở trọn trong các khối của nó; khối mới gần khối nhà', () => {
    const data = many(30, () => 'Toán').concat(many(5, () => 'Văn'))
    const { blocks, buildings } = layoutTown(data)
    const toan = blocks.filter((b) => b.district.name === 'Toán')
    expect(toan.length).toBe(Math.ceil(30 / 9))
    for (const b of buildings) {
      const own = blocks.filter((k) => k.district.key === b.district.key)
      expect(own.some((k) => Math.floor(b.x / STRIDE) === k.bx && Math.floor(b.y / STRIDE) === k.by)).toBe(true)
    }
    const [home, ...rest] = toan
    for (const r of rest) expect(Math.abs(r.bx - home.bx) + Math.abs(r.by - home.by)).toBeLessThanOrEqual(3)
  })
  it('kiểu công trình theo cấp lúc phiên kết thúc', () => {
    const s = sess(at(2, 9), 60, { label: 'Địa lý' })
    expect(layoutTown([s], {}, () => unlockedAtLevel(1)).buildings[0].kind).toBe('school')
    expect(layoutTown([s], {}, () => unlockedAtLevel(5)).buildings[0].kind).toBe('station')
  })
})

describe('tháng, mùa, ngủ đông', () => {
  it('lọc phiên theo tháng', () => {
    const data = [sess(at(30, 9, 0, 10), 25), sess(at(1, 9), 25), sess(at(31, 23), 25)]
    expect(sessionsInMonth(data, 2026, 11)).toHaveLength(2)
  })
  it('mùa theo tháng', () => {
    expect([0, 3, 6, 9, 11].map(seasonOf)).toEqual(['spring', 'summer', 'autumn', 'winter', 'winter'])
  })
  it('ngủ đông sau 3 ngày không tập trung, không tính phiên héo', () => {
    expect(isDormant([sess(at(8, 9), 25)], NOW)).toBe(false)
    expect(isDormant([sess(at(6, 9), 25)], NOW)).toBe(true)
    expect(isDormant([sess(at(6, 9), 25), sess(at(10, 9), 25, { result: 'withered' })], NOW)).toBe(true)
    expect(isDormant([], NOW)).toBe(false)
  })
})

describe('điểm và cấp', () => {
  it('công thức cấp', () => {
    expect([0, 1, 2, 3, 4, 5].map(xpToReach)).toEqual([0, 0, 100, 300, 600, 1000])
    expect(levelOf(0)).toMatchObject({ level: 1, into: 0, need: 100 })
    expect(levelOf(99).level).toBe(1)
    expect(levelOf(100).level).toBe(2)
    expect(levelOf(450)).toMatchObject({ level: 3, into: 150, need: 300, progress: 0.5 })
    expect(titleOf(1)).toBe('Xóm nhỏ')
    expect(titleOf(6)).toBe('Thị trấn')
  })
  it('điểm từ phiên, việc xong, lượt ôn; phiên bỏ dở không có điểm', () => {
    const a: Activity = {
      focus: [sess(at(9, 9), 25), sess(at(9, 10), 40, { result: 'withered' })],
      tasks: [task('x', { status: 'done', doneAt: at(9, 11) }), task('y', { status: 'todo' })],
      reviews: [at(9, 12), at(9, 12, 1)],
    }
    const { entries, total } = timeline(a, NOW)
    expect(entries.filter((e) => e.reason !== 'quest').map((e) => e.xp)).toEqual([35, 15, 1, 1])
    expect(total).toBe(52)
  })
  it('trần điểm ôn thẻ mỗi ngày nhưng nhiệm vụ vẫn đếm đủ', () => {
    const reviews = Array.from({ length: 200 }, (_, i) => at(9, 8) + i * 1000)
    const { entries, quests } = timeline({ focus: [], tasks: [], reviews }, at(9, 23))
    expect(entries.filter((e) => e.reason === 'review')).toHaveLength(150)
    expect(quests.find((q) => q.id === 'd-review')).toMatchObject({ now: 30, done: true })
    expect(quests.find((q) => q.id === 'w-review')).toMatchObject({ now: 100, done: true })
  })
})

describe('nhiệm vụ', () => {
  it('3 phiên hôm nay: thưởng một lần đúng lúc hoàn thành', () => {
    const focus = [sess(at(10, 8), 25), sess(at(10, 9), 25), sess(at(10, 10), 25), sess(at(10, 11), 25)]
    const { entries, quests } = timeline({ focus, tasks: [], reviews: [] }, NOW)
    const q = entries.filter((e) => e.quest === 'd-sessions')
    expect(q).toHaveLength(1)
    expect(q[0].t).toBe(at(10, 10))
    expect(quests.find((x) => x.id === 'd-sessions')).toMatchObject({ now: 3, done: true })
    // 100 phút → cũng xong nhiệm vụ 60 phút
    expect(quests.find((x) => x.id === 'd-minutes')?.done).toBe(true)
  })
  it('nhiệm vụ ngày làm mới mỗi ngày', () => {
    const focus = [at(9, 8), at(9, 9), at(9, 10)].map((t) => sess(t, 25))
    const { entries, quests } = timeline({ focus, tasks: [], reviews: [] }, NOW)
    expect(entries.some((e) => e.quest === 'd-sessions')).toBe(true)
    expect(quests.find((x) => x.id === 'd-sessions')).toMatchObject({ now: 0, done: false })
  })
  it('chuỗi 7 ngày; xong 5 việc trong tuần; phiên dài 90 phút', () => {
    const focus = [3, 4, 5, 6, 7, 8, 9].map((d) => sess(at(d, 9), 25)).concat(sess(at(10, 9), 95))
    const tasks = [1, 2, 3, 4, 5].map((i) => task('t' + i, { status: 'done', doneAt: at(8, 9 + i) }))
    const { quests, entries } = timeline({ focus, tasks, reviews: [] }, NOW)
    expect(quests.find((q) => q.id === 'w-streak')).toMatchObject({ now: 7, done: true })
    expect(quests.find((q) => q.id === 'w-tasks')).toMatchObject({ now: 5, done: true })
    expect(quests.find((q) => q.id === 'w-deep')?.done).toBe(true)
    // chuỗi 7 đạt vào ngày 9 (tuần 7–13/12: chuỗi tính cả các ngày tuần trước)
    expect(entries.find((e) => e.quest === 'w-streak')?.t).toBe(at(9, 9))
  })
  it('nghỉ một ngày chưa mất chuỗi hôm nay', () => {
    const focus = [3, 4, 5, 6, 7, 8, 9].map((d) => sess(at(d, 9), 25))
    expect(timeline({ focus, tasks: [], reviews: [] }, NOW).quests.find((q) => q.id === 'w-streak')?.now).toBe(7)
  })
  it('đủ danh sách nhiệm vụ ngày và tuần', () => {
    expect(QUESTS.filter((q) => q.period === 'day').length).toBeGreaterThanOrEqual(3)
    expect(QUESTS.filter((q) => q.period === 'week').length).toBeGreaterThanOrEqual(3)
  })
  it('cấp tại một thời điểm', () => {
    const focus = Array.from({ length: 10 }, (_, i) => sess(at(1 + i, 9), 50))
    const { entries } = timeline({ focus, tasks: [], reviews: [] }, NOW)
    expect(levelAt(entries, at(1, 9))).toBe(1)
    expect(levelAt(entries, at(10, 9))).toBeGreaterThan(2)
  })
})
