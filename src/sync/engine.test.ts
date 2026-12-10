import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/fakeSupabase'
import * as dbm from '@/db'
import * as engine from './engine'
import { getItems, putItem, removeItem } from '@/lib/planner'

vi.mock('@/lib/supabase', async () => {
  const { server } = await import('@/test/fakeSupabase')
  return { supabase: server.client(), cloudEnabled: true }
})

/* Mỗi "thiết bị" = một kho IndexedDB riêng + localStorage riêng (con trỏ kéo về),
 * cùng một tài khoản trên một máy chủ giả. */

const UID = 'user-1'
let seq = 0

class Device {
  store = new Map<string, string>()
  name = `muc-test-${++seq}`
}

let active: Device | null = null

async function use(dev: Device) {
  if (active === dev) return
  await leave()
  localStorage.clear()
  for (const [k, v] of dev.store) localStorage.setItem(k, v)
  dbm.switchDatabase(dev.name)
  server.uid = UID
  engine.startSync(UID)
  active = dev
  // chờ lượt đồng bộ tự chạy khi khởi động (hẹn giờ 0 ms) xong để test kiểm soát từng lượt
  await new Promise((r) => setTimeout(r, 1))
  await engine.syncNow()
}

async function leave() {
  if (!active) return
  await engine.stopSync()
  active.store = new Map(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map((k) => [k, localStorage.getItem(k)!]))
  active = null
}

async function sync(dev: Device) {
  await use(dev)
  await engine.syncNow()
}

const docOf = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const textOf = (c?: Pick<dbm.PageContent, 'doc'>) => c?.doc?.content?.[0]?.content?.[0]?.text

async function edit(dev: Device, id: string, text: string) {
  await use(dev)
  await dbm.db.contents.update(id, { doc: docOf(text) })
}

beforeEach(() => {
  server.reset()
  active = null
})
afterEach(async () => {
  await leave()
  vi.useRealTimers()
})

describe('đẩy lên', () => {
  it('trang mới lên máy chủ kèm user_id, rev; xoá cờ chờ đồng bộ', async () => {
    const a = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { title: 'Sinh học', doc: docOf('tế bào') })
    expect(await engine.countPending()).toBe(2)

    await sync(a)

    expect(server.get('pages', id)).toMatchObject({ id, user_id: UID, title: 'Sinh học', kind: 'doc', deleted: false })
    expect(server.get('page_contents', id)).toMatchObject({ doc: docOf('tế bào') })
    const local = await dbm.db.pages.get(id)
    expect(server.get('pages', id)!.rev).toBe(local!.rev)
    expect(await engine.countPending()).toBe(0)
    expect(engine.getSyncState()).toMatchObject({ status: 'idle', error: '' })
  })

  it('sửa trong lúc đang đẩy → vẫn giữ cờ chờ, lượt sau đẩy nốt', async () => {
    const a = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: docOf('v1') })
    let once = true
    server.beforeOp = async (table, op) => {
      if (table === 'page_contents' && op === 'upsert' && once) {
        once = false
        await dbm.db.contents.update(id, { doc: docOf('v2') })
      }
    }
    await sync(a)
    // Máy chủ nhận v1 (bản đọc trước khi sửa), bản v2 vẫn chờ
    expect(textOf((await dbm.db.contents.get(id))!)).toBe('v2')
    expect((await dbm.db.contents.get(id))!.dirty).toBe(1)

    await engine.syncNow()
    expect(server.get('page_contents', id)!.doc).toEqual(docOf('v2'))
    expect(await engine.countPending()).toBe(0)
  })

  it('lỗi máy chủ → trạng thái lỗi, không mất thay đổi, lần sau thành công', async () => {
    const a = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: docOf('x') })
    server.failNext('pages', 'upsert')
    await sync(a)
    expect(engine.getSyncState().status).toBe('error')
    expect(await engine.countPending()).toBe(2)
    expect(server.get('pages', id)).toBeUndefined()

    await engine.syncNow()
    expect(engine.getSyncState().status).toBe('idle')
    expect(server.get('pages', id)).toBeDefined()
  })

  it('gọi syncNow khi đang chạy → chờ được cả lượt chạy thêm, thay đổi giữa chừng cũng lên', async () => {
    const a = new Device()
    await use(a)
    const first = await dbm.createPage('doc', null, { doc: docOf('1') })
    let second = ''
    let once = true
    server.beforeOp = async (table, op) => {
      if (table === 'pages' && op === 'select' && once) {
        once = false
        second = await dbm.createPage('doc', null, { doc: docOf('2') })
      }
    }
    const p1 = engine.syncNow()
    const p2 = engine.syncNow()
    expect(p2).toBe(p1)
    await p1
    expect(server.get('pages', first)).toBeDefined()
    expect(second).not.toBe('')
    expect(server.get('page_contents', second)!.doc).toEqual(docOf('2'))
  })
})

