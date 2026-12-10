import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/react'
import type { CardState, Flashcard } from '@/lib/flashcards'
import { DAY, MIN, dayNum, dayStart, review, type Sched } from './fsrs'
import {
  ALL,
  DEFAULT_LIMITS,
  buildQueue,
  checkTyped,
  clozeAnswers,
  clozeNums,
  cramPick,
  deckPath,
  expand,
  expectedAnswer,
  forecast,
  interleave,
  plain,
  renderCloze,
  schedOf,
  stripCloze,
  tagsOf,
  withSched,
  type Item,
  type Limits,
} from './model'

const NOW = new Date(2027, 0, 15, 10).getTime()
const T = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const P = (...c: JSONContent[]): JSONContent => ({ type: 'paragraph', content: c })
let seq = 0
const card = (p: Partial<CardState> = {}): CardState => ({ id: 'c' + seq++, due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, ...p })
const fc = (front: JSONContent[], back: JSONContent[] = [P(T('đáp'))], c: Partial<CardState> = {}, pageId = 'p1'): Flashcard => ({ pageId, card: card(c), front, back })

describe('cloze {{c1::…}}', () => {
  const front = [T('Thủ đô của '), T('{{c1::Pháp}}', [{ type: 'bold' }]), T(' là {{c2::Paris::thành phố}}.')]

  it('tìm số chỗ trống', () => {
    expect(clozeNums(front)).toEqual([1, 2])
    expect(clozeNums([T('không có')])).toEqual([])
  })

  it('mặt trước: chỗ đang hỏi thành […] hoặc [gợi ý], chỗ khác hiện chữ', () => {
    expect(plain(renderCloze(front, 1, false))).toBe('Thủ đô của […] là Paris.')
    expect(plain(renderCloze(front, 2, false))).toBe('Thủ đô của Pháp là [thành phố].')
  })

  it('giữ định dạng của chữ, tô đáp án khi lật', () => {
    const r = renderCloze(front, 1, true)
    expect(plain(r)).toBe('Thủ đô của Pháp là Paris.')
    const ans = r.find((n) => n.text === 'Pháp')!
    expect(ans.marks?.map((m) => m.type)).toEqual(['bold', 'bold', 'highlight'])
  })

  it('chỗ trống trải qua nhiều đoạn chữ có định dạng khác nhau', () => {
    const f = [T('A {{c1::xin '), T('chào', [{ type: 'italic' }]), T('}} B')]
    expect(plain(renderCloze(f, 1, false))).toBe('A […] B')
    expect(plain(renderCloze(f, 1, true))).toBe('A xin chào B')
  })

  it('đáp án để gõ và chuỗi đã bỏ cú pháp', () => {
    expect(clozeAnswers(front, 2)).toEqual(['Paris'])
    expect(stripCloze('a {{c1::b::gợi ý}} c')).toBe('a b c')
  })

  it('mỗi chỗ trống là một lượt ôn; c1 dùng lịch chính, c2 dùng lịch riêng', () => {
    const items = expand(fc(front))
    expect(items.map((i) => [i.ord, i.cloze, i.kind])).toEqual([
      ['', 1, 'cloze'],
      ['c2', 2, 'cloze'],
    ])
  })
})

describe('kiểu thẻ', () => {
  it('thẻ cũ (không có kind) là thẻ cơ bản một chiều', () => {
    const items = expand(fc([T('apple')]))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'basic', ord: '' })
  })

  it('hai chiều sinh thêm lượt chiều ngược', () => {
    const items = expand(fc([T('apple')], undefined, { kind: 'reverse' }))
    expect(items.map((i) => i.ord)).toEqual(['', 'r'])
    expect(items[1].sched.st).toBe(0)
  })

  it('ghi lịch của lượt chiều ngược không đụng lịch chính', () => {
    const c = card({ kind: 'reverse', reps: 3, ivl: 9, due: NOW })
    const s = review(expand({ pageId: 'p', card: c, front: [T('x')], back: [] })[1].sched, 3, NOW)
    const n = withSched(c, 'r', s)
    expect(schedOf(n)).toEqual(schedOf(c))
    expect(n.x!.r.reps).toBe(1)
    const n2 = withSched(n, '', { ...schedOf(c), flag: 2 })
    expect(n2.flag).toBe(2)
    expect(n2.x!.r.reps).toBe(1)
    expect(n2.kind).toBe('reverse')
  })

  it('bỏ trường lịch không còn (vd. hết ẩn tạm) khi ghi lại', () => {
    const c = card({ bury: 5 })
    expect('bury' in withSched(c, '', { ...schedOf(c), bury: undefined })).toBe(false)
  })
})

