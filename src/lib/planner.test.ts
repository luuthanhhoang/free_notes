import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dayKey, occurrences, parseQuick, to24, startOfWeek, type StudyEvent } from './planner'

// Thứ Tư 9/12/2026, 10:00 giờ máy (Asia/Ho_Chi_Minh, đặt trong setup)
const NOW = new Date(2026, 11, 9, 10, 0)
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const DAY = 86_400_000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('parseQuick', () => {
  it('ví dụ đầy đủ: ngày, giờ, nhãn, độ ưu tiên', () => {
    expect(parseQuick('Ôn chương 3 mai 9h #Toán !1')).toEqual({
      title: 'Ôn chương 3',
      due: '2026-12-10',
      dueTime: '09:00',
      priority: 3,
      tags: ['Toán'],
      listName: undefined,
    })
  })

  it('chỉ có tiêu đề', () => {
    expect(parseQuick('  Đọc sách   chương 2 ')).toMatchObject({ title: 'Đọc sách chương 2', due: undefined, dueTime: undefined, tags: [] })
  })

  it('có giờ mà không có ngày → hôm nay', () => {
    expect(parseQuick('Nộp bài 21:15')).toMatchObject({ title: 'Nộp bài', due: '2026-12-09', dueTime: '21:15' })
    expect(parseQuick('Gọi điện 9h30')).toMatchObject({ dueTime: '09:30' })
  })

  it('giờ không hợp lệ thì giữ nguyên trong tiêu đề', () => {
    expect(parseQuick('Mã 25h')).toMatchObject({ title: 'Mã 25h', dueTime: undefined })
  })

  it.each([
    ['hôm nay', '2026-12-09'],
    ['hom nay', '2026-12-09'],
    ['ngày mai', '2026-12-10'],
    ['ngày kia', '2026-12-11'],
    ['mốt', '2026-12-11'],
    ['tuần sau', '2026-12-14'],
  ])('từ chỉ ngày "%s"', (word, due) => {
    expect(parseQuick(`Làm bài ${word}`)).toMatchObject({ title: 'Làm bài', due })
  })

  it.each([
    ['t2', '2026-12-14'],
    ['thứ hai', '2026-12-14'],
    ['thứ 6', '2026-12-11'],
    ['thứ năm', '2026-12-10'],
    ['cn', '2026-12-13'],
    ['chủ nhật', '2026-12-13'],
    ['t4', '2026-12-16'], // hôm nay là T4 → tuần sau
  ])('thứ trong tuần "%s"', (word, due) => {
    expect(parseQuick(`Họp nhóm ${word}`)).toMatchObject({ title: 'Họp nhóm', due })
  })

  it('ngày dạng d/m: còn tới trong năm nay, đã qua thì sang năm', () => {
    expect(parseQuick('Thi 12/12')).toMatchObject({ title: 'Thi', due: '2026-12-12' })
    expect(parseQuick('Thi 9/12')).toMatchObject({ due: '2026-12-09' })
    expect(parseQuick('Thi 5/12')).toMatchObject({ due: '2027-12-05' })
    expect(parseQuick('Thi 3/1/2028')).toMatchObject({ due: '2028-01-03' })
  })

  it('danh sách và nhiều nhãn', () => {
    expect(parseQuick('Viết luận @Trường #văn #nộp-gấp !3')).toEqual({
      title: 'Viết luận',
      due: undefined,
      dueTime: undefined,
      priority: 1,
      tags: ['văn', 'nộp-gấp'],
      listName: 'Trường',
    })
  })

  it('dấu # và ! dính trong chữ không bị tách', () => {
    expect(parseQuick('Học C#!')).toMatchObject({ title: 'Học C#!', tags: [], priority: undefined })
  })
})

