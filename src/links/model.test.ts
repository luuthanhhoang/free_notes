import { describe, expect, it } from 'vitest'
import { buildQueue, inDeck, type Item } from '@/review/model'
import { deckGraph, linkIdFor, liveLinks, placeDecks, wouldCycle } from './model'

/* Cây thử:
 *  speaking/            (môn)
 *    family/            (thư mục chủ đề, không có thẻ)
 *      day1             (trang có thẻ)
 *  writing/             (môn)
 *  vocab/               (bộ thẻ ở gốc)
 *    vocab-sub          (bộ con) */
const parents: Record<string, string | null> = { speaking: null, family: 'speaking', day1: 'family', writing: null, vocab: null, 'vocab-sub': 'vocab', trash: null }
const parentOf = (id: string) => parents[id] ?? null
const pages = Object.entries(parents).map(([id, parentId], order) => ({ id, parentId, order, trashed: id === 'trash' ? (1 as const) : (0 as const) }))

const item = (id: string, pageId: string): Item => ({
  key: `${id}:`,
  cardId: id,
  ord: '',
  pageId,
  kind: 'basic',
  sched: { due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 },
  front: [],
  back: [],
  tags: [],
})
const items = [item('a', 'day1'), item('v1', 'vocab'), item('v2', 'vocab-sub')]
const limits = () => ({ newPerDay: 100, reviewPerDay: 100 })

describe('liveLinks', () => {
  const live = (id: string) => id !== 'trash' && id in parents
  it('bỏ liên kết trùng, tự trỏ, tới trang đã xoá / ở thùng rác, loại khác', () => {
    const raw = [
      { id: '1', rel: 'deck' as const, from: 'family', to: 'vocab' },
      { id: '2', rel: 'deck' as const, from: 'family', to: 'vocab' },
      { id: '3', rel: 'deck' as const, from: 'family', to: 'family' },
      { id: '4', rel: 'deck' as const, from: 'family', to: 'trash' },
      { id: '5', rel: 'deck' as const, from: 'ghost', to: 'vocab' },
      { id: '6', rel: 'other' as never, from: 'writing', to: 'vocab' },
      { id: '7', from: 'writing', to: 'vocab' },
    ]
    expect(liveLinks(raw, live).map((l) => l.id)).toEqual(['1', '7'])
  })
  it('id cố định theo cặp → hai máy không sinh bản trùng', () => {
    expect(linkIdFor('deck', 'family', 'vocab')).toBe(linkIdFor('deck', 'family', 'vocab'))
    expect(linkIdFor('deck', 'family', 'vocab')).not.toBe(linkIdFor('deck', 'vocab', 'family'))
  })
})

describe('deckGraph', () => {
  const g = deckGraph(parentOf, [
    { from: 'family', to: 'vocab' },
    { from: 'writing', to: 'vocab' },
  ])
  it('bộ của một nơi = cây con ∪ bộ liên kết (cả bộ con của nó)', () => {
    expect(g.contains('family', 'day1')).toBe(true)
    expect(g.contains('family', 'vocab')).toBe(true)
    expect(g.contains('family', 'vocab-sub')).toBe(true)
    // môn chứa thư mục chủ đề → chứa luôn bộ liên kết vào thư mục đó
    expect(g.contains('speaking', 'vocab-sub')).toBe(true)
    expect(g.contains('writing', 'vocab-sub')).toBe(true)
    expect(g.contains('writing', 'day1')).toBe(false)
    expect(g.pathTo('speaking', 'vocab-sub')).toEqual(['speaking', 'family', 'vocab', 'vocab-sub'])
    expect(g.usedIn('vocab')).toEqual(['family', 'writing'])
  })
  it('chu trình liên kết không làm treo, vẫn tính đúng', () => {
    const c = deckGraph(parentOf, [
      { from: 'family', to: 'vocab' },
      { from: 'vocab', to: 'family' },
      { from: 'vocab-sub', to: 'speaking' },
    ])
    expect(c.contains('vocab', 'day1')).toBe(true)
    expect(c.contains('family', 'vocab-sub')).toBe(true)
    expect(c.contains('writing', 'day1')).toBe(false)
    expect(wouldCycle(g, 'vocab', 'family')).toBe(true)
    expect(wouldCycle(g, 'family', 'writing')).toBe(false)
  })
  it('không đếm trùng: cùng bộ liên kết ở hai môn, hàng đợi "tất cả" vẫn mỗi thẻ một lần', () => {
    const all = buildQueue(items, { now: Date.now(), deck: 'all', parentOf, graph: g, limits })
    expect(all.fresh.map((i) => i.cardId).sort()).toEqual(['a', 'v1', 'v2'])
    const sp = buildQueue(items, { now: Date.now(), deck: 'speaking', parentOf, graph: g, limits })
    expect(sp.fresh.map((i) => i.cardId).sort()).toEqual(['a', 'v1', 'v2'])
    const wr = buildQueue(items, { now: Date.now(), deck: 'writing', parentOf, graph: g, limits })
    expect(wr.fresh.map((i) => i.cardId).sort()).toEqual(['v1', 'v2'])
  })
  it('giới hạn thẻ mới của bộ liên kết vẫn giữ khi ôn từ nơi liên kết', () => {
    const lim = (d: string) => (d === 'vocab' ? { newPerDay: 1, reviewPerDay: 100 } : { newPerDay: 100, reviewPerDay: 100 })
    const q = buildQueue(items, { now: Date.now(), deck: 'family', parentOf, graph: g, limits: lim })
    expect(q.fresh.map((i) => i.cardId).sort()).toEqual(['a', 'v1'])
  })
  it('inDeck dùng chung cho Duyệt thẻ / Ôn ngoài lịch', () => {
    expect(inDeck(items[2], 'family', parentOf, g)).toBe(true)
    expect(inDeck(items[2], 'family', parentOf)).toBe(false)
    expect(inDeck(items[0], 'all', parentOf, g)).toBe(true)
  })
})

describe('placeDecks', () => {
  const links = [
    { from: 'family', to: 'vocab' },
    { from: 'speaking', to: 'vocab-sub' },
  ]
  const g = deckGraph(parentOf, links)
  it('con trực tiếp kèm liên kết bên trong, rồi bộ liên kết thẳng', () => {
    expect(placeDecks('speaking', pages, links, g)).toEqual([
      { id: 'family', linked: false, inner: ['vocab'] },
      { id: 'vocab-sub', linked: true, inner: [] },
    ])
    expect(placeDecks('family', pages, links, g)).toEqual([
      { id: 'day1', linked: false, inner: [] },
      { id: 'vocab', linked: true, inner: [] },
    ])
  })
})