describe('kéo về giữa hai thiết bị', () => {
  it('trang tạo ở máy A xuất hiện ở máy B, không bị đánh dấu chờ', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { title: 'Hoá', doc: docOf('mol') })
    await sync(a)

    await sync(b)
    expect(await dbm.db.pages.get(id)).toMatchObject({ title: 'Hoá', dirty: 0 })
    expect(textOf(await dbm.db.contents.get(id))).toBe('mol')
    expect(await engine.countPending()).toBe(0)
  })

  it('sửa ở B → A nhận, báo trang đang mở, lưu bản cũ vào lịch sử phiên bản', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: docOf('bản A') })
    await sync(a)
    await sync(b)
    await edit(b, id, 'bản B')
    await sync(b)

    const seen: string[] = []
    const off = engine.onRemoteContent((ids) => seen.push(...ids))
    await sync(a)
    off()
    expect(textOf(await dbm.db.contents.get(id))).toBe('bản B')
    expect(seen).toEqual([id])
    const versions = await dbm.db.versions.where('pageId').equals(id).toArray()
    expect(versions.map((v) => [v.reason, textOf(v)])).toContainEqual(['remote', 'bản A'])
  })

  it('cùng sửa khi ngoại tuyến → bản sửa sau thắng ở cả hai máy, bản thua còn trong lịch sử', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: docOf('gốc') })
    await sync(a)
    await sync(b)

    await edit(a, id, 'A sửa trước')
    await new Promise((r) => setTimeout(r, 5))
    await edit(b, id, 'B sửa sau')

    // Máy sửa trước đồng bộ sau: máy chủ bỏ bản của A, A kéo về bản của B
    await sync(b)
    await sync(a)
    expect(server.get('page_contents', id)!.doc).toEqual(docOf('B sửa sau'))
    expect(textOf(await dbm.db.contents.get(id))).toBe('B sửa sau')
    expect(await engine.countPending()).toBe(0)
    const lost = await dbm.db.versions.where('pageId').equals(id).toArray()
    expect(lost.map((v) => textOf(v))).toContain('A sửa trước')
  })

  it('đồng hồ máy chậm hơn máy khác vẫn đẩy được bản sửa mới', async () => {
    const a = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: docOf('gốc') })
    await sync(a)
    // Máy khác (đồng hồ chạy nhanh 1 giờ) đã sửa trang này
    const ahead = Date.now() + 3_600_000
    server.write('page_contents', { id, user_id: UID, doc: docOf('máy nhanh'), notebook: null, rev: ahead })
    await engine.syncNow()
    expect(textOf(await dbm.db.contents.get(id))).toBe('máy nhanh')

    await dbm.db.contents.update(id, { doc: docOf('sửa tiếp') })
    expect((await dbm.db.contents.get(id))!.rev).toBeGreaterThan(ahead)
    await engine.syncNow()
    expect(server.get('page_contents', id)!.doc).toEqual(docOf('sửa tiếp'))
  })

  it('kéo đủ khi có nhiều trang hơn một lượt (phân trang theo con trỏ)', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const ids: string[] = []
    for (let i = 0; i < 45; i++) ids.push(await dbm.createPage('doc', null, { doc: docOf(`trang ${i}`) }))
    await sync(a)

    await sync(b)
    const got = await dbm.db.contents.bulkGet(ids)
    expect(got.map(textOf)).toEqual(ids.map((_, i) => `trang ${i}`))
  })

  it('xoá vĩnh viễn: dọn nội dung + tệp trên máy chủ, máy khác cũng xoá', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const fileId = 'pdf-0001'
    await dbm.db.files.add({ id: fileId, name: 'a.pdf', type: 'application/pdf', blob: new NodeBlob(['%PDF']) as unknown as Blob, createdAt: Date.now() })
    const nb = { ...dbm.newNotebook(), pdfId: fileId }
    const id = await dbm.createPage('notebook', null, { title: 'Sổ', notebook: nb })
    await sync(a)
    expect(server.storage.has(`${UID}/${fileId}`)).toBe(true)
    expect(server.get('files', fileId)).toMatchObject({ name: 'a.pdf', size: 4 })

    await sync(b)
    expect(await dbm.db.contents.get(id)).toBeDefined()
    // B tải tệp khi cần
    expect(await (await engine.fetchRemoteFile(fileId))!.text()).toBe('%PDF')

    await use(a)
    await dbm.deleteForever(id)
    await engine.syncNow()
    expect(server.get('pages', id)).toMatchObject({ deleted: true, title: '' })
    expect(server.get('page_contents', id)).toBeUndefined()
    expect(server.get('files', fileId)).toBeUndefined()
    expect(server.storage.has(`${UID}/${fileId}`)).toBe(false)

    await sync(b)
    expect(await dbm.db.pages.get(id)).toMatchObject({ deleted: 1 })
    expect(await dbm.db.contents.get(id)).toBeUndefined()
  })
})

