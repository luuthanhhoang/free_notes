import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/react'
import type { CardState } from '@/lib/flashcards'
import { DAY } from './fsrs'
import { clozeNums, renderCloze, plain, expand } from './model'
import {
  cardBlock,
  cardFromSelection,
  cardStatus,
  clozeInline,
  defaultPicked,
  extractCards,
  inlineText,
  nextClozeNum,
  pageCardStats,
  splitInline,
  splitTermLine,
} from './fromNotes'

const NOW = new Date(2027, 0, 15, 10).getTime()
const T = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const P = (...c: JSONContent[]): JSONContent => ({ type: 'paragraph', content: c })
const H = (level: number, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [T(text)] })
const UL = (...items: JSONContent[][]): JSONContent => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: c })) })
const doc = (...c: JSONContent[]): JSONContent => ({ type: 'doc', content: c })
const B = [{ type: 'bold' }]
const card = (p: Partial<CardState> = {}): CardState => ({ id: 'c', due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, ...p })

describe('tách dòng thuật ngữ — định nghĩa', () => {
  it('nhận các dấu ngăn thường gặp', () => {
    expect(splitTermLine('Quang hợp — quá trình tạo chất hữu cơ')).toMatchObject({ term: 'Quang hợp', def: 'quá trình tạo chất hữu cơ' })
    expect(splitTermLine('ATP – phân tử mang năng lượng')).toMatchObject({ term: 'ATP', def: 'phân tử mang năng lượng' })
    expect(splitTermLine('ribosome - nơi tổng hợp protein')).toMatchObject({ term: 'ribosome', def: 'nơi tổng hợp protein' })
    expect(splitTermLine('Mitochondria: nhà máy năng lượng của tế bào')).toMatchObject({ term: 'Mitochondria', def: 'nhà máy năng lượng của tế bào' })
    expect(splitTermLine('serendipity = sự tình cờ may mắn')).toMatchObject({ term: 'serendipity', def: 'sự tình cờ may mắn' })
  })

  it('ưu tiên dấu ngăn xuất hiện trước', () => {
    expect(splitTermLine('Định luật Ohm: U = I·R')).toMatchObject({ term: 'Định luật Ohm', def: 'U = I·R' })
    expect(splitTermLine('pH — thang đo: từ 0 đến 14')).toMatchObject({ term: 'pH', def: 'thang đo: từ 0 đến 14' })
  })

  it('bỏ qua dòng không phải định nghĩa', () => {
    expect(splitTermLine('Họp lúc 10:30 ở phòng 204')).toBeNull()
    expect(splitTermLine('Xem https://example.com nhé')).toBeNull()
    expect(splitTermLine('Một câu văn bình thường không có dấu ngăn.')).toBeNull()
    expect(splitTermLine('Câu này rất dài và có rất nhiều chữ trước dấu hai chấm nên không phải thuật ngữ: ví dụ')).toBeNull()
    expect(splitTermLine('2020 - 2021')).toBeNull()
    expect(splitTermLine('Thuật ngữ:')).toBeNull()
  })
})

describe('cắt nút trong dòng', () => {
  it('giữ định dạng và đếm nút không phải chữ là 1', () => {
    const line = [T('ab'), T('cd', B), { type: 'inlineMath', attrs: { latex: 'x' } }, T('ef')]
    expect(inlineText(line)).toBe('abcd￼ef')
    const [l, r] = splitInline(line, 3)
    expect(l).toEqual([T('ab'), T('c', B)])
    expect(r[0]).toEqual(T('d', B))
    expect(r[1].type).toBe('inlineMath')
  })
})

describe('chỗ trống từ đoạn bôi đen', () => {
  it('bọc đúng đoạn, giữ định dạng, đẩy khoảng trắng ra ngoài', () => {
    const line = [T('Thủ đô của '), T('Pháp ', B), T('là Paris.')]
    const out = clozeInline(line, 11, 16, 1)
    expect(inlineText(out)).toBe('Thủ đô của {{c1::Pháp}} là Paris.')
    expect(out.find((n) => n.text === 'Pháp')?.marks).toEqual(B)
    // định dạng mà model.ts đọc được
    expect(clozeNums(out)).toEqual([1])
    expect(plain(renderCloze(out, 1, false))).toBe('Thủ đô của […] là Paris.')
  })

  it('số chỗ trống kế tiếp', () => {
    expect(nextClozeNum('không có')).toBe(1)
    expect(nextClozeNum('{{c1::a}} và {{c3::b}}')).toBe(4)
    const line = [T('{{c1::Hà Nội}} là thủ đô của Việt Nam')]
    const out = clozeInline(line, 29, 37, nextClozeNum(inlineText(line)))
    expect(inlineText(out)).toBe('{{c1::Hà Nội}} là thủ đô của {{c2::Việt Nam}}')
    expect(clozeNums(out)).toEqual([1, 2])
  })

  it('thẻ cloze tạo ra thành hai lượt ôn', () => {
    const front = [T('{{c1::H₂O}} là công thức của {{c2::nước}}')]
    const items = expand({ pageId: 'p', card: card(), front, back: [] })
    expect(items.map((i) => i.ord)).toEqual(['', 'c2'])
  })
})

