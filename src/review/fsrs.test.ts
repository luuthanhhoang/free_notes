import { describe, expect, it } from 'vitest'
import { DAY, MIN, dayNum, dayStart, easeToD, forget, forgetting, fuzz, gradeLabel, migrate, previewAll, rawInterval, retrievability, review, type Sched } from './fsrs'

// 10:00 sáng giờ địa phương — tránh mốc đổi ngày 4h
const NOW = new Date(2027, 0, 15, 10, 0, 0).getTime()
const fresh = (p: Partial<Sched> = {}): Sched => ({ due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, ...p })
const at = (days: number) => NOW + days * DAY

describe('ngày ôn (đổi ngày lúc 4h sáng)', () => {
  it('3h sáng vẫn thuộc ngày hôm trước, 5h sáng là ngày mới', () => {
    const d3 = new Date(2027, 0, 15, 3).getTime()
    const d5 = new Date(2027, 0, 15, 5).getTime()
    expect(dayNum(d5) - dayNum(d3)).toBe(1)
    expect(dayStart(dayNum(d5))).toBe(new Date(2027, 0, 15, 4).getTime())
  })
})

describe('công thức FSRS-6', () => {
  it('với độ bền S, sau S ngày còn nhớ 90%', () => {
    expect(forgetting(10, 10)).toBeCloseTo(0.9, 5)
    expect(rawInterval(10, 0.9)).toBeCloseTo(10, 5)
  })
  it('muốn nhớ nhiều hơn → khoảng cách ngắn hơn', () => {
    expect(rawInterval(10, 0.95)).toBeLessThan(rawInterval(10, 0.9))
  })
})

describe('thẻ mới và bước học', () => {
  it('Học lại → 1 phút, Khó → ~6 phút, Được → 10 phút, Dễ → ra trường ngay', () => {
    const [again, hard, good, easy] = previewAll(fresh(), NOW, { seed: 'a' })
    expect(again.due - NOW).toBe(1 * MIN)
    expect(again.st).toBe(1)
    expect(hard.due - NOW).toBe(5.5 * MIN)
    expect(good.due - NOW).toBe(10 * MIN)
    expect(good).toMatchObject({ st: 1, step: 1, ivl: 0 })
    expect(easy.st).toBe(2)
    expect(easy.ivl).toBeGreaterThanOrEqual(3)
    expect(easy.due).toBe(dayStart(dayNum(NOW) + easy.ivl))
  })

  it('Được hai lần → ra trường, ôn sau vài ngày; Dễ dài hơn Được', () => {
    const s1 = review(fresh(), 3, NOW, { seed: 'b' })
    const s2 = review(s1, 3, NOW + 10 * MIN, { seed: 'b' })
    expect(s2.st).toBe(2)
    expect(s2.ivl).toBeGreaterThanOrEqual(1)
    expect(s2.ivl).toBeLessThanOrEqual(4)
    const e = review(s1, 4, NOW + 10 * MIN, { seed: 'b' })
    expect(e.ivl).toBeGreaterThan(s2.ivl)
  })

  it('ghi lần ôn đầu (fr), lần ôn gần nhất (lr), đánh dấu FSRS', () => {
    const s = review(fresh(), 3, NOW)
    expect(s).toMatchObject({ fr: NOW, lr: NOW, reps: 1, v: 2, fd: s.due })
    const s2 = review(s, 3, NOW + 10 * MIN)
    expect(s2.fr).toBe(NOW)
    expect(s2.lr).toBe(NOW + 10 * MIN)
  })

  it('không sửa thẻ gốc', () => {
    const c = fresh()
    const copy = { ...c }
    review(c, 4, NOW)
    expect(c).toEqual(copy)
  })
})

describe('thẻ đang ôn', () => {
  const graduated = () => review(review(fresh(), 3, NOW, { seed: 'x' }), 3, NOW + 10 * MIN, { seed: 'x' })

  it('đúng hạn bấm Được → khoảng cách tăng; Khó ≤ Được < Dễ', () => {
    const c = graduated()
    const t = c.due + 2 * 3_600_000
    const [again, hard, good, easy] = previewAll(c, t, { seed: 'x' })
    expect(good.ivl).toBeGreaterThan(c.ivl)
    expect(hard.ivl).toBeLessThanOrEqual(good.ivl)
    expect(easy.ivl).toBeGreaterThan(good.ivl)
    expect(again).toMatchObject({ st: 3, lapses: 1, ivl: 0 })
    expect(again.due - t).toBe(10 * MIN)
    expect(again.s!).toBeLessThan(c.s!)
  })

  it('quên rồi học lại xong → ra trường với khoảng cách ngắn hơn trước', () => {
    let c = graduated()
    for (let i = 0; i < 3; i++) c = review(c, 3, c.due + MIN, { seed: 'y' })
    const before = c.ivl
    const lapse = review(c, 1, c.due + MIN, { seed: 'y' })
    const back = review(lapse, 3, lapse.due + MIN, { seed: 'y' })
    expect(back.st).toBe(2)
    expect(back.ivl).toBeLessThan(before)
    expect(back.lapses).toBe(1)
  })

  it('độ khó tăng khi Học lại, giảm khi Dễ, luôn trong [1, 10]', () => {
    let c = graduated()
    const d0 = c.d!
    const hardC = review(c, 1, c.due + MIN)
    expect(hardC.d!).toBeGreaterThan(d0)
    const easyC = review(c, 4, c.due + MIN)
    expect(easyC.d!).toBeLessThan(d0)
    for (let i = 0; i < 30; i++) c = review(c, 1, c.due + MIN)
    expect(c.d!).toBeLessThanOrEqual(10)
  })

  it('khoảng cách xem trước trùng với kết quả thật (xáo cố định theo thẻ)', () => {
    const c = graduated()
    const t = c.due + MIN
    const p = previewAll(c, t, { seed: 'card1' })
    expect(review(c, 3, t, { seed: 'card1' }).ivl).toBe(p[2].ivl)
    expect(gradeLabel(p[0], t)).toBe('10 phút')
  })

  it('không vượt quá khoảng cách tối đa', () => {
    let c = graduated()
    for (let i = 0; i < 40; i++) c = review(c, 4, c.due + MIN)
    expect(c.ivl).toBeLessThanOrEqual(36500)
  })
})

