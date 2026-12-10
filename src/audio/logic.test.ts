import { describe, expect, it } from 'vitest'
import {
  bandAverage,
  collectTags,
  defaultTitle,
  downsample,
  fillerCount,
  filterMemos,
  fmtTenths,
  fmtTime,
  joinTranscript,
  loopTarget,
  markSegment,
  nextLoopStep,
  normSpan,
  normalizeTag,
  parseTags,
  playRange,
  practicePhase,
  purgeDue,
  rmsLevels,
  silentRanges,
  silenceTotal,
  skipTarget,
  wordsPerMinute,
} from './logic'

describe('định dạng thời gian', () => {
  it('phút:giây và giờ', () => {
    expect(fmtTime(0)).toBe('0:00')
    expect(fmtTime(83_000)).toBe('1:23')
    expect(fmtTime(3_723_000)).toBe('1:02:03')
    expect(fmtTime(-5)).toBe('0:00')
  })
  it('phần mười giây khi đang ghi', () => {
    expect(fmtTenths(7_450)).toBe('0:07,4')
    expect(fmtTenths(61_000)).toBe('1:01,0')
  })
})

describe('tên và thẻ', () => {
  it('tên mặc định theo giờ hoặc theo trang', () => {
    const ts = new Date(2026, 11, 10, 14, 5).getTime()
    expect(defaultTitle(ts)).toBe('Ghi âm 14:05 · 10/12')
    expect(defaultTitle(ts, 'IELTS Part 2')).toBe('IELTS Part 2 · 14:05')
  })
  it('chuẩn hoá và tách thẻ, không trùng', () => {
    expect(normalizeTag('  #IELTS  Part 2 ')).toBe('ielts-part-2')
    expect(parseTags('ielts, part 2 #speaking', ['ielts'])).toEqual(['ielts', 'part-2', 'speaking'])
    expect(parseTags(' , #')).toEqual([])
  })
})

