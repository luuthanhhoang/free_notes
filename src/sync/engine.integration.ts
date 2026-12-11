import { Blob as NodeBlob } from 'node:buffer'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import * as dbm from '@/db'
import * as engine from './engine'
import { getItems, putItem } from '@/lib/planner'

/* Đồng bộ thật với Supabase chạy trên máy (npx supabase start, đã chạy đủ migration).
 * Chạy: npm run test:integration. Không có máy chủ thì cả tệp được bỏ qua.
 * Mỗi "thiết bị" = một supabase client đăng nhập riêng + kho IndexedDB riêng + localStorage riêng. */

const URL_ = process.env.MUC_IT_SUPABASE_URL!
const KEY = process.env.MUC_IT_SUPABASE_KEY!

// Bộ máy đồng bộ dùng một client chung → trỏ nó tới client của thiết bị đang dùng
let current: SupabaseClient | null = null
vi.mock('@/lib/supabase', () => ({
  cloudEnabled: true,
  loadSupabase: async () => current,
  supabase: new Proxy(
    {},
    {
      get(_t, k) {
        const v = (current as unknown as Record<PropertyKey, unknown>)[k]
        return typeof v === 'function' ? v.bind(current) : v
      },
    },
  ),
}))

const up = await fetch(`${URL_}/auth/v1/health`, { headers: { apikey: KEY } })
  .then((r) => r.ok)
  .catch(() => false)

const run = Math.random().toString(36).slice(2, 8)
const password = `It-${crypto.randomUUID()}`
// fetch của happy-dom không hiểu Blob của Node (Blob mà fake-indexeddb giữ được) → đổi sang bytes trước khi gửi
const fetchCompat: typeof fetch = async (input, init) => {
  const body = init?.body as unknown
  if (body instanceof NodeBlob) init = { ...init, body: new Uint8Array(await body.arrayBuffer()) }
  return fetch(input, init)
}
const newClient = () =>
  createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: fetchCompat } })

interface User {
  id: string
  email: string
  client: SupabaseClient
}
const users: User[] = []

async function signUp(tag: string): Promise<User> {
  const client = newClient()
  const email = `sync-${tag}-${run}@example.test`
  const { data, error } = await client.auth.signUp({ email, password })
  if (error) throw error
  if (!data.session) throw new Error('Supabase cục bộ đang bật xác nhận email — tắt enable_confirmations để chạy test')
  const u = { id: data.user!.id, email, client }
  users.push(u)
  return u
}

class Device {
  name = `muc-it-${run}-${Math.random().toString(36).slice(2, 7)}`
  store = new Map<string, string>()
  constructor(
    public user: User,
    public client: SupabaseClient,
  ) {}
  static async of(user: User) {
    const client = newClient()
    const { error } = await client.auth.signInWithPassword({ email: user.email, password })
    if (error) throw error
    return new Device(user, client)
  }
}

let active: Device | null = null

async function use(dev: Device) {
  if (active === dev) return
  await leave()
  localStorage.clear()
  for (const [k, v] of dev.store) localStorage.setItem(k, v)
  current = dev.client
  dbm.switchDatabase(dev.name)
  engine.startSync(dev.user.id)
  active = dev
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
  expect(engine.getSyncState()).toMatchObject({ status: 'idle', error: '' })
}

/** Chờ tới khi điều kiện đúng (không gọi syncNow — dùng cho thời gian thực) */
async function until(fn: () => Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

const parasOf = (...texts: string[]) => ({ type: 'doc', content: texts.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) })
const parasIn = (c?: { doc?: unknown }) =>
  (((c?.doc as { content?: { content?: { text?: string }[] }[] })?.content ?? []).filter((p) => p.content !== undefined || true) as { type?: string; content?: { text?: string }[] }[])
    .filter((p) => p.type === 'paragraph')
    .map((p) => (p.content ?? []).map((t) => t.text).join(''))