describe('occurrences', () => {
  const ev = (p: Partial<StudyEvent>): StudyEvent => ({
    id: 'e',
    title: 'Học',
    start: at(2026, 12, 1, 19), // Thứ Ba 1/12 19:00
    minutes: 60,
    repeat: 'none',
    remind: null,
    color: '#000',
    ...p,
  })
  const days = (ts: number[]) => ts.map((t) => `${dayKey(t)} ${new Date(t).toTimeString().slice(0, 5)}`)

  it('không lặp: chỉ khi nằm trong khoảng', () => {
    const e = ev({})
    expect(occurrences(e, at(2026, 12, 1), at(2026, 12, 2))).toEqual([e.start])
    expect(occurrences(e, at(2026, 12, 2), at(2026, 12, 3))).toEqual([])
  })

  it('không lặp: buổi đang diễn ra lúc đầu khoảng vẫn được tính, buổi đã xong thì không', () => {
    const e = ev({})
    expect(occurrences(e, at(2026, 12, 1, 19, 30), at(2026, 12, 2))).toEqual([e.start])
    expect(occurrences(e, at(2026, 12, 1, 20), at(2026, 12, 2))).toEqual([])
  })

  it('hằng ngày trong một tuần, giữ đúng giờ', () => {
    const r = occurrences(ev({ repeat: 'daily' }), startOfWeek(NOW).getTime(), startOfWeek(NOW).getTime() + 7 * DAY)
    expect(days(r)).toEqual([
      '2026-12-07 19:00',
      '2026-12-08 19:00',
      '2026-12-09 19:00',
      '2026-12-10 19:00',
      '2026-12-11 19:00',
      '2026-12-12 19:00',
      '2026-12-13 19:00',
    ])
  })

  it('không có buổi nào trước ngày bắt đầu', () => {
    const r = occurrences(ev({ repeat: 'daily', start: at(2026, 12, 10, 8) }), at(2026, 12, 7), at(2026, 12, 14))
    expect(days(r)).toEqual(['2026-12-10 08:00', '2026-12-11 08:00', '2026-12-12 08:00', '2026-12-13 08:00'])
  })

  it('ngày thường bỏ T7, CN', () => {
    const r = occurrences(ev({ repeat: 'weekdays' }), at(2026, 12, 7), at(2026, 12, 14))
    expect(r.map((t) => new Date(t).getDay())).toEqual([1, 2, 3, 4, 5])
  })

  it('hằng tuần: mặc định theo thứ của buổi đầu, hoặc theo các thứ đã chọn', () => {
    expect(days(occurrences(ev({ repeat: 'weekly' }), at(2026, 12, 1), at(2026, 12, 22)))).toEqual([
      '2026-12-01 19:00',
      '2026-12-08 19:00',
      '2026-12-15 19:00',
    ])
    const r = occurrences(ev({ repeat: 'weekly', days: [1, 3] }), at(2026, 12, 7), at(2026, 12, 14))
    expect(days(r)).toEqual(['2026-12-07 19:00', '2026-12-09 19:00'])
  })

  it('lặp tới ngày `until` (tính cả ngày đó)', () => {
    const r = occurrences(ev({ repeat: 'daily', until: at(2026, 12, 3) }), at(2026, 12, 1), at(2026, 12, 10))
    expect(days(r)).toEqual(['2026-12-01 19:00', '2026-12-02 19:00', '2026-12-03 19:00'])
  })

  it('bỏ các buổi trong `skip`', () => {
    const r = occurrences(ev({ repeat: 'daily', skip: [at(2026, 12, 2, 19)] }), at(2026, 12, 1), at(2026, 12, 4))
    expect(days(r)).toEqual(['2026-12-01 19:00', '2026-12-03 19:00'])
  })

  it('buổi lặp đang diễn ra lúc đầu khoảng vẫn được tính', () => {
    const r = occurrences(ev({ repeat: 'daily' }), at(2026, 12, 5, 19, 30), at(2026, 12, 6))
    expect(days(r)).toEqual(['2026-12-05 19:00'])
  })

  it('giữ giờ địa phương khi qua ngày đổi giờ mùa hè', () => {
    const prev = process.env.TZ
    process.env.TZ = 'Europe/Berlin'
    try {
      const start = new Date(2026, 2, 27, 9).getTime() // 27/3, đổi giờ đêm 29/3
      const r = occurrences(ev({ repeat: 'daily', start }), start, new Date(2026, 2, 31).getTime())
      expect(r.map((t) => new Date(t).getHours())).toEqual([9, 9, 9, 9])
    } finally {
      process.env.TZ = prev
    }
  })
})

