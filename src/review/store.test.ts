import { beforeEach, describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/react'
import { createPage, db } from '@/db'
import { cardsInDoc, newCard } from '@/lib/flashcards'
import { cardNode } from '@/library/packs'
import { review } from './fsrs'
import { expand } from './model'
import { reconcileAllLocal } from '@/sync/ydoc'
import { addBonus, flush, getSettings, limitsFor, loadItems, queueNote, queueSched, saveCardContent, setSettings } from './store'

const NOW = new Date(2027, 0, 15, 10).getTime()

async function page(cards: JSONContent[]) {
  return createPage('doc', null, { title: 'Bộ thử', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mở đầu' }] }, ...cards] } })
}
const doc = async (id: string) => (await db.contents.get(id))!.doc!

beforeEach(async () => {
  await db.pages.clear()
  await db.contents.clear()
})

describe('ghi gộp lịch ôn vào trang', () => {
  it('chỉ vá đúng thẻ được chấm, giữ chỗ khác người dùng vừa sửa', async () => {
    const id = await page([cardNode('apple', { mean: 'quả táo' }), cardNode('pear', { mean: 'quả lê' })])
    const items = await loadItems()
    const apple = items.find((i) => i.front.some((n) => n.text === 'apple'))!
    queueSched(apple, review(apple.sched, 3, NOW))

    // trong lúc chờ ghi, người dùng sửa đoạn mở đầu ở nơi khác
    const d = structuredClone(await doc(id))
    d.content![0] = { type: 'paragraph', content: [{ type: 'text', text: 'Đã sửa' }] }
    await db.contents.update(id, { doc: d })

    await flush()
    const after = await doc(id)
    expect(after.content![0].content![0].text).toBe('Đã sửa')
    const cards = cardsInDoc(id, after)
    expect(cards[0].card).toMatchObject({ reps: 1, v: 2, lr: NOW })
    expect(cards[1].card.reps).toBe(0)
  })

  it('nhiều lần chấm trên cùng trang → ghi một lần', async () => {
    const id = await page([cardNode('a', { mean: '1' }), cardNode('b', { mean: '2' }), cardNode('c', { mean: '3' })])
    await reconcileAllLocal() // trang mới được chuyển sang Yjs ngay sau khi tạo — chờ xong rồi mới đếm
    const items = await loadItems()
    let writes = 0
    // chỉ đếm lần ghi nội dung (đánh dấu đồng bộ/Yjs không tính)
    const count = (mods: object) => {
      if (Object.keys(mods).some((k) => k === 'doc' || k.startsWith('doc.'))) writes++
    }
    db.contents.hook('updating', count)
    for (const it of items) queueSched(it, review(it.sched, 3, NOW))
    await flush()
    db.contents.hook('updating').unsubscribe(count)
    expect(writes).toBe(1)
    expect(cardsInDoc(id, await doc(id)).every((c) => c.card.reps === 1)).toBe(true)
  })

  it('đổi kiểu thẻ sang hai chiều → thêm lượt chiều ngược, lịch riêng', async () => {
    const id = await page([cardNode('dog', { mean: 'con chó' })])
    const [it] = await loadItems()
    queueNote(id, it.cardId, { kind: 'reverse', tags: ['animals'] })
    await flush()
    const items = await loadItems()
    expect(items.map((i) => i.ord)).toEqual(['', 'r'])
    expect(items[0].tags).toContain('animals')
    queueSched(items[1], review(items[1].sched, 4, NOW))
    await flush()
    const [card] = cardsInDoc(id, await doc(id))
    expect(card.card.reps).toBe(0)
    expect(card.card.x?.r.reps).toBe(1)
  })

  it('thẻ cũ (SM-2) chưa chấm thì không bị ghi lại khi chỉ đọc', async () => {
    const old = { ...newCard(), reps: 3, ivl: 10, due: NOW + 86_400_000 }
    const id = await page([{ ...cardNode('x', { mean: 'y' }), attrs: { open: false, card: old } }])
    await loadItems()
    await flush()
    expect(cardsInDoc(id, await doc(id))[0].card).toEqual(old)
  })

  it('sửa nhanh nội dung thẻ, giữ lịch ôn', async () => {
    const id = await page([cardNode('cat', { mean: 'con mèo' })])
    const [it] = await loadItems()
    queueSched(it, review(it.sched, 3, NOW))
    await saveCardContent(id, it.cardId, [{ type: 'text', text: '{{c1::cat}} kêu meo' }], [{ type: 'paragraph', content: [{ type: 'text', text: 'mèo' }] }])
    const [card] = cardsInDoc(id, await doc(id))
    expect(card.front[0].text).toBe('{{c1::cat}} kêu meo')
    expect(card.card.reps).toBe(1)
    expect(expand(card)[0].kind).toBe('cloze')
  })
})

describe('giới hạn mỗi ngày', () => {
  it('mặc định 20 mới / 200 ôn; chỉnh riêng từng bộ; học thêm hôm nay', () => {
    expect(limitsFor(getSettings())('p')).toEqual({ newPerDay: 20, reviewPerDay: 200 })
    setSettings({ decks: { p: { newPerDay: 5 } } })
    expect(limitsFor(getSettings())('p').newPerDay).toBe(5)
    addBonus('p', 10)
    expect(limitsFor(getSettings())('p').newPerDay).toBe(15)
    // hôm sau hết phần học thêm
    expect(limitsFor(getSettings(), Date.now() + 2 * 86_400_000)('p').newPerDay).toBe(5)
  })
})