const cardDoc = (text: string) => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text }] },
    {
      type: 'details',
      attrs: { open: false, card: { id: 'card-it', due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 } },
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'H2O?' }] },
        { type: 'detailsContent', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nước' }] }] },
      ],
    },
  ],
})
const cardIn = (c?: { doc?: { content?: { type?: string; attrs?: Record<string, unknown> }[] } }) =>
  c?.doc?.content?.find((n) => n.type === 'details')?.attrs?.card as Record<string, unknown> | undefined
const docOf = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const textOf = (c?: Pick<dbm.PageContent, 'doc'>) => c?.doc?.content?.[0]?.content?.[0]?.text

let alice: User
let bob: User

describe.skipIf(!up)('đồng bộ với Supabase cục bộ', () => {
  beforeAll(async () => {
    alice = await signUp('alice')
    bob = await signUp('bob')
  })

  afterEach(async () => {
    await leave()
  })

  afterAll(async () => {
    // Dọn: tệp trong Storage rồi xoá tài khoản (bảng tự xoá theo on delete cascade)
    for (const u of users) {
      const { data } = await u.client.storage.from('files').list(u.id)
      if (data?.length) await u.client.storage.from('files').remove(data.map((f) => `${u.id}/${f.name}`))
      await u.client.rpc('delete_my_account')
    }
  })

  it('trang, nội dung, PDF và việc cần làm đi từ máy 1 sang máy 2', async () => {
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const fileId = `pdf-${run}-1`
    await dbm.db.files.add({ id: fileId, name: 'de-cuong.pdf', type: 'application/pdf', blob: new NodeBlob(['%PDF-1.4 test']) as unknown as Blob, createdAt: Date.now() })
    const nb = await dbm.createPage('notebook', null, { title: 'Sổ Lý', notebook: { ...dbm.newNotebook(), pdfId: fileId } })
    const doc = await dbm.createPage('doc', null, { title: 'Ghi chú Hoá', doc: docOf('Liên kết ion') })
    const folder = await dbm.createPage('folder', null, { title: 'Học kỳ 1' })
    const task = await putItem('task', { title: 'Ôn chương 3', status: 'todo', priority: 2, order: 1, createdAt: Date.now() })
    await sync(a1)
    expect(await engine.countPending()).toBe(0)

    await sync(a2)
    expect(await dbm.db.pages.get(doc)).toMatchObject({ title: 'Ghi chú Hoá', dirty: 0 })
    expect(await dbm.db.pages.get(folder)).toMatchObject({ kind: 'folder' })
    expect(textOf(await dbm.db.contents.get(doc))).toBe('Liên kết ion')
    expect((await dbm.db.contents.get(nb))?.notebook?.pdfId).toBe(fileId)
    expect((await getItems('task')).find((t) => t.id === task)?.title).toBe('Ôn chương 3')
    const blob = await engine.fetchRemoteFile(fileId)
    expect(await blob?.text()).toBe('%PDF-1.4 test')
    expect(await engine.countPending()).toBe(0)
  })

  it('môn học (items kind subject) đi từ máy 1 sang máy 2, kèm danh sách việc của môn', async () => {
    const { markSubject } = await import('@/subjects/store')
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const folder = await dbm.createPage('folder', null, { title: 'Giải tích 1' })
    const id = await markSubject(folder, { color: '#2f80ed', code: 'MATH101', room: 'B4-302' })
    await sync(a1)
    expect(await engine.countPending()).toBe(0)

    await sync(a2)
    const rec = await dbm.db.items.get(id)
    expect(rec).toMatchObject({ kind: 'subject', deleted: 0, dirty: 0, data: { folderId: folder, code: 'MATH101', color: '#2f80ed' } })
    const list = await dbm.db.items.get(rec!.data.listId as string)
    expect(list).toMatchObject({ kind: 'tasklist', data: { name: 'Giải tích 1', color: '#2f80ed' } })
  })

  it('liên kết bộ thẻ (items kind link) đi từ máy 1 sang máy 2, bỏ liên kết cũng đồng bộ', async () => {
    const { addLink, getLinks, removeLink } = await import('@/links/store')
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const family = await dbm.createPage('folder', null, { title: 'Family' })
    const vocab = await dbm.createPage('doc', null, { title: 'Từ vựng Family', doc: docOf('x') })
    await addLink(family, vocab)
    await sync(a1)
    expect(await engine.countPending()).toBe(0)

    await sync(a2)
    expect((await getLinks()).map((l) => [l.from, l.to])).toEqual([[family, vocab]])
    await removeLink(family, vocab)
    await sync(a2)
    await sync(a1)
    expect(await getLinks()).toEqual([])
  })

  it('RLS: người khác không thấy, không ghi đè được dữ liệu của mình', async () => {
    const a1 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { title: 'Bí mật', doc: docOf('của Alice') })
    await sync(a1)

    // Bob đồng bộ trên máy mới: không nhận được gì của Alice
    const b1 = await Device.of(bob)
    await sync(b1)
    expect(await dbm.db.pages.get(id)).toBeUndefined()

    // Bob cố ghi đè trực tiếp lên trang của Alice → bị chặn, dữ liệu Alice giữ nguyên
    const { error } = await bob.client
      .from('pages')
      .upsert({ id, kind: 'doc', title: 'bị chiếm', created_at: 0, updated_at: 0, rev: Date.now() + 1e9 }, { onConflict: 'id' })
    expect(error).not.toBeNull()
    const { data } = await alice.client.from('pages').select('title').eq('id', id).single()
    expect(data?.title).toBe('Bí mật')
    // ... và không đọc được tệp của Alice
    const { data: files } = await bob.client.storage.from('files').list(alice.id)
    expect(files ?? []).toEqual([])
  })

  it('máy chủ giữ bản mới hơn: bản cũ gửi lên bị bỏ qua lặng lẽ', async () => {
    const a1 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { title: 'LWW', doc: docOf('mới') })
    await sync(a1)
    const { data: row } = await alice.client.from('page_contents').select('rev').eq('id', id).single()
    const { error } = await alice.client.from('page_contents').upsert({ id, doc: docOf('cũ'), rev: Number(row!.rev) - 1000 }, { onConflict: 'id' })
    expect(error).toBeNull()
    const { data } = await alice.client.from('page_contents').select('doc').eq('id', id).single()
    expect(data?.doc).toEqual(docOf('mới'))
  })

  it('cùng sửa khi ngoại tuyến (Yjs): cả hai đoạn chữ đều còn ở cả hai máy và trên máy chủ', async () => {
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { title: 'Gộp', doc: parasOf('mở đầu', 'kết') })
    await sync(a1)
    await sync(a2)

    await use(a1)
    await dbm.db.contents.update(id, { doc: parasOf('mở đầu', 'máy 1 viết khi ngoại tuyến', 'kết') })
    await leave()
    await use(a2)
    await dbm.db.contents.update(id, { doc: parasOf('mở đầu', 'kết', 'máy 2 viết khi ngoại tuyến') })
    await sync(a2)
    await sync(a1)
    await sync(a2)

    const want = ['mở đầu', 'máy 1 viết khi ngoại tuyến', 'kết', 'máy 2 viết khi ngoại tuyến']
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(want)
    await use(a1)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(want)
    const { data } = await alice.client.from('page_contents').select('doc, rev, y_rev').eq('id', id).single()
    expect(parasIn(data!)).toEqual(want)
    expect(Number(data!.y_rev)).toBe(Number(data!.rev))
  })

  it('chuyển JSON cũ sang Yjs đúng một lần dù hai máy cùng chuyển', async () => {
    // Trang do bản app cũ tạo: chỉ có JSON
    const id = `lg${run}${Date.now().toString(36)}`
    const now = Date.now()
    await alice.client.from('pages').upsert({ id, kind: 'doc', title: 'Cũ', created_at: now, updated_at: now, rev: now }, { onConflict: 'id' })
    await alice.client.from('page_contents').upsert({ id, doc: parasOf('một', 'hai'), rev: now }, { onConflict: 'id' })

    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await sync(a1)
    await sync(a2)
    await sync(a1)
    const { data: rows } = await alice.client.from('page_updates').select('id, kind').eq('page_id', id)
    expect(rows!.filter((r) => r.kind === 'seed')).toHaveLength(1)
    for (const dev of [a1, a2]) {
      await use(dev)
      expect(parasIn(await dbm.db.contents.get(id))).toEqual(['một', 'hai'])
    }
    // Sửa tiếp ở cả hai máy vẫn không nhân đôi chữ gốc
    await use(a1)
    await dbm.db.contents.update(id, { doc: parasOf('một', 'hai', 'ba') })
    await sync(a1)
    await sync(a2)
    expect(parasIn(await dbm.db.contents.get(id))).toEqual(['một', 'hai', 'ba'])
  })

  it('trang công khai /s/:id vẫn đọc được JSON đã gộp (không cần đăng nhập)', async () => {
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { title: 'Công khai', doc: parasOf('A') })
    await dbm.db.pages.update(id, { isPublic: 1 })
    await sync(a1)
    await sync(a2)
    await use(a2)
    await dbm.db.contents.update(id, { doc: parasOf('A', 'B') })
    await sync(a2)

    const anon = newClient()
    const { data, error } = await anon.from('page_contents').select('doc').eq('id', id).single()
    expect(error).toBeNull()
    expect(parasIn(data!)).toEqual(['A', 'B'])
    // Nhật ký Yjs không lộ ra ngoài
    const { data: upd } = await anon.from('page_updates').select('id').eq('page_id', id)
    expect(upd ?? []).toEqual([])
  })

  it('chấm thẻ ở máy A trong khi máy B sửa chữ: không mất bên nào', async () => {
    const { queueSched, flush } = await import('@/review/store')
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { doc: cardDoc('Hoá học') })
    await sync(a1)
    await sync(a2)

    await use(a1)
    queueSched({ pageId: id, cardId: 'card-it', ord: '' }, { due: 777, ivl: 2, ease: 2.5, reps: 1, lapses: 0 } as never)
    await flush()
    await leave()
    await use(a2)
    const d = cardDoc('Hoá học — máy B ghi thêm')
    await dbm.db.contents.update(id, { doc: d })
    await sync(a2)
    await sync(a1)
    await sync(a2)
    for (const dev of [a2, a1]) {
      await use(dev)
      const c = await dbm.db.contents.get(id)
      expect(parasIn(c)[0]).toBe('Hoá học — máy B ghi thêm')
      expect(cardIn(c)).toMatchObject({ id: 'card-it', due: 777, reps: 1 })
    }
  })

  it('RLS page_updates: người khác không đọc, không thêm được vào trang của mình', async () => {
    const a1 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { doc: parasOf('riêng') })
    await sync(a1)
    const { data: mine } = await alice.client.from('page_updates').select('id').eq('page_id', id)
    expect(mine!.length).toBeGreaterThan(0)
    const { data: seen } = await bob.client.from('page_updates').select('id').eq('page_id', id)
    expect(seen ?? []).toEqual([])
    const { error } = await bob.client.from('page_updates').insert({ id: `${id}:seed`, page_id: id, kind: 'seed', data: 'AAA=', hash: 'x' })
    expect(error).not.toBeNull()
  })

  it('đồng hồ máy chậm: bản sửa sau khi nhận bản từ máy nhanh vẫn được máy chủ nhận', async () => {
    const a1 = await Device.of(alice)
    await use(a1)
    const id = await dbm.createPage('doc', null, { doc: docOf('gốc') })
    await sync(a1)
    // Máy khác có đồng hồ nhanh 1 giờ ghi lên máy chủ
    const ahead = Date.now() + 3_600_000
    await alice.client.from('page_contents').upsert({ id, doc: docOf('máy nhanh'), rev: ahead }, { onConflict: 'id' })
    await engine.syncNow()
    expect(textOf(await dbm.db.contents.get(id))).toBe('máy nhanh')
    await dbm.db.contents.update(id, { doc: docOf('máy chậm sửa tiếp') })
    await engine.syncNow()
    const { data } = await alice.client.from('page_contents').select('doc').eq('id', id).single()
    expect(data?.doc).toEqual(docOf('máy chậm sửa tiếp'))
  })

  it('xoá vĩnh viễn: máy chủ dọn nội dung + tệp, máy kia cũng xoá', async () => {
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const fileId = `pdf-${run}-del`
    await dbm.db.files.add({ id: fileId, name: 'x.pdf', type: 'application/pdf', blob: new NodeBlob(['%PDF del']) as unknown as Blob, createdAt: Date.now() })
    const id = await dbm.createPage('notebook', null, { title: 'Sẽ xoá', notebook: { ...dbm.newNotebook(), pdfId: fileId } })
    await sync(a1)
    await sync(a2)
    expect(await dbm.db.contents.get(id)).toBeDefined()

    await use(a1)
    await dbm.deleteForever(id)
    await engine.syncNow()
    const { data: page } = await alice.client.from('pages').select('deleted, title').eq('id', id).single()
    expect(page).toEqual({ deleted: true, title: '' })
    const { data: content } = await alice.client.from('page_contents').select('id').eq('id', id)
    expect(content).toEqual([])
    const { data: fileRow } = await alice.client.from('files').select('id').eq('id', fileId)
    expect(fileRow).toEqual([])
    const { data: objects } = await alice.client.storage.from('files').list(alice.id, { search: fileId })
    expect(objects ?? []).toEqual([])

    await sync(a2)
    expect(await dbm.db.pages.get(id)).toMatchObject({ deleted: 1 })
    expect(await dbm.db.contents.get(id)).toBeUndefined()
  })

  it('kéo đủ khi nhiều hơn một lượt (45 trang > 40 nội dung mỗi lượt)', async () => {
    const a1 = await Device.of(alice)
    const a2 = await Device.of(alice)
    await use(a1)
    const ids: string[] = []
    for (let i = 0; i < 45; i++) ids.push(await dbm.createPage('doc', null, { doc: docOf(`trang ${i}`) }))
    await sync(a1)
    await sync(a2)
    const got = await dbm.db.contents.bulkGet(ids)
    expect(got.map((c) => textOf(c))).toEqual(ids.map((_, i) => `trang ${i}`))
  })

  it('thời gian thực: máy đang mở tự nhận trang mới và bản sửa nội dung, không cần bấm đồng bộ', async () => {
    const a2 = await Device.of(alice)
    await use(a2)
    // chờ kênh thời gian thực kết nối
    await new Promise((r) => setTimeout(r, 1500))

    // Một máy khác của Alice đẩy trang mới (trang trước, nội dung sau — đúng thứ tự bộ máy đẩy)
    const id = `rt${run}${Date.now().toString(36)}`
    const now = Date.now()
    await alice.client.from('pages').upsert({ id, kind: 'doc', title: 'Từ máy khác', created_at: now, updated_at: now, rev: now }, { onConflict: 'id' })
    await alice.client.from('page_contents').upsert({ id, doc: docOf('thời gian thực'), rev: now }, { onConflict: 'id' })

    expect(await until(async () => textOf(await dbm.db.contents.get(id)) === 'thời gian thực')).toBe(true)

    // Sửa nội dung + bump updatedAt của trang như trình soạn thảo
    const later = Date.now() + 5
    await alice.client.from('page_contents').upsert({ id, doc: docOf('sửa tiếp'), rev: later }, { onConflict: 'id' })
    await alice.client.from('pages').upsert({ id, kind: 'doc', title: 'Từ máy khác', created_at: now, updated_at: later, rev: later }, { onConflict: 'id' })
    expect(await until(async () => textOf(await dbm.db.contents.get(id)) === 'sửa tiếp')).toBe(true)
  })
})