describe('parseQuick — lặp lại & thời lượng', () => {
  it('hằng ngày / mỗi tuần / hằng tháng; chưa có ngày thì lấy hôm nay', () => {
    expect(parseQuick('Học từ vựng hằng ngày 21h')).toMatchObject({ title: 'Học từ vựng', repeat: { every: 'day' }, due: '2026-12-09', dueTime: '21:00' })
    expect(parseQuick('Dọn bàn mỗi tuần')).toMatchObject({ title: 'Dọn bàn', repeat: { every: 'week' } })
    expect(parseQuick('Đóng học phí hằng tháng')).toMatchObject({ repeat: { every: 'month' } })
    expect(parseQuick('Chạy bộ ngày thường')).toMatchObject({ title: 'Chạy bộ', repeat: { every: 'weekday' }, due: '2026-12-09' })
  })

  it('mỗi T2 T5 → lặp tuần các thứ đó, hạn là thứ gần nhất', () => {
    expect(parseQuick('Nộp nhật ký mỗi T2 T5')).toMatchObject({ title: 'Nộp nhật ký', repeat: { every: 'week', days: [1, 4] }, due: '2026-12-10' })
    expect(parseQuick('Họp lớp hằng thứ 4')).toMatchObject({ title: 'Họp lớp', repeat: { every: 'week', days: [3] }, due: '2026-12-09' })
  })

  it('thời lượng 30p, 1 tiếng', () => {
    expect(parseQuick('Ôn hoá 45p mai')).toMatchObject({ title: 'Ôn hoá', minutes: 45, due: '2026-12-10' })
    expect(parseQuick('Đọc sách 1 tiếng')).toMatchObject({ title: 'Đọc sách', minutes: 60 })
  })

  it('“mai” trong “mỗi ngày” không bị hiểu nhầm, không có từ khoá thì không có repeat', () => {
    expect(parseQuick('Uống nước mỗi ngày')).toMatchObject({ due: '2026-12-09' })
    expect(parseQuick('Đọc sách')).not.toHaveProperty('repeat')
  })
})

describe('parseQuick — giờ theo buổi', () => {
  it.each([
    ['Day Writing 1h chiều', '13:00'],
    ['Họp nhóm 3h30 chiều', '15:30'],
    ['Họp nhóm 3 giờ 30 chiều', '15:30'],
    ['Chạy bộ 9h sáng', '09:00'],
    ['Xem phim 7h tối', '19:00'],
    ['Ăn với Lan 12h trưa', '12:00'],
    ['Ăn với Lan 11h30 trưa', '11:30'],
    ['Gọi mẹ 8pm', '20:00'],
    ['Gọi mẹ 8 pm', '20:00'],
    ['Gọi mẹ 8:30am', '08:30'],
    ['Gọi mẹ 8:30 PM', '20:30'],
    ['Gọi mẹ 12am', '00:00'],
    ['Ngủ 11h đêm', '23:00'],
    ['Ôn bài lúc 2h chiều', '14:00'],
    ['Nộp bài 9g30', '09:30'],
  ])('%s → %s và bỏ khỏi tiêu đề', (input, time) => {
    const r = parseQuick(input)
    expect(r.dueTime).toBe(time)
    expect(r.title).not.toMatch(/\d|sáng|trưa|chiều|tối|đêm|am|pm|lúc/i)
  })

  it('giờ trần 1–6 hiểu là chiều, 7–12 giữ nguyên', () => {
    expect(parseQuick('Day Writing 1h').dueTime).toBe('13:00')
    expect(parseQuick('Viết 6h').dueTime).toBe('18:00')
    expect(parseQuick('Tập 7h').dueTime).toBe('07:00')
    expect(parseQuick('Học 12h').dueTime).toBe('12:00')
    expect(parseQuick('Thức 0h').dueTime).toBe('00:00')
  })

  it('kết hợp ngày, buổi, nhãn', () => {
    expect(parseQuick('Ôn thi mai 3h chiều #Toán')).toMatchObject({ title: 'Ôn thi', due: '2026-12-10', dueTime: '15:00', tags: ['Toán'] })
  })

  it('chữ buổi đứng riêng không có giờ thì giữ trong tiêu đề', () => {
    expect(parseQuick('Đi dạo buổi chiều')).toMatchObject({ title: 'Đi dạo buổi chiều', dueTime: undefined })
  })
})

describe('to24', () => {
  it('giờ không hợp lệ', () => {
    expect(to24(25)).toBeNull()
    expect(to24(15, 'sáng')).toBeNull()
  })
})
