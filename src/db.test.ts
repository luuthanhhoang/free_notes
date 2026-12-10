import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { collectDescendants, nextRev, openStandalone, remoteTx, type PageMeta } from './db'

let n = 0
const freshName = () => `muc-db-test-${++n}`

describe('nâng cấp kho cục bộ', () => {
  it('từ phiên bản 1 (chưa đồng bộ): giữ dữ liệu, đánh dấu mọi thứ chờ đẩy lên', async () => {
    const name = freshName()
    const old = new Dexie(name)
    old.version(1).stores({ pages: 'id, parentId, updatedAt', contents: 'id', files: 'id' })
    await old.table('pages').add({ id: 'p1', parentId: null, kind: 'doc', title: 'Cũ', icon: '', order: 1, createdAt: 1, updatedAt: 1, favorite: 0, trashed: 0 })
    await old.table('contents').add({ id: 'p1', doc: { type: 'doc', content: [] } })
    old.close()

    const db = openStandalone(name)
    await db.open()
    expect(db.verno).toBe(7)
    expect(await db.pages.get('p1')).toMatchObject({ title: 'Cũ', dirty: 1 })
    expect((await db.pages.get('p1'))!.rev).toBeGreaterThan(0)
    expect(await db.contents.get('p1')).toMatchObject({ dirty: 1 })
    expect(await db.pages.where('dirty').equals(1).count()).toBe(1)
    // các bảng thêm ở phiên bản sau đều có và dùng được
    for (const t of ['versions', 'ocr', 'items', 'packs', 'dict', 'ydocs', 'yupdates'] as const) expect(await db[t].count()).toBe(0)
    await db.items.add({ id: 'task-1', kind: 'task', data: {} })
    expect(await db.items.where('kind').equals('task').count()).toBe(1)
    db.close()
  })

  it('từ phiên bản 5: thêm bảng gói thư viện mà không đụng dữ liệu cũ', async () => {
    const name = freshName()
    const v5 = openStandalone(name)
    await v5.open()
    await v5.items.add({ id: 'ev-1', kind: 'event', data: { title: 'Lý' } })
    const before = await v5.items.get('ev-1')
    v5.close()

    // mở lại bằng lược đồ hiện tại → giữ nguyên bản ghi, kể cả rev
    const db = openStandalone(name)
    expect(await db.items.get('ev-1')).toEqual(before)
    db.close()
  })
})

describe('đánh dấu thay đổi chờ đồng bộ', () => {
  it('ghi từ ứng dụng → dirty=1 và rev; chỉ xoá cờ dirty thì không đổi rev', async () => {
    const db = openStandalone(freshName())
    await db.pages.add({ id: 'a', parentId: null, kind: 'doc', title: '', icon: '', order: 0, createdAt: 0, updatedAt: 0, favorite: 0, trashed: 0 })
    const p = (await db.pages.get('a'))!
    expect(p.dirty).toBe(1)
    await db.pages.update('a', { dirty: 0 })
    expect(await db.pages.get('a')).toMatchObject({ dirty: 0, rev: p.rev })
    await db.pages.update('a', { title: 'mới' })
    const q = (await db.pages.get('a'))!
    expect(q.dirty).toBe(1)
    expect(q.rev!).toBeGreaterThan(p.rev!)
    db.close()
  })

  it('put đè bản ghi có sẵn cũng tăng rev', async () => {
    const db = openStandalone(freshName())
    await db.items.add({ id: 'x', kind: 'task', data: { v: 1 } })
    const a = (await db.items.get('x'))!
    await db.items.put({ id: 'x', kind: 'task', data: { v: 2 } })
    const b = (await db.items.get('x'))!
    expect(b.dirty).toBe(1)
    expect(b.rev!).toBeGreaterThan(a.rev!)
    db.close()
  })

  it('ghi từ máy chủ (remoteTx) giữ nguyên rev, không đánh dấu chờ', async () => {
    const db = openStandalone(freshName())
    await remoteTx(async () => {
      await db.contents.put({ id: 'c', doc: { type: 'doc' }, rev: 42, dirty: 0 })
    }, db)
    expect(await db.contents.get('c')).toMatchObject({ rev: 42, dirty: 0 })
    db.close()
  })

  it('rev tăng nghiêm ngặt kể cả trong cùng mili giây và vượt rev cũ', () => {
    const a = nextRev()
    const b = nextRev()
    expect(b).toBeGreaterThan(a)
    const future = Date.now() + 1e9
    expect(nextRev(future)).toBe(future + 1)
  })
})

describe('collectDescendants', () => {
  const page = (id: string, parentId: string | null, deleted?: 1): PageMeta => ({
    id, parentId, kind: 'doc', title: id, icon: '', order: 0, createdAt: 0, updatedAt: 0, favorite: 0, trashed: 0, deleted,
  })

  it('lấy cả cây con, bỏ trang đã xoá vĩnh viễn, không lặp vô hạn khi có vòng', () => {
    const all = [page('root', null), page('a', 'root'), page('b', 'a'), page('dead', 'root', 1), page('x', 'y'), page('y', 'x')]
    expect(collectDescendants('root', all).sort()).toEqual(['a', 'b', 'root'])
    expect(collectDescendants('x', all).sort()).toEqual(['x', 'y'])
  })
})
