import { beforeEach, describe, expect, it } from 'vitest'
import { createPage, db } from '@/db'
import { scanOrphans } from '@/lib/cleanup'
import { getItems } from '@/lib/planner'
import {
  addCapture,
  captureFromMemo,
  captureToCard,
  captureToTaskItem,
  dropCapture,
  getCapture,
  insertIntoPage,
  insertIntoSubject,
  reconcileVoice,
  restoreCapture,
  saveLine,
  VOICE_TAG,
  voiceCaptureId,
} from './store'
import { importShares } from './share'

const docOf = async (id: string) => {
  const { readJSON } = await import('@/sync/ydoc')
  return readJSON(id)
}

beforeEach(async () => {
  await Promise.all([db.items.clear(), db.files.clear(), db.contents.clear(), db.pages.clear(), db.ydocs.clear(), db.yupdates.clear()])
})

describe('saveLine — gõ một dòng', () => {
  it('có ngày giờ → việc (bảng items kind task), không vào mục ghi nhanh', async () => {
    const r = await saveLine('Nộp đồ án thứ 6 17h @Đồ-án')
    expect(r?.kind).toBe('task')
    const tasks = await getItems('task')
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toMatchObject({ title: 'Nộp đồ án', dueTime: '17:00', status: 'todo' })
    expect(await db.items.where('kind').equals('capture').count()).toBe(0)
  })

  it('việc gắn đúng danh sách theo @tên', async () => {
    await db.items.put({ id: 'L1', kind: 'tasklist', data: { name: 'Đồ-án', color: '#000', order: 1 }, deleted: 0 })
    await saveLine('Nộp đồ án mai @đồ-án')
    expect((await getItems('task'))[0].listId).toBe('L1')
  })

  it('không có ngày giờ → mục ghi nhanh (kind capture), chờ đồng bộ', async () => {
    const r = await saveLine('ý tưởng cho bài luận')
    expect(r?.kind).toBe('capture')
    const row = await db.items.get(r!.id)
    expect(row).toMatchObject({ kind: 'capture', dirty: 1, data: { type: 'note', text: 'ý tưởng cho bài luận', source: 'bar' } })
  })

  it('dòng trống → không lưu gì', async () => {
    expect(await saveLine('  ')).toBeNull()
    expect(await db.items.count()).toBe(0)
  })
})

