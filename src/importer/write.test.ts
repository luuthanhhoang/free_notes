import { beforeEach, describe, expect, it } from 'vitest'
import { db, switchDatabase } from '@/db'
import { cardsInDoc } from '@/lib/flashcards'
import { MEDIA, audioNode, imageNode, mention, para, txt, type ImportPlan } from './model'
import { writePlan } from './write'

let n = 0
beforeEach(() => switchDatabase(`muc-import-test-${++n}`))

function plan(): ImportPlan {
  return {
    source: 'anki',
    title: 'Bộ thẻ',
    pages: [
      // con đứng trước cha: trình ghi phải tự xếp lại
      {
        id: 'child00001',
        parentId: 'root000001',
        kind: 'doc',
        title: 'Con',
        doc: {
          type: 'doc',
          content: [
            {
              type: 'details',
              attrs: { open: false, card: { id: 'c1', due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 } },
              content: [
                { type: 'detailsSummary', content: [txt('front')] },
                { type: 'detailsContent', content: [imageNode('a.png'), audioNode('a.mp3'), audioNode('a.mp3'), imageNode('missing.png')] },
              ],
            },
            para([txt('về '), mention('root000001', 'Gốc')]),
          ],
        },
      },
      { id: 'root000001', parentId: null, kind: 'doc', title: 'Gốc', icon: '🗂️', doc: { type: 'doc', content: [para()] } },
    ],
    media: {
      'a.png': { name: 'a.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
      'a.mp3': { name: 'a.mp3', data: new Uint8Array([1, 2, 3]) },
    },
    stats: { pages: 2, images: 1, audio: 1 },
    warnings: [],
  }
}

describe('ghi kế hoạch nhập', () => {
  it('tạo trang qua createPage với id đã cấp, cha trước con, nhắc trang trỏ đúng, đặt dưới trang đích', async () => {
    const progress: number[] = []
    const r = await writePlan(plan(), { parentId: 'target', onProgress: (d) => progress.push(d) })
    expect(r).toMatchObject({ rootIds: ['root000001'], created: 2, cancelled: false })
    expect(progress).toEqual([1, 2])
    const root = await db.pages.get('root000001')
    const child = await db.pages.get('child00001')
    expect(root).toMatchObject({ parentId: 'target', title: 'Gốc', icon: '🗂️', dirty: 1 })
    expect(child).toMatchObject({ parentId: 'root000001', title: 'Con' })
    expect(child!.order).toBeGreaterThan(root!.order)
    const c = await db.contents.get('child00001')
    // ghi thẳng JSON → hook đánh dấu yjs = 0 để tầng Yjs tạo seed
    expect(c!.yjs).toBe(0)
    const [card] = cardsInDoc('child00001', c!.doc!)
    const [img, a1, a2] = card.back
    expect(card.back).toHaveLength(3) // ảnh thiếu tệp bị bỏ
    expect(String(img.attrs!.src)).toMatch(/^data:image\/png;base64,/)
    expect(a1.type).toBe('audioBlock')
    expect(a1.attrs!.memoId).toBe(a2.attrs!.memoId) // cùng tệp → một bản ghi
    expect(String(a1.attrs!.memoId).startsWith(MEDIA)).toBe(false)
    const memo = await db.items.get(a1.attrs!.memoId)
    expect(memo).toMatchObject({ kind: 'memo', data: { tags: ['anki'], pageId: 'child00001' } })
    const file = await db.files.get(memo!.data.fileId as string)
    expect(file).toMatchObject({ name: 'a.mp3', type: 'audio/mpeg', size: 3 })
    expect(JSON.stringify(c!.doc)).toContain('"pageId":"root000001"')
  })

  it('huỷ giữa chừng → dừng, trang đã tạo vào thùng rác', async () => {
    const ctl = new AbortController()
    const r = await writePlan(plan(), { signal: ctl.signal, onProgress: (d) => d === 1 && ctl.abort() })
    expect(r).toMatchObject({ created: 1, cancelled: true })
    expect(await db.pages.get('root000001')).toMatchObject({ trashed: 1 })
    expect(await db.pages.get('child00001')).toBeUndefined()
  })
})