describe('đáp án để gõ', () => {
  it('thẻ từ vựng: bỏ phiên âm và từ loại', () => {
    const it0 = expand(
      fc([T('apple', [{ type: 'bold' }])], [P(T('/ˈæp.əl/  ', [{ type: 'code' }]), T('n. · ', [{ type: 'italic' }]), T('quả táo'))]),
    )[0]
    expect(expectedAnswer(it0)).toBe('quả táo')
  })
  it('chiều ngược: gõ mặt trước, bỏ nhãn loại', () => {
    const it1 = expand(fc([T('break the ice', [{ type: 'bold' }]), T('  idiom', [{ type: 'highlight' }])], undefined, { kind: 'reverse' }))[1]
    expect(expectedAnswer(it1)).toBe('break the ice')
  })
  it('so khớp không phân biệt hoa thường, chấp nhận một trong các phương án', () => {
    expect(checkTyped('Quả táo', 'quả táo').ok).toBe(true)
    expect(checkTyped('trái táo', 'quả táo, trái táo').ok).toBe(true)
    expect(checkTyped('qua tao', 'quả táo').ok).toBe(false)
    const parts = checkTyped('aple', 'apple').parts
    expect(parts.map((p) => p.t).join('')).toBe('apple')
    expect(parts.some((p) => p.k === 'miss')).toBe(true)
  })
})

describe('nhãn', () => {
  it('gộp nhãn gán tay, #hashtag và loại từ', () => {
    const c = card({ tags: ['IELTS'] })
    expect(tagsOf(c, [T('hello #greeting'), T('  idiom', [{ type: 'highlight' }])], [P(T('xin chào #a1'))]).sort()).toEqual(['a1', 'greeting', 'idiom', 'ielts'])
  })
})

/* ---------- Hàng đợi ---------- */

const parents: Record<string, string | null> = { folder: null, p1: 'folder', p2: 'folder', p3: null }
const parentOf = (id: string) => parents[id] ?? null
const item = (pageId: string, sched: Partial<Sched> = {}, extra: Partial<Item> = {}): Item => {
  const id = 'i' + seq++
  return { key: id + ':', cardId: id, ord: '', pageId, kind: 'basic', sched: { due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, v: 2, st: 0, ...sched }, front: [], back: [], tags: [], ...extra }
}
const lim = (m: Record<string, Partial<Limits>> = {}) => (id: string) => ({ ...DEFAULT_LIMITS, ...m[id] })
const q = (items: Item[], deck = ALL, limits = lim()) => buildQueue(items, { now: NOW, deck, parentOf, limits })
const today = dayNum(NOW)
const due = (daysAgo = 0): Partial<Sched> => ({ st: 2, ivl: 5, s: 5, due: dayStart(today - daysAgo), lr: NOW - 10 * DAY })

describe('đường đi bộ thẻ', () => {
  it('từ bộ đang chọn xuống trang', () => {
    expect(deckPath('folder', 'p1', parentOf)).toEqual(['folder', 'p1'])
    expect(deckPath(ALL, 'p1', parentOf)).toEqual([ALL, 'folder', 'p1'])
    expect(deckPath('p2', 'p1', parentOf)).toEqual([])
  })
})

