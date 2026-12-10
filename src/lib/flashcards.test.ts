import { describe, expect, it } from 'vitest'
import { intervalLabel, isDue, newCard, schedule, type CardState } from './flashcards'

const DAY = 86_400_000
const MIN = 60_000
const NOW = 1_800_000_000_000

const card = (p: Partial<CardState> = {}): CardState => ({ ...newCard(), ...p })

describe('schedule (SM-2 rút gọn)', () => {
  it('thẻ mới bấm Được → 1 ngày, rồi 3 ngày, rồi ivl × ease', () => {
    let c = card()
    c = schedule(c, 3, NOW)
    expect(c).toMatchObject({ reps: 1, ivl: 1, ease: 2.5, due: NOW + DAY })
    c = schedule(c, 3, NOW)
    expect(c).toMatchObject({ reps: 2, ivl: 3 })
    c = schedule(c, 3, NOW)
    expect(c).toMatchObject({ reps: 3, ivl: 8 }) // round(3 × 2.5)
    expect(c.due).toBe(NOW + 8 * DAY)
  })

  it('Dễ dài hơn Được và tăng hệ số dễ', () => {
    const c = card({ reps: 2, ivl: 10, ease: 2.5 })
    const good = schedule(c, 3, NOW)
    const easy = schedule(c, 4, NOW)
    expect(easy.ivl).toBeGreaterThan(good.ivl)
    expect(easy.ease).toBeCloseTo(2.65)
    expect(good.ease).toBe(2.5)
  })

  it('thẻ mới bấm Dễ vẫn dài hơn Được ít nhất 1 ngày', () => {
    expect(schedule(card(), 4, NOW).ivl).toBe(2)
  })

  it('Khó với thẻ mới → ôn lại sau 30 phút', () => {
    const c = schedule(card(), 2, NOW)
    expect(c.ivl).toBe(0)
    expect(c.due).toBe(NOW + 30 * MIN)
    expect(c.reps).toBe(1)
  })

  it('Khó với thẻ đã học → ivl × 1.2, giảm hệ số dễ', () => {
    const c = schedule(card({ reps: 3, ivl: 10, ease: 2.5 }), 2, NOW)
    expect(c.ivl).toBe(12)
    expect(c.ease).toBeCloseTo(2.35)
  })

  it('Học lại: về 0, đếm quên, ôn sau 10 phút', () => {
    const c = schedule(card({ reps: 4, ivl: 20, ease: 2.5, lapses: 1 }), 1, NOW)
    expect(c).toMatchObject({ reps: 0, ivl: 0, lapses: 2, due: NOW + 10 * MIN })
    expect(c.ease).toBeCloseTo(2.3)
  })

  it('Học lại thẻ mới không tính là quên', () => {
    expect(schedule(card(), 1, NOW).lapses).toBe(0)
  })

  it('hệ số dễ không xuống dưới 1.3', () => {
    let c = card({ ease: 1.35, reps: 2, ivl: 5 })
    for (let i = 0; i < 5; i++) c = schedule(c, 1, NOW)
    expect(c.ease).toBe(1.3)
    expect(schedule(card({ ease: 1.3, reps: 2, ivl: 5 }), 2, NOW).ease).toBe(1.3)
  })

  it('không sửa thẻ gốc', () => {
    const c = card({ reps: 2, ivl: 3 })
    const copy = { ...c }
    schedule(c, 4, NOW)
    expect(c).toEqual(copy)
  })
})

describe('intervalLabel', () => {
  it('hiện phút / ngày / tháng / năm', () => {
    expect(intervalLabel(card(), 1)).toBe('10 phút')
    expect(intervalLabel(card(), 2)).toBe('30 phút')
    expect(intervalLabel(card(), 3)).toBe('1 ngày')
    expect(intervalLabel(card({ reps: 5, ivl: 40, ease: 2.5 }), 3)).toBe('3 tháng')
    expect(intervalLabel(card({ reps: 5, ivl: 200, ease: 2.5 }), 3)).toBe('1.4 năm')
  })
})

describe('isDue', () => {
  it('thẻ mới luôn đến hạn; thẻ hẹn sau thì chưa', () => {
    expect(isDue(card(), NOW)).toBe(true)
    expect(isDue(card({ due: NOW + 1 }), NOW)).toBe(false)
    expect(isDue(card({ due: NOW }), NOW)).toBe(true)
  })
})
