import { describe, expect, it } from 'vitest'
import type { Memo } from './memos'
import { currentStamp, pageMemos, stampsOf } from './pageAudio'

const memo = (id: string, p: Partial<Memo> = {}): Memo => ({ id, title: id, fileId: 'f' + id, createdAt: 0, duration: 60_000, ...p })

describe('ghi âm gắn với trang', () => {
  it('bản ghi của trang: ghi từ trang, hoặc có khối/mốc trong trang; bỏ bản đã xoá', () => {
    const all = [memo('a', { pageId: 'p', createdAt: 1 }), memo('b', { createdAt: 3 }), memo('c', { pageId: 'q' }), memo('d', { pageId: 'p', trashedAt: 5 })]
    expect(pageMemos(all, 'p', ['b']).map((m) => m.id)).toEqual(['b', 'a'])
  })

  it('mốc theo thời gian và mốc đang phát', () => {
    const s = [
      { memoId: 'a', ms: 9000, pos: 30, text: 'ba' },
      { memoId: 'b', ms: 100, pos: 5, text: 'khác' },
      { memoId: 'a', ms: 1000, pos: 10, text: 'một' },
      { memoId: 'a', ms: 4000, pos: 20, text: 'hai' },
    ]
    const a = stampsOf(s, 'a')
    expect(a.map((x) => x.text)).toEqual(['một', 'hai', 'ba'])
    expect(currentStamp(a, 0)).toBe(-1)
    expect(currentStamp(a, 1000)).toBe(0)
    expect(currentStamp(a, 5000)).toBe(1)
    expect(currentStamp(a, 60_000)).toBe(2)
  })
})