describe('hàng đợi và giới hạn mỗi ngày', () => {
  it('chỉ lấy thẻ ôn đến hạn hôm nay, thẻ quá hạn lâu trước', () => {
    const a = item('p1', due(0))
    const b = item('p1', due(3))
    const later = item('p1', { ...due(0), due: dayStart(today + 1) })
    const r = q([a, b, later])
    expect(r.review.map((x) => x.key)).toEqual([b.key, a.key])
  })

  it('giới hạn thẻ mới của bộ đang chọn', () => {
    const items = Array.from({ length: 30 }, () => item('p1'))
    expect(q(items).fresh).toHaveLength(20)
    expect(q(items, ALL, lim({ all: { newPerDay: 5 } })).fresh).toHaveLength(5)
  })

  it('giới hạn của bộ con vẫn áp dụng khi ôn bộ cha (như Anki v3)', () => {
    const items = [...Array.from({ length: 10 }, () => item('p1')), ...Array.from({ length: 10 }, () => item('p2'))]
    const r = q(items, 'folder', lim({ p1: { newPerDay: 3 } }))
    expect(r.fresh.filter((x) => x.pageId === 'p1')).toHaveLength(3)
    expect(r.fresh.filter((x) => x.pageId === 'p2')).toHaveLength(10)
  })

  it('trừ thẻ mới đã học hôm nay (đếm từ lần ôn đầu, kể cả trên máy khác)', () => {
    const studied = Array.from({ length: 4 }, () => item('p1', { st: 2, ivl: 3, due: dayStart(today + 3), fr: NOW - 2 * 3_600_000, lr: NOW - 3_600_000 }))
    const fresh = Array.from({ length: 10 }, () => item('p1'))
    expect(q([...studied, ...fresh], ALL, lim({ all: { newPerDay: 6 } })).fresh).toHaveLength(2)
  })

  it('giới hạn thẻ ôn, trừ số đã ôn hôm nay', () => {
    const reviewed = Array.from({ length: 3 }, () => item('p1', { st: 2, ivl: 9, due: dayStart(today + 9), fr: NOW - 30 * DAY, lr: NOW - MIN }))
    const dueNow = Array.from({ length: 10 }, () => item('p1', due(1)))
    expect(q([...reviewed, ...dueNow], ALL, lim({ all: { reviewPerDay: 5 } })).review).toHaveLength(2)
  })

  it('thẻ đang học không bị giới hạn', () => {
    const learning = Array.from({ length: 5 }, () => item('p1', { st: 1, due: NOW + 5 * MIN, lr: NOW }))
    expect(q(learning, ALL, lim({ all: { newPerDay: 0, reviewPerDay: 0 } })).learning).toHaveLength(5)
  })

  it('bỏ thẻ tạm ngưng và thẻ đang ẩn hôm nay; ẩn hôm qua thì hiện lại', () => {
    const s = item('p1', { ...due(0), susp: 1 })
    const b = item('p1', { ...due(0), bury: today })
    const old = item('p1', { ...due(0), bury: today - 1 })
    expect(q([s, b, old]).review.map((x) => x.key)).toEqual([old.key])
  })

  it('anh em của một thẻ: mỗi ngày chỉ ôn một lượt', () => {
    const a = item('p1', due(0))
    const sib = { ...item('p1', due(0)), cardId: a.cardId, key: a.cardId + ':r', ord: 'r' }
    expect(q([a, sib]).review).toHaveLength(1)
    // đã ôn một anh em hôm nay → lượt còn lại để mai
    const done = { ...a, sched: { ...a.sched, lr: NOW - MIN, due: dayStart(today + 4), ivl: 4 } }
    expect(q([done, sib]).review).toHaveLength(0)
  })

  it('bộ theo nhãn', () => {
    const a = item('p1', due(0), { tags: ['ielts'] })
    const b = item('p3', due(0))
    expect(q([a, b], '#ielts').review.map((x) => x.key)).toEqual([a.key])
  })
})

describe('xếp xen thẻ mới', () => {
  it('rải đều thẻ mới giữa thẻ ôn', () => {
    expect(interleave(['r', 'r', 'r', 'r'], ['n', 'n'], 'mix').join('')).toBe('rnrrnr')
    expect(interleave(['r'], ['n', 'n'], 'after').join('')).toBe('rnn')
    expect(interleave(['r'], ['n'], 'before').join('')).toBe('nr')
  })
})

describe('ôn ngoài lịch và dự báo', () => {
  it('thẻ hay sai xếp theo số lần quên', () => {
    const a = item('p1', { ...due(0), lapses: 2 })
    const b = item('p1', { ...due(0), lapses: 5 })
    const c = item('p1', { ...due(0), lapses: 0, d: 3 })
    expect(cramPick([a, b, c], 'lapses', NOW, 10).map((x) => x.key)).toEqual([b.key, a.key])
  })

  it('dự báo: thẻ quá hạn tính vào hôm nay', () => {
    const items = [item('p1', due(2)), item('p1', { ...due(0), due: dayStart(today + 3) }), item('p1')]
    expect(forecast(items, NOW, 5)).toEqual([1, 0, 0, 1, 0])
  })
})
