import { describe, expect, it } from 'vitest'
import { cardNode, deckToCsv, parseDeckFile } from './deckImport'
import { STARTER_DECKS } from './starterDecks'

const file = (name: string, body: string) => new File([body], name, { type: 'text/plain' })

describe('parseDeckFile', () => {
  it('CSV có tiêu đề, ô có dấu phẩy và nháy kép', async () => {
    const d = await parseDeckFile(file('ielts.csv', 'term,mean,ipa,ex\r\nabandon,"từ bỏ, bỏ rơi",/əˈbændən/,"He said ""no"" and left"\r\n\r\nbenefit,lợi ích,,\n'))
    expect(d.title).toBe('ielts')
    expect(d.cards).toEqual([
      { front: 'abandon', back: 'từ bỏ, bỏ rơi', ex: 'He said "no" and left' },
      { front: 'benefit', back: 'lợi ích', ex: undefined },
    ])
  })

  it('bỏ BOM đầu tệp CSV xuất từ Excel', async () => {
    const d = await parseDeckFile(file('a.csv', '﻿front,back\ncat,con mèo'))
    expect(d.cards).toEqual([{ front: 'cat', back: 'con mèo', ex: undefined }])
  })

  it('TSV (nhận ra dấu tab kể cả khi đuôi .txt)', async () => {
    const d = await parseDeckFile(file('deck.txt', 'Từ\tNghĩa\nhello\txin chào\t\tHello there\nbye\ttạm biệt'))
    expect(d.cards).toEqual([
      { front: 'hello', back: 'xin chào', ex: 'Hello there' },
      { front: 'bye', back: 'tạm biệt', ex: undefined },
    ])
  })

  it('bỏ dòng thiếu mặt sau', async () => {
    const d = await parseDeckFile(file('a.csv', 'one,một\ntwo,\n,ba'))
    expect(d.cards).toHaveLength(1)
  })

  it('không có dòng hợp lệ → báo lỗi', async () => {
    await expect(parseDeckFile(file('a.csv', 'term,mean\n'))).rejects.toThrow(/Không tìm thấy/)
  })

  it('JSON là mảng đối tượng với tên cột khác nhau', async () => {
    const d = await parseDeckFile(file('w.json', JSON.stringify([{ word: 'cat', meaning: 'con mèo', example: 'A cat' }, { front: 'dog', back: 'con chó' }])))
    expect(d.cards).toEqual([
      { front: 'cat', back: 'con mèo', ex: 'A cat' },
      { front: 'dog', back: 'con chó', ex: undefined },
    ])
  })

  it('JSON { entries: [...] } (từ điển cũ) thành thẻ', async () => {
    const d = await parseDeckFile(file('d.json', JSON.stringify({ entries: [{ term: 'sun', mean: 'mặt trời', ipa: '/sʌn/' }] })))
    expect(d.cards).toEqual([{ front: 'sun', back: 'mặt trời', ex: undefined }])
  })

  it('gói Mực cũ { title, data: { cards } } giữ tên và nhãn', async () => {
    const pack = { id: 'x', kind: 'deck', title: 'Gói', size: 99, data: { cards: [{ front: 'a', back: 'b', tag: 'idiom' }] } }
    const d = await parseDeckFile(file('g.json', JSON.stringify(pack)))
    expect(d).toEqual({ title: 'Gói', cards: [{ front: 'a', back: 'b', ex: undefined, tag: 'idiom' }] })
  })
})

describe('deckToCsv', () => {
  it('đọc lại được bằng parseDeckFile, kể cả dấu phẩy, nháy và xuống dòng', async () => {
    const cards = [
      { front: 'a, b', back: 'he said "hi"' },
      { front: 'x', back: 'dòng 1\ndòng 2', ex: 'ví dụ', tag: 'idiom' },
    ]
    const csv = deckToCsv(cards)
    expect(csv.split('\n').filter(Boolean)).toHaveLength(3)
    const d = await parseDeckFile(file('out.csv', csv))
    expect(d.cards).toEqual([
      { front: 'a, b', back: 'he said "hi"', ex: undefined },
      { front: 'x', back: 'dòng 1 / dòng 2', ex: 'ví dụ', tag: 'idiom' },
    ])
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

describe('bộ thẻ có sẵn', () => {
  it('mỗi bộ có id riêng và thẻ đủ hai mặt', () => {
    expect(new Set(STARTER_DECKS.map((d) => d.id)).size).toBe(STARTER_DECKS.length)
    for (const d of STARTER_DECKS) {
      expect(d.cards.length).toBeGreaterThan(5)
      for (const c of d.cards) expect(c.front && c.back).toBeTruthy()
    }
  })
})
