import { describe, expect, it } from 'vitest'
import { dayKey, occurrences, type StudyEvent } from './planner'
import { calendarIcs, daysUntil, detachOccurrence, findFreeSlot, idFromUid, layoutColumns, monthGrid, parseIcs, parseIcsDate, shiftSeries, taskMinutes, taskStart } from './schedule'

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const H = 3_600_000
const ev = (p: Partial<StudyEvent>): StudyEvent => ({ id: 'e', title: 'Học', start: at(2026, 12, 1, 19), minutes: 60, repeat: 'none', remind: null, color: '#000', ...p })

describe('layoutColumns', () => {
  it('khối trùng giờ chia cột, khối rời nhau một cột', () => {
    const r = layoutColumns([
      { id: 'a', start: 0, end: 2 * H },
      { id: 'b', start: H, end: 3 * H },
      { id: 'c', start: 2 * H, end: 4 * H },
      { id: 'd', start: 5 * H, end: 6 * H },
    ])
    const by = Object.fromEntries(r.map((x) => [x.item.id, [x.col, x.cols]]))
    expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] })
  })
})

describe('findFreeSlot', () => {
  const from = at(2026, 12, 9, 8, 7)
  it('tránh khoảng bận, làm tròn 15 phút', () => {
    const busy = [{ start: at(2026, 12, 9, 8), end: at(2026, 12, 9, 9, 50) }]
    expect(findFreeSlot(busy, from, 60)).toBe(at(2026, 12, 9, 10))
  })
  it('khoảng trống quá ngắn thì tìm tiếp', () => {
    const busy = [
      { start: at(2026, 12, 9, 8, 0), end: at(2026, 12, 9, 9) },
      { start: at(2026, 12, 9, 9, 30), end: at(2026, 12, 9, 12) },
    ]
    expect(findFreeSlot(busy, from, 45)).toBe(at(2026, 12, 9, 12))
  })
  it('hết giờ trong ngày thì sang sáng hôm sau', () => {
    expect(findFreeSlot([], at(2026, 12, 9, 21, 30), 60)).toBe(at(2026, 12, 10, 7))
  })
  it('không còn chỗ trong số ngày cho phép → null', () => {
    expect(findFreeSlot([{ start: 0, end: at(2027, 1, 1) }], from, 30, { days: 2 })).toBeNull()
  })
})

describe('dời chuỗi', () => {
  it('dời sang ngày khác: các thứ và buổi đã bỏ dời theo', () => {
    const e = ev({ repeat: 'weekly', days: [2, 4], skip: [at(2026, 12, 3, 19)] })
    const p = shiftSeries(e, 24 * H + H)
    expect(p.start).toBe(at(2026, 12, 2, 20))
    expect(p.days).toEqual([3, 5])
    expect(p.skip).toEqual([at(2026, 12, 4, 20)])
  })
  it('CN + 1 ngày → T2', () => {
    expect(shiftSeries(ev({ start: at(2026, 12, 6, 9), repeat: 'weekly', days: [0] }), 24 * H).days).toEqual([1])
  })
  it('tách một buổi khỏi chuỗi', () => {
    const e = ev({ repeat: 'daily' })
    const r = detachOccurrence(e, at(2026, 12, 3, 19), at(2026, 12, 3, 20), 90)
    expect(r.patch.skip).toEqual([at(2026, 12, 3, 19)])
    expect(r.single).toMatchObject({ start: at(2026, 12, 3, 20), minutes: 90, repeat: 'none' })
    const merged = { ...e, ...r.patch }
    expect(occurrences(merged, at(2026, 12, 3), at(2026, 12, 4))).toEqual([])
  })
})

describe('lịch tháng & tiện ích', () => {
  it('lưới tháng 42 ngày bắt đầu từ thứ Hai', () => {
    const g = monthGrid(at(2026, 12, 15))
    expect(g).toHaveLength(42)
    expect(dayKey(g[0])).toBe('2026-11-30')
    expect(g[0].getDay()).toBe(1)
  })
  it('daysUntil theo ngày lịch', () => {
    expect(daysUntil(at(2026, 12, 12, 7), at(2026, 12, 9, 23))).toBe(3)
  })
  it('taskStart', () => {
    expect(taskStart({ due: '2026-12-09', dueTime: '09:30' })).toBe(at(2026, 12, 9, 9, 30))
    expect(taskStart({ due: '2026-12-09' })).toBeNull()
  })
})

