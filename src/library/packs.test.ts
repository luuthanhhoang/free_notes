import { describe, expect, it } from 'vitest'
import { cardNode, lemmas, parsePackFile } from './packs'

describe('lemmas', () => {
  it.each([
    ['studies', 'study'],
    ['studied', 'study'],
    ['taken', 'taken'],
    ['boxes', 'box'],
    ['cats', 'cat'],
    ['stopped', 'stop'],
    ['running', 'run'],
    ['making', 'make'],
    ['quickly', 'quick'],
    ['bigger', 'bigg'],
    ['fastest', 'fast'],
    ["teacher's", 'teacher'],
    ['liked', 'like'],
  ])('%s có dạng gốc %s', (w, base) => {
    expect(lemmas(w)).toContain(base)
  })

  it('luôn giữ nguyên từ (đã viết thường) ở đầu', () => {
    expect(lemmas('Running')[0]).toBe('running')
  })

  it('bỏ dấu câu hai đầu, chuẩn hoá nháy cong', () => {
    expect(lemmas('“Hello,”')[0]).toBe('hello')
    expect(lemmas('teacher’s')).toContain('teacher')
  })

  it('không tách "ss" thành dạng số nhiều', () => {
    expect(lemmas('class')).not.toContain('clas')
  })

  it('cụm từ chỉ tra nguyên cụm', () => {
    expect(lemmas('Look up ')).toEqual(['look up'])
  })

  it('không sinh dạng gốc một chữ cái', () => {
    expect(lemmas('is')).not.toContain('i')
  })
})

const file = (name: string, body: string) => new File([body], name, { type: 'text/plain' })

describe('parsePackFile', () => {
  it('CSV có tiêu đề, ô có dấu phẩy và nháy kép', async () => {
    const p = await parsePackFile(
      file('ielts.csv', 'term,mean,ipa,ex\r\nabandon,"từ bỏ, bỏ rơi",/əˈbændən/,"He said ""no"" and left"\r\n\r\nbenefit,lợi ích,,\n'),
      'dictionary',
    )
    expect(p.title).toBe('ielts')
    expect(p.kind).toBe('dictionary')
    expect(p.size).toBe(2)
    expect(p.id).toMatch(/^file-/)
    expect(p.data).toEqual({
      entries: [
        { term: 'abandon', mean: 'từ bỏ, bỏ rơi', ipa: '/əˈbændən/', ex: 'He said "no" and left' },
        { term: 'benefit', mean: 'lợi ích', ipa: undefined, ex: undefined },
      ],
    })
  })

  it('TSV (nhận ra dấu tab kể cả khi đuôi .txt) thành bộ thẻ', async () => {
    const p = await parsePackFile(file('deck.txt', 'Từ\tNghĩa\nhello\txin chào\t\tHello there\nbye\ttạm biệt'), 'deck')
    expect(p.data).toEqual({
      cards: [
        { front: 'hello', back: 'xin chào', ex: 'Hello there' },
        { front: 'bye', back: 'tạm biệt', ex: undefined },
      ],
    })
  })

  it('bỏ dòng thiếu nghĩa', async () => {
    const p = await parsePackFile(file('a.csv', 'one,một\ntwo,\n,ba'), 'dictionary')
    expect(p.size).toBe(1)
  })

  it('không có dòng hợp lệ → báo lỗi', async () => {
    await expect(parsePackFile(file('a.csv', 'term,mean\n'), 'deck')).rejects.toThrow(/Không tìm thấy/)
  })

  it('JSON là mảng đối tượng với tên cột khác nhau', async () => {
    const p = await parsePackFile(file('w.json', JSON.stringify([{ word: 'cat', meaning: 'con mèo', example: 'A cat' }, { front: 'dog', back: 'con chó' }])), 'deck')
    expect(p.data).toEqual({ cards: [{ front: 'cat', back: 'con mèo', ex: 'A cat' }, { front: 'dog', back: 'con chó', ex: undefined }] })
  })

  it('JSON { entries: [...] }', async () => {
    const p = await parsePackFile(file('d.json', JSON.stringify({ entries: [{ term: 'sun', mean: 'mặt trời', ipa: '/sʌn/' }] })), 'dictionary')
    expect(p.data).toEqual({ entries: [{ term: 'sun', mean: 'mặt trời', ipa: '/sʌn/', ex: undefined }] })
  })

  it('JSON định dạng gói Mực giữ nguyên, đổi id, tính lại số mục', async () => {
    const pack = { id: 'x', kind: 'deck', title: 'Gói', description: 'mô tả', size: 99, data: { cards: [{ front: 'a', back: 'b' }] } }
    const p = await parsePackFile(file('g.json', JSON.stringify(pack)), 'dictionary')
    expect(p).toMatchObject({ kind: 'deck', title: 'Gói', size: 1 })
    expect(p.id).not.toBe('x')
  })
})

describe('cardNode', () => {
  it('dựng khối thẻ ghi nhớ mới với mặt trước, mặt sau', () => {
    const n = cardNode('apple', { mean: 'quả táo', ipa: '/ˈæp.əl/', ex: 'An apple a day', tag: 'idiom' })
    expect(n.type).toBe('details')
    expect(n.attrs?.card).toMatchObject({ due: 0, reps: 0, ease: 2.5 })
    expect(n.content?.[0].content?.[0]).toMatchObject({ text: 'apple' })
    expect(JSON.stringify(n.content?.[1])).toContain('quả táo')
    expect(JSON.stringify(n.content?.[1])).toContain('An apple a day')
  })
})
