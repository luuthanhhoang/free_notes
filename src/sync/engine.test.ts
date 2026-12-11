import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/fakeSupabase'
import * as dbm from '@/db'
import * as engine from './engine'
import * as yengine from './yengine'
import { getItems, putItem, removeItem } from '@/lib/planner'

vi.mock('@/lib/supabase', async () => {
  const { server } = await import('@/test/fakeSupabase')
  const supabase = server.client()
  return { supabase, cloudEnabled: true, loadSupabase: async () => supabase }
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

const parasOf = (...texts: string[]) => ({ type: 'doc', content: texts.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) })
const parasIn = (c?: Pick<dbm.PageContent, 'doc'>) => (c?.doc?.content ?? []).map((p) => (p.content ?? []).map((t) => t.text).join(''))

async function editDoc(dev: Device, id: string, doc: object) {
  await use(dev)
  await dbm.db.contents.update(id, { doc })
}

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

  it('cùng sửa khi ngoại tuyến → gộp cả hai (Yjs), không bản nào đè bản nào', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: parasOf('đoạn 1', 'đoạn 2') })
    await sync(a)
    await sync(b)

    await editDoc(a, id, parasOf('đoạn 1 — A thêm', 'đoạn 2'))
    await editDoc(b, id, parasOf('đoạn 1', 'đoạn 2 — B thêm'))

    await sync(b)
    await sync(a)
    await sync(b)
    for (const dev of [a, b]) {
      await use(dev)
      expect(parasIn(await dbm.db.contents.get(id))).toEqual(['đoạn 1 — A thêm', 'đoạn 2 — B thêm'])
      expect(await engine.countPending()).toBe(0)
    }
    // JSON trên máy chủ (trang công khai, bản cũ đọc) cũng đã gộp
    expect(parasIn(server.get('page_contents', id) as unknown as dbm.PageContent)).toEqual(['đoạn 1 — A thêm', 'đoạn 2 — B thêm'])
  })

  it('sổ viết tay vẫn last-write-wins: bản sửa sau thắng, bản thua còn trong lịch sử', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const inked = (paper: dbm.Paper) => {
      const nb = dbm.newNotebook(paper)
      nb.sheets[0].strokes.push({ id: paper, tool: 'pen', color: '#000', size: 2, points: [[1, 1, 0.5]] })
      return nb
    }
    const id = await dbm.createPage('notebook', null, { notebook: inked('grid') })
    await sync(a)
    await sync(b)
    await use(a)
    await dbm.db.contents.update(id, { notebook: inked('lined') })
    await new Promise((r) => setTimeout(r, 5))
    await use(b)
    await dbm.db.contents.update(id, { notebook: inked('dotted') })
    await sync(b)
    await sync(a)
    expect((await dbm.db.contents.get(id))!.notebook!.paper).toBe('dotted')
    const lost = await dbm.db.versions.where('pageId').equals(id).toArray()
    expect(lost.map((v) => v.notebook?.paper)).toContain('lined')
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
    // máy bận (nhiều tệp test chạy song song): 45 trang có thể cần thêm lượt mới đẩy hết → đẩy tới khi không còn gì chờ
    for (let i = 0; i < 5 && (await engine.countPending()); i++) await engine.syncNow()
    expect(await engine.countPending()).toBe(0)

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

describe('liên kết (items kind link)', () => {
  it('liên kết bộ thẻ đi giữa hai máy; cùng liên kết một cặp không sinh trùng; bỏ liên kết, thùng rác đồng bộ', async () => {
    const { addLink, getLinks, removeLink } = await import('@/links/store')
    const { linkIdFor } = await import('@/links/model')
    const a = new Device()
    const b = new Device()
    await use(a)
    const family = await dbm.createPage('folder', null, { title: 'Family' })
    const vocab = await dbm.createPage('doc', null, { title: 'Từ vựng', doc: docOf('x') })
    await sync(a)
    await sync(b)

    // cả hai máy cùng liên kết (ngoại tuyến) → một bản ghi theo id cố định
    await use(a)
    expect(await addLink(family, vocab)).toBe(true)
    expect(await addLink(family, vocab)).toBe(false)
    await use(b)
    await addLink(family, vocab)
    await sync(a)
    await sync(b)
    await sync(a)
    expect(server.rows('items').filter((r) => r.kind === 'link')).toHaveLength(1)
    expect(server.get('items', linkIdFor('deck', family, vocab))).toMatchObject({ kind: 'link', deleted: false, data: { rel: 'deck', from: family, to: vocab } })
    expect((await getLinks()).map((l) => [l.from, l.to])).toEqual([[family, vocab]])
    expect(await engine.countPending()).toBe(0)

    // đầu kia vào thùng rác ở A → B thấy liên kết ẩn; khôi phục → hiện lại (bản ghi không đổi)
    await use(a)
    await dbm.trashPage(vocab)
    await sync(a)
    await sync(b)
    expect(await getLinks()).toEqual([])
    await use(a)
    await dbm.restorePage(vocab)
    await sync(a)
    await sync(b)
    expect(await getLinks()).toHaveLength(1)

    // bỏ liên kết ở B → A cũng mất
    await removeLink(family, vocab)
    await sync(b)
    await sync(a)
    expect(await getLinks()).toEqual([])
  })

  it('máy chủ chưa chạy migration liên kết → liên kết giữ trên máy, lên sau khi chạy', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { addLink } = await import('@/links/store')
    const a = new Device()
    await use(a)
    await addLink('f1', 'd1')
    server.failNext('items', 'upsert', { code: '23514', message: 'new row for relation "items" violates check constraint "items_kind_check"' })
    await engine.syncNow()
    expect(engine.getSyncState().status).toBe('idle')
    expect(await engine.countPending()).toBe(1)
    await engine.syncNow()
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

/* ---------- Yjs: nội dung trang văn bản (docs/yjs.md) ---------- */

const cardDoc = (text: string) => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text }] },
    {
      type: 'details',
      attrs: { open: false, card: { id: 'card-1', due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 } },
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'H2O là gì?' }] },
        { type: 'detailsContent', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nước' }] }] },
      ],
    },
  ],
})
const cardIn = (c?: Pick<dbm.PageContent, 'doc'>) => c?.doc?.content?.find((n) => n.type === 'details')?.attrs?.card as Record<string, unknown> | undefined
const allText = (c?: Pick<dbm.PageContent, 'doc'>) => JSON.stringify(c?.doc ?? null).match(/"text":"[^"]*"/g)?.map((t) => t.slice(8, -1)) ?? []