describe('.ics', () => {
  it('parseIcsDate: UTC, giờ máy, cả ngày', () => {
    expect(parseIcsDate('20261209T010000Z')).toEqual({ t: Date.UTC(2026, 11, 9, 1), allDay: false })
    expect(parseIcsDate('20261209T080000')).toEqual({ t: at(2026, 12, 9, 8), allDay: false })
    expect(parseIcsDate('20261209')).toEqual({ t: at(2026, 12, 9), allDay: true })
    expect(parseIcsDate('abc')).toBeNull()
  })

  it('đọc thời khoá biểu lặp tuần từ lịch trường', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:abc@school',
      'DTSTART;TZID=Asia/Ho_Chi_Minh:20261207T073000',
      'DTEND;TZID=Asia/Ho_Chi_Minh:20261207T091500',
      'SUMMARY:Giải tích 2\\, nhóm 3',
      'LOCATION:Phòng B1-203',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TH;COUNT=4',
      'EXDATE;TZID=Asia/Ho_Chi_Minh:20261210T073000',
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:exam',
      'DTSTART;VALUE=DATE:20270105',
      'SUMMARY:Thi cuối kỳ Vật lý',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const [a, b] = parseIcs(text)
    expect(a.uid).toBe('abc@school')
    expect(a.event).toMatchObject({ title: 'Giải tích 2, nhóm 3', place: 'Phòng B1-203', start: at(2026, 12, 7, 7, 30), minutes: 105, repeat: 'weekly', days: [1, 4], remind: 15, skip: [at(2026, 12, 10, 7, 30)] })
    // COUNT=4: 7/12, 10/12, 14/12, 17/12
    expect(dayKey(a.event.until!)).toBe('2026-12-17')
    expect(b.event).toMatchObject({ title: 'Thi cuối kỳ Vật lý', type: 'exam', start: at(2027, 1, 5, 8), repeat: 'none', remind: null })
  })

  it('xuất rồi đọc lại giữ nguyên buổi học', () => {
    const e = ev({ id: 'x1', title: 'Hoá; lab', repeat: 'weekly', days: [2, 4], until: at(2027, 1, 31), place: 'C2', remind: 10, type: 'exam' })
    const [back] = parseIcs(calendarIcs([e]))
    expect(back.uid).toBe('x1@muc')
    expect(back.event).toMatchObject({ title: 'Hoá; lab', start: e.start, minutes: 60, repeat: 'weekly', days: [2, 4], place: 'C2', remind: 10, type: 'exam' })
    expect(dayKey(back.event.until!)).toBe('2027-01-31')
  })

  it('dòng gập và sự kiện bị huỷ', () => {
    const text = 'BEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261209T010000Z\r\nDURATION:PT1H30M\r\nSUMMARY:Một tiêu đề rất\r\n  dài\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:2\r\nSTATUS:CANCELLED\r\nDTSTART:20261209T010000Z\r\nEND:VEVENT'
    const r = parseIcs(text)
    expect(r).toHaveLength(1)
    expect(r[0].event).toMatchObject({ title: 'Một tiêu đề rất dài', minutes: 90 })
  })

  it('idFromUid ổn định và hợp lệ', () => {
    expect(idFromUid('abc@school')).toBe(idFromUid('abc@school'))
    expect(idFromUid('abc@school')).not.toBe(idFromUid('abd@school'))
    expect(idFromUid('x')).toMatch(/^ics-[\w]+$/)
  })
})

describe('taskMinutes', () => {
  it('ưu tiên phút đã đặt, rồi số phiên × 25, mặc định 30', () => {
    expect(taskMinutes({ minutes: 45, estimate: 4 })).toBe(45)
    expect(taskMinutes({ estimate: 2 })).toBe(50)
    expect(taskMinutes({})).toBe(30)
  })
})