describe('xử lý mục trong Hộp thư', () => {
  it('thành việc: tạo việc, bỏ mục; hoàn tác đặt lại mục', async () => {
    const id = await addCapture({ type: 'link', text: 'Bài đọc tuần 3', url: 'https://a.vn/x' })
    const c = (await getCapture(id))!
    const taskId = await captureToTaskItem(c, 'L1')
    expect(await getCapture(id)).toBeNull()
    expect((await getItems('task')).find((t) => t.id === taskId)).toMatchObject({ title: 'Bài đọc tuần 3', notes: 'https://a.vn/x', listId: 'L1' })
    await restoreCapture(c)
    expect((await getCapture(id))?.text).toBe('Bài đọc tuần 3')
  })

  it('chèn vào trang văn bản đi qua Y.Doc, thêm ở cuối trang', async () => {
    const pageId = await createPage('doc', null, { title: 'Giải tích', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bài 1' }] }, { type: 'paragraph' }] } })
    const id = await addCapture({ type: 'note', text: 'Nhớ hỏi thầy về giới hạn' })
    await insertIntoPage((await getCapture(id))!, pageId)
    const doc = await docOf(pageId)
    expect(doc.content!.map((n) => n.content?.[0]?.text ?? n.type)).toEqual(['Bài 1', 'Nhớ hỏi thầy về giới hạn', 'paragraph'])
    expect(await db.ydocs.get(pageId)).toBeTruthy()
    expect(await getCapture(id)).toBeNull()
  })

  it('không chèn vào sổ viết tay', async () => {
    const nb = await createPage('notebook', null, { title: 'Sổ' })
    const id = await addCapture({ type: 'note', text: 'x' })
    await expect(insertIntoPage((await getCapture(id))!, nb)).rejects.toThrow()
    expect(await getCapture(id)).not.toBeNull()
  })

  it('vào môn: tạo (một lần) trang “Ghi nhanh” trong thư mục môn', async () => {
    const folder = await createPage('folder', null, { title: 'Vật lý' })
    const a = await addCapture({ type: 'note', text: 'A' })
    const b = await addCapture({ type: 'note', text: 'B' })
    const p1 = await insertIntoSubject((await getCapture(a))!, folder)
    const p2 = await insertIntoSubject((await getCapture(b))!, folder)
    expect(p1).toBe(p2)
    expect((await db.pages.get(p1))).toMatchObject({ parentId: folder, title: 'Ghi nhanh', kind: 'doc' })
    const texts = (await docOf(p1)).content!.map((n) => n.content?.[0]?.text).filter(Boolean)
    expect(texts).toEqual(['A', 'B'])
  })

  it('tạo thẻ: khối details có thuộc tính card trong trang “Thẻ ghi nhanh”', async () => {
    const id = await addCapture({ type: 'note', text: 'ephemeral — chóng tàn' })
    const pageId = await captureToCard((await getCapture(id))!, { front: 'ephemeral', back: 'chóng tàn' }, null)
    expect((await db.pages.get(pageId))?.title).toBe('Thẻ ghi nhanh')
    const card = (await docOf(pageId)).content!.find((n) => n.type === 'details')
    expect(card?.attrs?.card).toMatchObject({ reps: 0 })
    expect(await getCapture(id)).toBeNull()
  })

  it('xoá mục ảnh: tệp ảnh giữ tới khi Dọn tệp (để hoàn tác), sau đó mới là tệp mồ côi', async () => {
    const old = Date.now() - 2 * 3600_000
    await db.files.put({ id: 'img1', name: 'ghi-nhanh', type: 'image/jpeg', blob: new Blob(['x']), createdAt: old })
    const id = await addCapture({ type: 'image', text: '', fileId: 'img1' })
    expect((await scanOrphans()).local.map((f) => f.id)).not.toContain('img1')
    await dropCapture(id)
    expect((await scanOrphans()).local.map((f) => f.id)).toContain('img1')
  })
})

describe('ghi âm một chạm', () => {
  it('bản ghi lưu xong → một mục duy nhất; đã xử lý thì không tạo lại', async () => {
    await captureFromMemo('m1', 'Bài giảng')
    await captureFromMemo('m1', 'Bài giảng')
    expect(await db.items.where('kind').equals('capture').count()).toBe(1)
    await dropCapture(voiceCaptureId('m1'))
    await db.items.put({ id: 'm1', kind: 'memo', data: { title: 'Bài giảng', fileId: 'f', createdAt: Date.now(), duration: 1, tags: [VOICE_TAG] }, deleted: 0 })
    await reconcileVoice()
    expect(await getCapture(voiceCaptureId('m1'))).toBeNull()
  })

  it('app đóng trước khi kịp tạo mục → mở lại tạo bù', async () => {
    await db.items.put({ id: 'm2', kind: 'memo', data: { title: 'Ý tưởng', fileId: 'f', createdAt: Date.now(), duration: 1, tags: [VOICE_TAG] }, deleted: 0 })
    await db.items.put({ id: 'm3', kind: 'memo', data: { title: 'Khác', fileId: 'g', createdAt: Date.now(), duration: 1 }, deleted: 0 })
    await reconcileVoice()
    expect(await getCapture(voiceCaptureId('m2'))).toMatchObject({ type: 'audio', memoId: 'm2', text: 'Ý tưởng' })
    expect(await getCapture(voiceCaptureId('m3'))).toBeNull()
  })
})

describe('chia sẻ từ app khác', () => {
  it('chữ/liên kết đi thẳng trên địa chỉ → mục Hộp thư', async () => {
    expect(await importShares({ title: 'Bài báo', text: 'https://a.vn/b' })).toBe(1)
    const rows = await db.items.where('kind').equals('capture').toArray()
    expect(rows[0].data).toMatchObject({ type: 'link', url: 'https://a.vn/b', text: 'Bài báo', source: 'share' })
  })
})