/** Trang kiểu cũ: chỉ có JSON trên máy chủ, chưa có Yjs (do bản app cũ tạo) */
function legacyPage(id: string, doc: object, rev = Date.now()) {
  server.write('pages', { id, user_id: UID, parent_id: null, kind: 'doc', title: 'Cũ', icon: '', sort_order: 0, favorite: false, trashed: false, deleted: false, is_public: false, created_at: rev, updated_at: rev, rev })
  server.write('page_contents', { id, user_id: UID, doc, notebook: null, rev })
}

describe('Yjs', () => {
  it('chuyển JSON cũ → Y.Doc đúng một lần dù hai máy cùng chuyển, không nhân đôi chữ', async () => {
    legacyPage('legacy-01', parasOf('một', 'hai'))
    const a = new Device()
    const b = new Device()
    await sync(a)
    await sync(b)
    expect(server.rows('page_updates').filter((r) => r.page_id === 'legacy-01').map((r) => r.kind)).toEqual(['seed'])
    await editDoc(a, 'legacy-01', parasOf('một', 'hai', 'ba từ A'))
    await editDoc(b, 'legacy-01', parasOf('không từ B', 'một', 'hai'))
    await sync(a)
    await sync(b)
    await sync(a)
    for (const dev of [a, b]) {
      await use(dev)
      expect(parasIn(await dbm.db.contents.get('legacy-01'))).toEqual(['không từ B', 'một', 'hai', 'ba từ A'])
    }
  })

  it('JSON do bản app cũ ghi được đưa vào Y.Doc đúng một lần, máy cũ không làm hỏng dữ liệu', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: parasOf('gốc') })
    await sync(a)
    await sync(b)
    // Bản cũ chỉ biết id, doc, notebook, rev — không gửi y_rev
    const row = server.get('page_contents', id)!
    expect(row.y_rev).toBe(row.rev)
    server.write('page_contents', { id, user_id: UID, doc: parasOf('gốc', 'máy cũ thêm'), notebook: null, rev: Number(row.rev) + 10 })
    await sync(a)
    await sync(b)
    await sync(a)
    expect(server.rows('page_updates').filter((r) => r.page_id === id && r.kind === 'json')).toHaveLength(1)
    for (const dev of [a, b]) {
      await use(dev)
      expect(parasIn(await dbm.db.contents.get(id))).toEqual(['gốc', 'máy cũ thêm'])
    }
    const fresh = server.get('page_contents', id)!
    expect(fresh.y_rev).toBe(fresh.rev)
  })

  it('xung đột seed: máy chuyển từ JSON cũ hơn dùng Y.Doc của máy chủ, chữ của mình áp lên trên, bản kia còn trong lịch sử', async () => {
    legacyPage('legacy-02', parasOf('gốc'))
    const a = new Device()
    const b = new Device()
    // B tải trang khi còn chạy bản cũ (tắt Yjs) rồi sửa ngoại tuyến
    b.store.set('fn:yjs-off', '1')
    await use(b)
    expect(await dbm.db.ydocs.count()).toBe(0)
    await dbm.db.contents.update('legacy-02', { doc: parasOf('gốc', 'B sửa ngoại tuyến') })
    await leave()
    b.store.delete('fn:yjs-off')
    // A chuyển trang và sửa tiếp
    await sync(a)
    await editDoc(a, 'legacy-02', parasOf('gốc', 'A sửa'))
    await sync(a)
    // B cập nhật app, có mạng lại: seed của B khác seed trên máy chủ
    await sync(b)
    await sync(b)
    const local = await dbm.db.contents.get('legacy-02')
    expect(parasIn(local)).toContain('B sửa ngoại tuyến')
    expect(allText(local).filter((t) => t === 'gốc')).toHaveLength(1)
    const versions = await dbm.db.versions.where('pageId').equals('legacy-02').toArray()
    expect(versions.flatMap((v) => allText(v))).toContain('A sửa')
    // Chỉ một seed trên máy chủ, hai máy hội tụ
    expect(server.rows('page_updates').filter((r) => r.page_id === 'legacy-02' && r.kind === 'seed')).toHaveLength(1)
    await sync(a)
    expect(parasIn(await dbm.db.contents.get('legacy-02'))).toEqual(parasIn(local))
  })

  it('chấm thẻ ở máy A trong khi máy B sửa chữ → giữ cả lịch ôn lẫn chữ', async () => {
    const { queueSched, flush } = await import('@/review/store')
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: cardDoc('Hoá học') })
    await sync(a)
    await sync(b)

    await use(a)
    queueSched({ pageId: id, cardId: 'card-1', ord: '' }, { due: 123456, ivl: 3, ease: 2.6, reps: 1, lapses: 0 } as never)
    await flush()
    expect(cardIn(await dbm.db.contents.get(id))).toMatchObject({ due: 123456, reps: 1 })
    await editDoc(b, id, { ...cardDoc('Hoá học — B ghi thêm'), content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hoá học — B ghi thêm' }] }, cardDoc('').content[1]] })

    await sync(b)
    await sync(a)
    await sync(b)
    for (const dev of [a, b]) {
      await use(dev)
      const c = await dbm.db.contents.get(id)
      expect(parasIn(c)[0]).toBe('Hoá học — B ghi thêm')
      expect(cardIn(c)).toMatchObject({ id: 'card-1', due: 123456, reps: 1 })
    }
  })

  it('khôi phục phiên bản là một lần sửa Yjs, đồng bộ sang máy khác', async () => {
    const { restoreVersion } = await import('@/lib/versions')
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: parasOf('v1') })
    await sync(a)
    await editDoc(a, id, parasOf('v2'))
    await sync(a)
    await sync(b)
    await use(a)
    await restoreVersion({ pageId: id, at: 1, reason: 'manual', doc: parasOf('v1') })
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['v1'])
    await sync(a)
    await sync(b)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['v1'])
  })

  it('gộp phía máy chủ: snapshot thay các hàng cũ, máy mới vẫn đủ nội dung', async () => {
    yengine.yTuning.serverCompact = 3
    try {
      const a = new Device()
      await use(a)
      const id = await dbm.createPage('doc', null, { doc: parasOf('0') })
      await sync(a)
      const texts = ['0']
      for (let i = 1; i <= 6; i++) {
        texts.push(String(i))
        await dbm.db.contents.update(id, { doc: parasOf(...texts) })
        await engine.syncNow()
      }
      await engine.syncNow()
      const rows = server.rows('page_updates').filter((r) => r.page_id === id)
      expect(rows.some((r) => r.kind === 'snapshot')).toBe(true)
      expect(rows.filter((r) => r.kind === 'update').length).toBeLessThanOrEqual(3)
      expect(rows.filter((r) => r.kind === 'seed')).toHaveLength(1)

      const c = new Device()
      await sync(c)
      expect(parasIn(await dbm.db.contents.get(id))).toEqual(texts)
    } finally {
      yengine.yTuning.serverCompact = 100
    }
  })

  it('máy mất dữ liệu Yjs trên máy (con trỏ vẫn giữ) → không dựng JSON rỗng, tự kéo lại đủ nhật ký', async () => {
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: parasOf('một', 'hai') })
    await sync(a)
    await sync(b)
    // Kho Yjs của B bị xoá (vd: nâng cấp IndexedDB lỗi) nhưng con trỏ kéo về vẫn còn
    await dbm.db.ydocs.clear()
    await dbm.db.yupdates.clear()
    await editDoc(a, id, parasOf('một', 'hai', 'ba'))
    await sync(a)
    await sync(b)
    await sync(b)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['một', 'hai', 'ba'])
    expect(parasIn(server.get('page_contents', id) as unknown as dbm.PageContent)).toEqual(['một', 'hai', 'ba'])
  })

  it('máy chủ chưa có bảng page_updates → vẫn đồng bộ JSON như cũ, không lỗi', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    server.missing.add('page_updates')
    const a = new Device()
    const b = new Device()
    await use(a)
    const id = await dbm.createPage('doc', null, { doc: parasOf('x') })
    await sync(a)
    expect(engine.getSyncState()).toMatchObject({ status: 'idle', error: '' })
    expect(await engine.countPending()).toBe(0)
    await sync(b)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['x'])
    await editDoc(b, id, parasOf('x', 'y'))
    await sync(b)
    await sync(a)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['x', 'y'])
    expect(warn).toHaveBeenCalled()
  })
})
