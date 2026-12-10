import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { scanOrphans } from '@/lib/cleanup'
import { deleteMemoForever, getMemo, patchMemo, purgeOldMemos, putMemo, putPrompt, restoreMemo, trashMemo, type Memo } from './memos'

const memo = (id: string, extra: Partial<Memo> = {}): Memo => ({ id, title: 'Bản ghi ' + id, fileId: 'f-' + id, createdAt: 1, duration: 5000, ...extra })
const OLD = Date.now() - 2 * 3600_000

beforeEach(async () => {
  await Promise.all([db.items.clear(), db.files.clear(), db.contents.clear(), db.pages.clear(), db.versions.clear()])
})

describe('bản ghi âm trong bảng items', () => {
  it('lưu, sửa, đánh dấu chờ đồng bộ', async () => {
    await putMemo(memo('m1'))
    await patchMemo('m1', { title: 'Speaking Part 2', tags: ['ielts'] })
    const row = await db.items.get('m1')
    expect(row?.kind).toBe('memo')
    expect(row?.dirty).toBe(1)
    expect(row?.data).toMatchObject({ title: 'Speaking Part 2', tags: ['ielts'], fileId: 'f-m1' })
    expect((await getMemo('m1'))?.id).toBe('m1')
  })

  it('xoá vào thùng rác rồi khôi phục; quá 30 ngày thì xoá hẳn cả tệp', async () => {
    await db.files.add({ id: 'f-m1', name: 'a.m4a', type: 'audio/mp4', blob: new Blob(['x']), createdAt: 1 })
    await putMemo(memo('m1'))
    await trashMemo('m1')
    expect((await getMemo('m1'))?.trashedAt).toBeGreaterThan(0)
    await restoreMemo('m1')
    expect((await getMemo('m1'))?.trashedAt).toBeNull()

    await patchMemo('m1', { trashedAt: Date.now() - 31 * 86_400_000 })
    await purgeOldMemos()
    expect(await getMemo('m1')).toBeNull()
    expect((await db.items.get('m1'))?.deleted).toBe(1)
    expect(await db.files.get('f-m1')).toBeUndefined()
  })

  it('xoá vĩnh viễn bỏ tệp âm thanh', async () => {
    await db.files.add({ id: 'f-m2', name: 'b.webm', type: 'audio/webm', blob: new Blob(['x']), createdAt: 1 })
    await putMemo(memo('m2'))
    await deleteMemoForever(memo('m2'))
    expect(await db.files.get('f-m2')).toBeUndefined()
  })

  it('Dọn tệp không xoá âm thanh của bản ghi còn dùng (kể cả trong thùng rác)', async () => {
    for (const id of ['f-live', 'f-trash', 'f-orphan']) await db.files.add({ id, name: id, type: 'audio/mp4', blob: new Blob(['x']), createdAt: OLD })
    await putMemo(memo('live', { fileId: 'f-live' }))
    await putMemo(memo('trash', { fileId: 'f-trash', trashedAt: Date.now() }))
    const scan = await scanOrphans()
    expect(scan.local.map((f) => f.id)).toEqual(['f-orphan'])
  })

  it('đề luyện nói', async () => {
    const id = await putPrompt({ title: 'A place', text: 'Describe a place', part: 2, prepSec: 60, speakSec: 120 })
    const row = await db.items.get(id)
    expect(row?.kind).toBe('prompt')
    expect(row?.data).toMatchObject({ part: 2, prepSec: 60, speakSec: 120 })
  })
})