describe('thẻ từ đoạn bôi đen', () => {
  const line = [T('Quang hợp là quá trình cây dùng ánh sáng để tạo chất hữu cơ.')]
  it('chọn một phần → mặt sau là cả dòng', () => {
    const c = cardFromSelection(line, 0, 9)
    expect(inlineText(c.front)).toBe('Quang hợp')
    expect(blocks(c.back)).toBe('Quang hợp là quá trình cây dùng ánh sáng để tạo chất hữu cơ.')
    expect(c.needsBack).toBe(false)
  })
  it('chọn cả dòng → mặt sau trống để gõ', () => {
    const c = cardFromSelection(line, 0, 60)
    expect(c.needsBack).toBe(true)
    expect(c.back).toEqual([])
  })
  it('chọn dòng thuật ngữ → tách hai mặt', () => {
    const c = cardFromSelection([T('ATP — phân tử mang năng lượng')], 0, 29)
    expect(inlineText(c.front)).toBe('ATP')
    expect(blocks(c.back)).toBe('phân tử mang năng lượng')
  })
})
const blocks = (b: JSONContent[]) => b.map((x) => inlineText(x.content)).join('\n')

describe('tạo thẻ hàng loạt từ cả trang', () => {
  const page = doc(
    P(T('Ghi chú buổi 3')),
    { type: 'codeBlock', content: [T('a: b')] },
    P(T('Enzyme', B), T(' — chất xúc tác sinh học'), { type: 'hardBreak' }, T('Cơ chất: chất mà enzyme tác động')),
    UL(
      [P(T('Các bào quan')), UL([P(T('Ty thể'))], [P(T('Lục lạp'))])],
      [P(T('ribosome - tổng hợp protein'))],
      [P(T('Một ý không có con'))],
    ),
    H(2, 'Hô hấp tế bào'),
    P(T('Phân giải glucose tạo ATP.')),
    P(T('Diễn ra ở ty thể.')),
    H(2, 'Thuật ngữ'),
    P(T('Glycolysis: đường phân')),
    cardBlock([T('Enzyme')], [P(T('cũ'))]),
    H(3, 'Mục trống'),
  )
  const all = extractCards(page, { existing: ['enzyme'] })

  it('lấy dòng thuật ngữ (kể cả dòng mềm), danh sách lồng, tiêu đề', () => {
    expect(all.map((c) => [c.source, c.frontText])).toEqual([
      ['line', 'Enzyme'],
      ['line', 'Cơ chất'],
      ['list', 'Các bào quan'],
      ['line', 'ribosome'],
      ['heading', 'Hô hấp tế bào'],
      ['line', 'Glycolysis'],
      ['heading', 'Thuật ngữ'],
    ])
  })

  it('giữ định dạng và dựng mặt sau', () => {
    expect(all[0].front).toEqual([T('Enzyme', B)])
    expect(all[0].backText).toBe('chất xúc tác sinh học')
    expect(all[2].backText).toBe('Ty thể · Lục lạp')
    expect(all[4].backText).toBe('Phân giải glucose tạo ATP. · Diễn ra ở ty thể.')
  })

  it('đánh dấu trùng và tiêu đề đã có thẻ con', () => {
    expect(all[0].exists).toBe(true)
    expect(all[6].covers).toBe(true)
    expect(all[4].covers).toBe(false)
    expect(all.filter(defaultPicked).map((c) => c.frontText)).toEqual(['Cơ chất', 'Các bào quan', 'ribosome', 'Hô hấp tế bào', 'Glycolysis'])
  })

  it('khối thẻ đúng cấu trúc thẻ ghi nhớ', () => {
    const b = cardBlock(all[1].front, all[1].back)
    expect(b.type).toBe('details')
    expect(b.attrs?.card.id).toHaveLength(8)
    expect(b.content?.map((x) => x.type)).toEqual(['detailsSummary', 'detailsContent'])
  })
})

describe('trạng thái thẻ và mức thuộc', () => {
  const rev = (ivl: number, dueIn: number): Partial<CardState> => ({ v: 2, st: 2, ivl, s: ivl, d: 5, due: NOW + dueIn * DAY, lr: NOW - ivl * DAY })
  it('phân loại', () => {
    expect(cardStatus(card(), NOW)).toBe('new')
    expect(cardStatus(card({ v: 2, st: 1, due: NOW + 600_000, s: 1, d: 5, lr: NOW }), NOW)).toBe('due')
    expect(cardStatus(card({ v: 2, st: 1, due: NOW + 2 * DAY, s: 1, d: 5, lr: NOW }), NOW)).toBe('learning')
    expect(cardStatus(card(rev(5, 3)), NOW)).toBe('young')
    expect(cardStatus(card(rev(30, 10)), NOW)).toBe('mature')
    expect(cardStatus(card(rev(30, -1)), NOW)).toBe('due')
    expect(cardStatus(card({ ...rev(30, 10), x: { r: { ...rev(2, 0), due: NOW - DAY } as never } }), NOW)).toBe('due')
    expect(cardStatus(card({ susp: 1 }), NOW)).toBe('suspended')
  })

  it('mức thuộc của trang', () => {
    const s = pageCardStats([card(), card(rev(30, 10)), card(rev(30, -1))], NOW)
    expect(s.total).toBe(3)
    expect(s.due).toBe(1)
    expect(s.fresh).toBe(1)
    expect(s.mastery).toBeCloseTo(2 / 3)
    expect(s.counts).toMatchObject({ new: 1, mature: 1, due: 1 })
    expect(pageCardStats([], NOW).mastery).toBe(0)
  })
})