describe('dữ liệu học tập (items)', () => {
  it('việc cần làm đồng bộ, xoá cũng đồng bộ', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await putItem('task', { title: 'Ôn hoá', status: 'todo', priority: 2, order: 1, createdAt: 1 })
    await sync(a)
    expect(server.get('items', id)).toMatchObject({ kind: 'task', deleted: false, data: { title: 'Ôn hoá' } })

    await sync(b)
    expect((await getItems('task')).map((t) => t.title)).toEqual(['Ôn hoá'])

    await use(a)
    await removeItem(id)
    await engine.syncNow()
    await sync(b)
    expect(await getItems('task')).toEqual([])
  })

  it('máy chủ chưa có bảng items → trang vẫn đồng bộ, việc chờ tới khi có bảng', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    server.missing.add('items')
    const a = new Device()
    await use(a)
    const page = await dbm.createPage('doc', null, { doc: docOf('x') })
    const task = await putItem('task', { title: 'chờ', status: 'todo', priority: 0, order: 1, createdAt: 1 })
    await engine.syncNow()
    expect(engine.getSyncState().status).toBe('idle')
    expect(server.get('pages', page)).toBeDefined()
    expect(await engine.countPending()).toBe(1)
    expect(warn).toHaveBeenCalledTimes(1)

    // Chạy migration rồi đăng nhập lại → đẩy nốt
    server.missing.clear()
    await leave()
    await use(a)
    await engine.syncNow()
    expect(server.get('items', task)).toBeDefined()
    expect(await engine.countPending()).toBe(0)
  })
})

describe('bản ghi âm (items kind memo/prompt)', () => {
  it('máy chủ chưa nới ràng buộc kind → việc vẫn lên, bản ghi chờ trên máy tới khi chạy migration', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = new Device()
    await use(a)
    const task = await putItem('task', { title: 'Ôn', status: 'todo', priority: 0, order: 1, createdAt: 1 })
    await dbm.db.items.put({ id: 'memo-1', kind: 'memo', data: { title: 'Speaking', fileId: 'f1', createdAt: 1, duration: 1000 }, deleted: 0 })
    server.failNext('items', 'upsert', { code: '23514', message: 'new row for relation "items" violates check constraint "items_kind_check"' })
    await engine.syncNow()
    expect(engine.getSyncState().status).toBe('idle')
    expect(server.get('items', task)).toBeDefined()
    expect(server.get('items', 'memo-1')).toBeUndefined()
    expect(await engine.countPending()).toBe(1)
    expect(warn).toHaveBeenCalled()

    // Đã chạy migration → lượt sau đẩy nốt
    await engine.syncNow()
    expect(server.get('items', 'memo-1')).toMatchObject({ kind: 'memo', data: { title: 'Speaking' } })
    expect(await engine.countPending()).toBe(0)
  })
})

describe('chuyển tài khoản giữa lúc đồng bộ', () => {
  it('lượt đang chạy không ghi dữ liệu của tài khoản cũ sang kho mới', async () => {
    const a = new Device()
    await use(a)
    await dbm.createPage('doc', null, { doc: docOf('riêng tư') })
    await sync(a)

    const fresh = new Device()
    await use(fresh)
    const guest = `muc-guest-${seq}`
    server.beforeOp = (table, op) => {
      if (table === 'pages' && op === 'select') {
        server.beforeOp = null
        void engine.stopSync()
        dbm.switchDatabase(guest)
      }
    }
    await engine.syncNow()
    active = null
    expect(dbm.currentDbName).toBe(guest)
    expect(await dbm.db.pages.count()).toBe(0)
    expect(await dbm.db.contents.count()).toBe(0)
  })
})