describe('lọc bản ghi', () => {
  const memos = [
    { id: 'a', title: 'Luyện nói chủ đề Du lịch', tags: ['ielts'], createdAt: 1, promptId: 'p1' },
    { id: 'b', title: 'Bài giảng hoá', tags: ['hoa'], createdAt: 3, favorite: true },
    { id: 'c', title: 'Cũ', createdAt: 2, trashedAt: 10 },
    { id: 'd', title: 'Ghi chú', transcript: 'I usually travel by train', createdAt: 4 },
  ]
  it('mới nhất trước, ẩn bản đã xoá', () => {
    expect(filterMemos(memos).map((m) => m.id)).toEqual(['d', 'b', 'a'])
  })
  it('tìm không dấu, mọi từ phải khớp, tìm cả phiên âm', () => {
    expect(filterMemos(memos, { q: 'du lich' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMemos(memos, { q: 'TRAIN usually' }).map((m) => m.id)).toEqual(['d'])
    expect(filterMemos(memos, { q: 'hoa giang' }).map((m) => m.id)).toEqual(['b'])
  })
  it('theo thẻ và theo chế độ xem', () => {
    expect(filterMemos(memos, { tag: 'ielts' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMemos(memos, { view: 'favorite' }).map((m) => m.id)).toEqual(['b'])
    expect(filterMemos(memos, { view: 'practice' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMemos(memos, { view: 'trash' }).map((m) => m.id)).toEqual(['c'])
  })
  it('thẻ dùng nhiều nhất trước, bỏ bản đã xoá', () => {
    expect(collectTags([{ tags: ['b', 'a'] }, { tags: ['a'] }, { tags: ['z'], trashedAt: 1 }])).toEqual(['a', 'b'])
  })
  it('xoá hẳn sau 30 ngày trong thùng rác', () => {
    const now = 100 * 86_400_000
    const list = [{ trashedAt: now - 31 * 86_400_000 }, { trashedAt: now - 2 * 86_400_000 }, { trashedAt: null }]
    expect(purgeDue(list, now)).toEqual([list[0]])
  })
})

describe('dạng sóng và khoảng lặng', () => {
  it('RMS theo ô thời gian', () => {
    const sr = 1000
    const s = new Float32Array(2000)
    for (let i = 1000; i < 2000; i++) s[i] = i % 2 ? 0.5 : -0.5
    const lv = rmsLevels(s, sr, 500)
    expect(lv).toHaveLength(4)
    expect(lv[0]).toBe(0)
    expect(lv[3]).toBeCloseTo(0.5)
  })
  it('gộp cột lấy đỉnh và chuẩn hoá về 0–1', () => {
    expect(downsample([0.1, 0.2, 0.4, 0.1], 2)).toEqual([0.5, 1])
    expect(downsample([0.3], 10)).toEqual([1])
    expect(downsample([], 5)).toEqual([])
  })
  it('tìm khoảng lặng dài, chừa đệm hai đầu, bỏ khoảng ngắn', () => {
    // 50 ms mỗi ô: nói 1 s, lặng 2 s, nói 0,5 s, lặng 0,3 s (quá ngắn), nói 1 s
    const lv = [...Array(20).fill(0.5), ...Array(40).fill(0.001), ...Array(10).fill(0.4), ...Array(6).fill(0.001), ...Array(20).fill(0.5)]
    const r = silentRanges(lv, 50)
    expect(r).toEqual([[1200, 2800]])
    expect(silenceTotal(r)).toBe(1600)
  })
  it('nhảy qua khoảng lặng khi đang ở giữa', () => {
    const r: [number, number][] = [
      [1000, 3000],
      [5000, 6000],
    ]
    expect(skipTarget(500, r)).toBeNull()
    expect(skipTarget(1500, r)).toBe(3000)
    expect(skipTarget(2990, r)).toBeNull()
    expect(skipTarget(5200, r)).toBe(6000)
  })
})

describe('lặp đoạn và cắt', () => {
  it('chuẩn hoá đoạn: đảo chiều, kẹp trong độ dài, đủ dài tối thiểu', () => {
    expect(normSpan(5000, 2000, 10_000)).toEqual({ a: 2000, b: 5000 })
    expect(normSpan(-10, 20_000, 10_000)).toEqual({ a: 0, b: 10_000 })
    expect(normSpan(9900, 9950, 10_000)).toEqual({ a: 9500, b: 10_000 })
    expect(normSpan(0, 0, 0)).toBeNull()
  })
  it('vượt cuối đoạn lặp thì quay về đầu', () => {
    const loop = { a: 2000, b: 4000 }
    expect(loopTarget(3000, loop)).toBeNull()
    expect(loopTarget(4000, loop)).toBe(2000)
    expect(loopTarget(500, loop)).toBe(2000)
    expect(loopTarget(500, null)).toBeNull()
  })
  it('bấm Lặp ba lần: đặt A, đặt B, bỏ', () => {
    let s: { a: number | null; loop: { a: number; b: number } | null } = { a: null, loop: null }
    s = nextLoopStep(s, 3000, 10_000)
    expect(s).toEqual({ a: 3000, loop: null })
    s = nextLoopStep(s, 1000, 10_000)
    expect(s).toEqual({ a: null, loop: { a: 1000, b: 3000 } })
    expect(nextLoopStep(s, 0, 10_000)).toEqual({ a: null, loop: null })
  })
  it('đoạn giữa hai mốc', () => {
    expect(markSegment([4000, 1000], 2500, 9000)).toEqual({ a: 1000, b: 4000 })
    expect(markSegment([4000], 6000, 9000)).toEqual({ a: 4000, b: 9000 })
  })
  it('vùng phát sau khi cắt', () => {
    expect(playRange(10_000)).toEqual({ a: 0, b: 10_000 })
    expect(playRange(10_000, { start: 1000, end: 8000 })).toEqual({ a: 1000, b: 8000 })
  })
})

describe('luyện nói', () => {
  it('chuẩn bị 60 s rồi nói 120 s', () => {
    expect(practicePhase(0, 60_000, 120_000)).toEqual({ phase: 'prep', left: 60_000, frac: 0 })
    expect(practicePhase(90_000, 60_000, 120_000)).toEqual({ phase: 'speak', left: 90_000, frac: 0.25 })
    expect(practicePhase(200_000, 60_000, 120_000).phase).toBe('done')
    // không chuẩn bị (Part 1): vào nói ngay
    expect(practicePhase(0, 0, 45_000).phase).toBe('speak')
  })
  it('đếm từ đệm và tốc độ nói', () => {
    const t = 'Um, I think, like, you know, it is uh basically fine. I likes it'
    expect(fillerCount(t)).toBe(5)
    expect(wordsPerMinute('one two three four five six', 3_000)).toBe(0)
    expect(wordsPerMinute(Array(130).fill('word').join(' '), 60_000)).toBe(130)
  })
  it('điểm trung bình làm tròn 0,5', () => {
    expect(bandAverage({ fluency: 6, vocab: 6.5, grammar: 6, pron: 7 })).toBe(6.5)
    expect(bandAverage({})).toBeNull()
  })
  it('ghép phiên âm', () => {
    expect(joinTranscript(['Hello there.', ' I am '], 'fine')).toBe('Hello there. I am fine')
  })
})
