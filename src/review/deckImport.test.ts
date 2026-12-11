import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { buildExtensions } from '@/editor/extensions'
import { cardNode, deckToCsv, htmlCardNode, parseDeckFile } from './deckImport'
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

describe('tệp .txt xuất từ Anki (Notes in Plain Text)', () => {
  const anki = [
    '#separator:tab',
    '#html:true',
    '#notetype:Basic',
    '#deck:IELTS::Week01 Family',
    '#tags column:3',
    '<small>[Từ vựng] Nói từ tiếng Anh</small><br><b>họ hàng, người thân</b>\t<b>relatives</b><br>/ˈrelətɪvz/<br><i>We welcomed relatives, too.</i>\tWeek01_Family vocab',
    '"<b>giống nhau</b>\tvẫn trong ô"\t"dòng 1\ndòng 2 ""trích"""\tx',
    '<b>có âm thanh</b>[sound:a.mp3]\tback <img src="b.jpg">\t',
  ].join('\n')

  it('đọc tiêu đề #, tab, ô có dấu phẩy, ô nhiều dòng và nhãn', async () => {
    const d = await parseDeckFile(file('week01_family_anki.txt', anki))
    expect(d.title).toBe('Week01 Family')
    expect(d.cards).toHaveLength(3)
    expect(d.cards[0]).toMatchObject({ html: true, tags: ['week01_family', 'vocab'] })
    expect(d.cards[0].back).toContain('We welcomed relatives, too.')
    expect(d.cards[1].front).toBe('<b>giống nhau</b>\tvẫn trong ô')
    expect(d.cards[1].back).toBe('dòng 1\ndòng 2 "trích"')
    expect(d.missingMedia).toBe(2)
  })

  it('thẻ dựng từ HTML: không còn thẻ HTML thô, có đậm / nghiêng / chữ xám, bỏ media thiếu tệp', async () => {
    const d = await parseDeckFile(file('a.txt', anki))
    const node = htmlCardNode(d.cards[0])
    const json = JSON.stringify(node)
    expect(json).not.toMatch(/<small>|<br>|<b>/)
    const summary = node.content![0].content!
    expect(summary.find((n) => n.text === '[Từ vựng] Nói từ tiếng Anh')?.marks).toEqual([{ type: 'textStyle', attrs: { color: 'var(--tc-gray)' } }])
    expect(summary.find((n) => n.text === 'họ hàng, người thân')?.marks).toEqual([{ type: 'bold' }])
    expect(node.attrs!.card.tags).toEqual(['week01_family', 'vocab'])
    expect(JSON.stringify(htmlCardNode(d.cards[2]))).not.toMatch(/muc-media:/)
  })

  it('thẻ dựng ra hợp lệ với lược đồ thật của trình soạn (tiêu đề thẻ chỉ nhận chữ, không xuống dòng)', async () => {
    const schema = getSchema(buildExtensions(false))
    const d = await parseDeckFile(file('a.txt', anki))
    const doc = { type: 'doc', content: [...d.cards.map(htmlCardNode), { type: 'paragraph' }] }
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow()
    const summary = htmlCardNode(d.cards[0]).content![0].content!
    expect(summary.map((n) => n.text).join('')).toBe('[Từ vựng] Nói từ tiếng Anh · họ hàng, người thân')
  })

  it('CSV có HTML nhưng không có tiêu đề Anki vẫn nhận ra', async () => {
    const d = await parseDeckFile(file('a.csv', 'front,back\n<b>cat</b>,"con <i>mèo</i>, mèo nhà"'))
    expect(d.cards[0]).toMatchObject({ front: '<b>cat</b>', back: 'con <i>mèo</i>, mèo nhà', html: true })
  })
})