describe('xáo khoảng cách', () => {
  it('dưới 3 ngày không xáo; trên đó lệch tối đa ~7% ở 100 ngày', () => {
    expect(fuzz(2, 's', 36500)).toBe(2)
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const v = fuzz(100, seed, 36500)
      expect(v).toBeGreaterThanOrEqual(93)
      expect(v).toBeLessThanOrEqual(107)
    }
  })
})

describe('chuyển đổi thẻ SM-2 cũ', () => {
  it('thẻ chưa ôn → thẻ mới', () => {
    expect(migrate(fresh())).toMatchObject({ v: 2, st: 0, due: 0, fd: 0 })
  })

  it('thẻ đã ôn → trạng thái ôn: độ bền = khoảng cách, độ khó từ hệ số dễ, giữ hạn cũ', () => {
    const due = at(5)
    const m = migrate(fresh({ reps: 4, ivl: 20, ease: 2.5, lapses: 1, due }))
    expect(m).toMatchObject({ v: 2, st: 2, s: 20, d: 5, due, ivl: 20, reps: 4, lapses: 1, fd: due })
    expect(m.lr).toBe(due - 20 * DAY)
    expect(retrievability(m, due)!).toBeCloseTo(0.9, 2)
  })

  it('hệ số dễ thấp → khó hơn; cao → dễ hơn', () => {
    expect(easeToD(1.3)).toBeCloseTo(9)
    expect(easeToD(2.5)).toBeCloseTo(5)
    expect(easeToD(3.5)).toBeLessThan(5)
  })

  it('thẻ đang học lại (Học lại trong SM-2) → học lại, đúng hạn cũ', () => {
    const m = migrate(fresh({ reps: 0, ivl: 0, lapses: 2, due: at(0) + 10 * MIN, ease: 2.1 }))
    expect(m).toMatchObject({ st: 3, step: 0, due: at(0) + 10 * MIN })
  })

  it('thẻ mới bấm Khó trong SM-2 (30 phút) → đang học', () => {
    expect(migrate(fresh({ reps: 1, ivl: 0, due: at(0) + 30 * MIN }))).toMatchObject({ st: 1 })
  })

  it('chấm thẻ cũ: giữ đủ trường SM-2 để máy chưa cập nhật vẫn đọc được', () => {
    const old = fresh({ reps: 3, ivl: 10, ease: 2.5, due: NOW - DAY })
    const n = review(old, 3, NOW)
    expect(n.ivl).toBeGreaterThan(10)
    expect(n.reps).toBe(4)
    expect(n.due).toBe(dayStart(dayNum(NOW) + n.ivl))
    expect(n.ease).toBeGreaterThanOrEqual(1.3)
  })

  it('thẻ FSRS bị máy cũ (SM-2) chấm sau đó → dựng lại từ lịch SM-2 mới nhất', () => {
    const f = review(fresh({ reps: 3, ivl: 10, ease: 2.5, due: NOW - DAY }), 3, NOW)
    // máy cũ chấm: đổi due/ivl/reps, giữ nguyên các trường FSRS
    const sm2 = { ...f, ivl: 50, due: at(50), reps: f.reps + 1 }
    const m = migrate(sm2)
    expect(m).toMatchObject({ st: 2, s: 50, ivl: 50, due: at(50), fd: at(50) })
    expect(m.d).toBe(f.d)
  })

  it('chuyển đổi hai lần cho cùng kết quả', () => {
    const c = fresh({ reps: 2, ivl: 6, ease: 2.36, due: at(3) })
    expect(migrate(migrate(c))).toEqual(migrate(c))
  })
})

describe('quên thẻ', () => {
  it('về thẻ mới, giữ số lần quên', () => {
    const c = review(fresh({ reps: 3, ivl: 10, lapses: 2, due: NOW }), 3, NOW)
    expect(forget(c)).toMatchObject({ st: 0, due: 0, reps: 0, lapses: 2 })
    expect(migrate(forget(c)).st).toBe(0)
  })
})
