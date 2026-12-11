import * as Y from 'yjs'
import type { Schema } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'
import { prosemirrorToYXmlFragment, updateYFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { db, remoteTx, yTx, type MucDB, type YUpdateRec } from '@/db'
import { Y_FIELD, emitLocalYUpdate, emitYReset } from './yflags'
import { notifyCardsChanged } from '@/lib/flashcards'

/* Tầng Yjs của trang văn bản (xem docs/yjs.md)
 * - Y.Doc là nguồn sự thật; `contents.doc` JSON là bản dựng lại để đọc nhanh, tìm kiếm, trang công khai, bản cũ.
 * - Lưu trên máy: `ydocs` (trạng thái đã gộp) + `yupdates` (nhật ký, `pending` = chưa đẩy).
 * - Một Y.Doc đang mở dùng chung cho trình soạn, Ôn tập, khôi phục phiên bản và update kéo về. */

export { Y_FIELD, yjsEnabled, onLocalYUpdate, onYReset } from './yflags'

/* ---------- Nguồn gốc thay đổi ---------- */

/** Nạp từ kho trên máy — không lưu lại */
const LOAD = 'muc:load'
/** Update đã lưu sẵn (kéo từ máy chủ, hoặc từ tab khác) — không lưu lại */
export const REMOTE = 'muc:remote'
const TAB = 'muc:tab'
/** Sửa không qua trình soạn (thẻ, khôi phục, JSON ghi thẳng) */
const LOCAL = 'muc:local'
const isStored = (origin: unknown) => origin === LOAD || origin === REMOTE || origin === TAB

/* ---------- Lược đồ (nạp chậm để bộ máy đồng bộ không kéo cả trình soạn vào gói chính) ---------- */

let schemaP: Promise<Schema> | null = null
export function docSchema(): Promise<Schema> {
  schemaP ??= Promise.all([import('@tiptap/core'), import('@/editor/extensions')]).then(([core, ext]) => core.getSchema(ext.buildExtensions(false)))
  return schemaP
}

const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

/** JSON chuẩn của Y.Doc (giống editor.getJSON()) */
export function docToJSON(doc: Y.Doc, schema: Schema): JSONContent {
  const frag = doc.getXmlFragment(Y_FIELD)
  if (frag.length === 0) return EMPTY_DOC
  return yXmlFragmentToProseMirrorRootNode(frag, schema).toJSON() as JSONContent
}

function nodeFromJSON(schema: Schema, json: JSONContent | undefined) {
  try {
    const node = schema.nodeFromJSON(json ?? EMPTY_DOC)
    // nodeFromJSON không kiểm nội dung; nút sai chỗ lọt vào Y.Doc sẽ bị y-prosemirror lặng lẽ bỏ cả khối khi đọc ra
    node.check()
    return node
  } catch (err) {
    // Có nút lạ (bản app khác) → bỏ phần không hợp lệ thay vì hỏng cả trang; JSON gốc vẫn còn trong Lịch sử phiên bản
    console.warn('Nội dung trang có phần không hợp lệ, bỏ qua phần đó', err)
    return schema.nodeFromJSON(stripInvalid(schema, json ?? EMPTY_DOC) ?? EMPTY_DOC)
  }
}
function stripInvalid(schema: Schema, n: JSONContent): JSONContent | null {
  if (!n.type || (!schema.nodes[n.type] && n.type !== 'text')) return null
  const out: JSONContent = { ...n }
  if (n.marks) out.marks = n.marks.filter((m) => schema.marks[m.type])
  if (n.content) out.content = n.content.map((c) => stripInvalid(schema, c)).filter(Boolean) as JSONContent[]
  // khối chỉ nhận chữ (vd tiêu đề khối thu gọn: text*) mà có nút khác (xuống dòng…) → đổi thành khoảng trắng
  const type = schema.nodes[n.type]
  if (type?.inlineContent && out.content)
    out.content = out.content
      .map((c) => (c.type === 'text' || type.contentMatch.matchType(schema.nodes[c.type!]) ? c : { type: 'text', text: ' ' }))
      .filter((c, i, a) => c.type !== 'text' || c.text !== ' ' || (i > 0 && a[i - 1].text !== ' '))
  return out
}

/** Đổi Y.Doc cho khớp JSON bằng phép so khác (khối không đổi giữ nguyên) */
function applyJSON(doc: Y.Doc, schema: Schema, json: JSONContent, origin: unknown) {
  const node = nodeFromJSON(schema, json)
  doc.transact(() => updateYFragment(doc, doc.getXmlFragment(Y_FIELD), node, { mapping: new Map(), isOMark: new Map() }), origin)
}

/** So sánh JSON không phụ thuộc thứ tự khoá (jsonb của Postgres sắp lại khoá) */
export function sameJSON(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    return a.length === bb.length && a.every((x, i) => sameJSON(x, bb[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const ka = Object.keys(ao).filter((k) => ao[k] !== undefined)
  const kb = Object.keys(bo).filter((k) => bo[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => sameJSON(ao[k], bo[k]))
}

/* ---------- Mã hoá ---------- */

export function toBase64(u: Uint8Array) {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromBase64(b: string) {
  const s = atob(b)
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u
}

/** Băm 53 bit (cyrb53) — không cần crypto.subtle (không có trên http thường) */
function cyrb53(data: Uint8Array, seed: number) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < data.length; i++) {
    h1 = Math.imul(h1 ^ data[i], 2654435761)
    h2 = Math.imul(h2 ^ data[i], 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}
/** ~106 bit, đủ để đặt id theo nội dung */
export const hashBytes = (d: Uint8Array) => cyrb53(d, 1).toString(36).padStart(11, '0') + cyrb53(d, 2).toString(36).padStart(11, '0')

/* ---------- Seed: JSON → Y.Doc lần đầu, tất định ---------- */

/** Hai máy chuyển cùng một JSON ra cùng bytes (Yjs coi là một). clientID lấy từ hash nội dung → khác JSON thì khác id, không bao giờ đè nhau. */
export async function buildSeed(json: JSONContent | undefined) {
  const schema = await docSchema()
  const node = nodeFromJSON(schema, json)
  const build = (clientID: number) => {
    const d = new Y.Doc()
    d.clientID = clientID
    prosemirrorToYXmlFragment(node, d.getXmlFragment(Y_FIELD))
    const u = Y.encodeStateAsUpdate(d)
    d.destroy()
    return u
  }
  const clientID = (cyrb53(build(1), 7) % 0xfffffff0) + 16
  const data = build(clientID)
  return { data, hash: hashBytes(data) }
}

/* ---------- Y.Doc đang mở (đếm tham chiếu) ---------- */

export interface LiveDoc {
  key: string
  pageId: string
  store: MucDB
  doc: Y.Doc
  refs: number
  buf: Uint8Array[]
  saveTimer?: ReturnType<typeof setTimeout>
  matTimer?: ReturnType<typeof setTimeout>
  saving: Promise<void>
  /** có sửa cục bộ chưa dựng lại JSON */
  localChange: boolean
}
const live = new Map<string, LiveDoc>()
const loading = new Map<string, Promise<LiveDoc>>()
const keyOf = (store: MucDB, pageId: string) => `${store.name}\u0000${pageId}`

const SAVE_DELAY = 250
const MAT_DELAY = 450
const LOCAL_COMPACT = 64

/* ---------- Hai tab cùng máy: chia sẻ update đã lưu ---------- */

const channels = new Map<string, BroadcastChannel>()
function channelFor(store: MucDB) {
  if (typeof BroadcastChannel === 'undefined') return null
  let ch = channels.get(store.name)
  if (!ch) {
    ch = new BroadcastChannel(`muc-y:${store.name}`)
    ch.onmessage = (e: MessageEvent<{ pageId: string; data: Uint8Array }>) => {
      const l = live.get(keyOf(store, e.data.pageId))
      if (l) Y.applyUpdate(l.doc, e.data.data, TAB)
    }
    channels.set(store.name, ch)
  }
  return ch
}
const broadcast = (store: MucDB, pageId: string, data: Uint8Array) => channelFor(store)?.postMessage({ pageId, data })

/** Có Y.Doc trên máy cho trang này chưa */
export async function hasY(pageId: string, store: MucDB = db) {
  return (await store.ydocs.get(pageId)) !== undefined
}

/** Dựng Y.Doc từ kho trên máy (trạng thái gộp + nhật ký) */
async function loadDoc(pageId: string, store: MucDB) {
  const [rec, rows] = await Promise.all([store.ydocs.get(pageId), store.yupdates.where('pageId').equals(pageId).toArray()])
  const doc = new Y.Doc()
  const parts = [rec?.state, ...rows.map((r) => r.data)].filter((u): u is Uint8Array => !!u && u.length > 0)
  if (parts.length) Y.applyUpdate(doc, Y.mergeUpdates(parts), LOAD)
  if (rows.filter((r) => r.data).length > LOCAL_COMPACT) void compactLocal(pageId, store)
  return doc
}

/** Gộp nhật ký vào trạng thái (chỉ trên máy). Hàng chờ đẩy giữ dữ liệu; hàng đã có trên máy chủ giữ `rid` để gộp phía máy chủ. */
export async function compactLocal(pageId: string, store: MucDB = db) {
  await store.transaction('rw', store.ydocs, store.yupdates, async () => {
    const rec = await store.ydocs.get(pageId)
    if (!rec) return
    const rows = await store.yupdates.where('pageId').equals(pageId).toArray()
    const withData = rows.filter((r) => r.data)
    if (!withData.length) return
    rec.state = Y.mergeUpdates([rec.state, ...withData.map((r) => r.data!)])
    await store.ydocs.put(rec)
    for (const r of withData) {
      if (r.pending) continue
      if (r.rid) await store.yupdates.update(r.seq!, { data: null })
      else await store.yupdates.delete(r.seq!)
    }
  })
}

function attach(l: LiveDoc) {
  l.doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (isStored(origin)) return
    l.buf.push(u)
    l.localChange = true
    clearTimeout(l.saveTimer)
    l.saveTimer = setTimeout(() => void save(l), SAVE_DELAY)
    clearTimeout(l.matTimer)
    l.matTimer = setTimeout(() => void materializeLive(l), MAT_DELAY)
  })
}

/** Ghi các update cục bộ đang gom thành một hàng chờ đẩy */
function save(l: LiveDoc): Promise<void> {
  clearTimeout(l.saveTimer)
  l.saveTimer = undefined
  if (!l.buf.length) return l.saving
  const data = l.buf.length === 1 ? l.buf[0] : Y.mergeUpdates(l.buf)
  l.buf = []
  l.saving = l.saving.then(async () => {
    try {
      await l.store.yupdates.add({ pageId: l.pageId, data, pending: 1, kind: 'update' })
      broadcast(l.store, l.pageId, data)
      emitLocalYUpdate()
    } catch (err) {
      console.error('Không lưu được thay đổi của trang', err)
      l.buf.unshift(data) // giữ lại, lần sau ghi tiếp
    }
  })
  return l.saving
}

async function materializeLive(l: LiveDoc) {
  clearTimeout(l.matTimer)
  l.matTimer = undefined
  const local = l.localChange
  l.localChange = false
  await materialize(l.pageId, l.store, { local, doc: l.doc })
}

/** Mở Y.Doc của trang (phải có sẵn: gọi ensureY trước). Nhớ release khi xong. */
export async function acquire(pageId: string, store: MucDB = db): Promise<LiveDoc> {
  const key = keyOf(store, pageId)
  const cur = live.get(key)
  if (cur) {
    cur.refs++
    return cur
  }
  let p = loading.get(key)
  if (!p) {
    p = (async () => {
      const doc = await loadDoc(pageId, store)
      const l: LiveDoc = { key, pageId, store, doc, refs: 0, buf: [], saving: Promise.resolve(), localChange: false }
      attach(l)
      channelFor(store)
      live.set(key, l)
      return l
    })().finally(() => loading.delete(key))
    loading.set(key, p)
  }
  const l = await p
  l.refs++
  return l
}

export async function release(l: LiveDoc) {
  l.refs--
  if (l.refs > 0) return
  await flushLive(l)
  if (l.refs > 0) return
  live.delete(l.key)
  l.doc.destroy()
}

async function flushLive(l: LiveDoc) {
  await save(l)
  if (l.matTimer !== undefined || l.localChange) await materializeLive(l)
}

/** Ghi ngay mọi thay đổi đang gom (đóng tab, trước khi đồng bộ) */
export async function flushAll() {
  await Promise.all([...live.values()].map((l) => save(l)))
}
/** Như flushAll, kèm dựng lại JSON */
export async function flushAllAndMaterialize() {
  await Promise.all([...live.values()].map((l) => flushLive(l)))
}

if (typeof window !== 'undefined') {
  const onHide = () => void flushAll()
  window.addEventListener('pagehide', onHide)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && onHide())
}

/* ---------- Chuyển JSON → Y.Doc ---------- */

const ensuring = new Map<string, Promise<boolean>>()
export const EMPTY_UPDATE = Y.encodeStateAsUpdate(new Y.Doc())

/** Bảo đảm trang có Y.Doc trên máy; chưa có thì chuyển từ JSON (seed tất định). false nếu trang không còn. */
export function ensureY(pageId: string, store: MucDB = db): Promise<boolean> {
  const key = keyOf(store, pageId)
  let p = ensuring.get(key)
  if (!p) {
    p = (async () => {
      if (await store.ydocs.get(pageId)) return true
      const c = await store.contents.get(pageId)
      if (!c || c.notebook) return false
      const seed = await buildSeed(c.doc)
      const created = await store.transaction('rw', store.ydocs, store.yupdates, async () => {
        if (await store.ydocs.get(pageId)) return false
        await store.ydocs.put({ id: pageId, state: EMPTY_UPDATE, seedHash: seed.hash, seedDirty: c.dirty ? 1 : 0 })
        await store.yupdates.add({ pageId, data: seed.data, pending: 1, kind: 'seed', rid: `${pageId}:seed` })
        return true
      })
      if (created) {
        emitLocalYUpdate()
        // seed lấy từ chính JSON này → đánh dấu đã vào Y.Doc (không đi vòng qua reconcileLocal: tránh tự chờ mình).
        // JSON vừa bị ghi tiếp trong lúc chuyển → để reconcileLocal đưa phần mới vào, không đè.
        const now = await store.contents.get(pageId)
        if (sameJSON(now?.doc ?? null, c.doc ?? null)) await materialize(pageId, store, { reconciling: true })
      }
      return true
    })().finally(() => ensuring.delete(key))
    ensuring.set(key, p)
  }
  return p
}

/** Chuyển mọi trang văn bản chưa có Y.Doc (sau lượt đồng bộ đầu) */
export async function migrateAll(store: MucDB = db) {
  const docPages = await store.pages.filter((p) => p.kind === 'doc' && !p.deleted).primaryKeys()
  const have = new Set(await store.ydocs.toCollection().primaryKeys())
  let n = 0
  for (const id of docPages) {
    if (have.has(id)) continue
    if (store !== db) return n // đã chuyển tài khoản
    if (await ensureY(id, store)) n++
  }
  return n
}

/* ---------- Dựng lại JSON ---------- */

/** Y.Doc có update chưa áp được vì thiếu update trước nó */
const incomplete = (doc: Y.Doc) => !!doc.store.pendingStructs || !!doc.store.pendingDs

/** Y.Doc trên máy của trang có đủ (không thiếu phần phụ thuộc, có nội dung) không */
export async function isComplete(pageId: string, store: MucDB = db) {
  const l = live.get(keyOf(store, pageId))
  const doc = l?.doc ?? (await loadDoc(pageId, store))
  try {
    return !incomplete(doc) && doc.getXmlFragment(Y_FIELD).length > 0
  } finally {
    if (!l) doc.destroy()
  }
}

/** Dựng lại `contents.doc` từ Y.Doc; true nếu JSON đổi */
export async function materialize(pageId: string, store: MucDB = db, opts: { local?: boolean; doc?: Y.Doc; reconciling?: boolean } = {}) {
  if (!(await store.ydocs.get(pageId))) return false
  // JSON ghi thẳng chưa vào Y.Doc → đưa vào trước, không được đè mất
  if (!opts.reconciling) {
    const pending = await store.contents.get(pageId)
    if (pending?.doc && pending.yjs === 0) {
      await reconcileLocal(pageId, store)
      return true
    }
  }
  const schema = await docSchema()
  const l = opts.doc ? null : live.get(keyOf(store, pageId))
  const doc = opts.doc ?? l?.doc ?? (await loadDoc(pageId, store))
  try {
    // Y.Doc thiếu phần phụ thuộc (vd: mất seed trên máy) hoặc chưa có gì → không dựng JSON, tránh đè mất chữ
    if (incomplete(doc) || doc.getXmlFragment(Y_FIELD).length === 0) return false
    const json = docToJSON(doc, schema)
    const c = await store.contents.get(pageId)
    if (!c) return false
    const before = c.doc ? JSON.stringify(c.doc) : ''
    const after = JSON.stringify(json)
    if (c.doc && sameJSON(c.doc, json)) {
      // chỉ đánh dấu, không cần đẩy lại
      if (c.yjs !== 1) await remoteTx(() => store.contents.update(pageId, { yjs: 1 }), store).catch(() => {})
      return false
    }
    if (store === db) {
      const versions = await import('@/lib/versions')
      // Sửa ở máy này: chụp định kỳ. Thay đổi từ máy khác: chụp bản trên máy trước khi đổi (tối đa mỗi 5 phút)
      if (opts.local) await versions.autoSnapshot(pageId)
      else if (c.doc) await versions.snapshotBeforeRemote(c).catch(() => {})
    }
    await yTx(() => store.contents.update(pageId, { doc: json }), store)
    if (store === db && (before.includes('"card":{') || after.includes('"card":{'))) notifyCardsChanged()
    return true
  } finally {
    if (!opts.doc && !l) doc.destroy()
  }
}

/* ---------- Sửa nội dung từ ngoài trình soạn ---------- */

/** Sửa trang qua JSON: fn nhận JSON hiện tại (từ Y.Doc, không phải bản dựng lại có thể cũ), trả JSON mới; chỉ phần khác được ghi vào Y.Doc. */
export async function updateDocJSON(pageId: string, fn: (doc: JSONContent) => JSONContent | null | undefined, store: MucDB = db) {
  if (!(await ensureY(pageId, store))) return false
  await reconcileLocal(pageId, store)
  const schema = await docSchema()
  const l = await acquire(pageId, store)
  try {
    const next = fn(structuredClone(docToJSON(l.doc, schema)))
    if (!next) return false
    applyJSON(l.doc, schema, next, LOCAL)
    await flushLive(l)
    return true
  } finally {
    await release(l)
  }
}

export type CardPatch = (card: Record<string, unknown>) => Record<string, unknown>

/** Ôn tập: chỉ đổi thuộc tính `card` của đúng khối thẻ trong Y.Doc → máy khác đang gõ chữ không bị đè */
export async function mutateCards(pageId: string, patches: Map<string, CardPatch[]>, store: MucDB = db) {
  if (!(await ensureY(pageId, store))) return false
  await reconcileLocal(pageId, store)
  const l = await acquire(pageId, store)
  let hit = false
  try {
    l.doc.transact(() => {
      const walk = (el: Y.XmlFragment | Y.XmlElement) => {
        for (const child of el.toArray()) {
          if (!(child instanceof Y.XmlElement)) continue
          if (child.nodeName === 'details') {
            const card = child.getAttribute('card') as unknown as Record<string, unknown> | undefined
            const list = card && patches.get(card.id as string)
            if (card && list) {
              child.setAttribute('card', list.reduce((acc, p) => p(acc), { ...card }) as never)
              hit = true
            }
          }
          walk(child)
        }
      }
      walk(l.doc.getXmlFragment(Y_FIELD))
    }, LOCAL)
    await flushLive(l)
    return hit
  } finally {
    await release(l)
  }
}

/* ---------- Dùng cho bộ máy đồng bộ ---------- */

/** Áp update kéo về (đã lưu vào kho) vào Y.Doc đang mở, và báo tab khác */
export function applyStored(pageId: string, updates: Uint8Array[], store: MucDB = db) {
  if (!updates.length) return
  const l = live.get(keyOf(store, pageId))
  if (l) for (const u of updates) Y.applyUpdate(l.doc, u, REMOTE)
  for (const u of updates) broadcast(store, pageId, u)
}

/** Trạng thái Y.Doc hiện tại (đang mở hoặc từ kho) */
export async function readState(pageId: string, store: MucDB = db): Promise<Uint8Array> {
  const l = live.get(keyOf(store, pageId))
  if (l) {
    await save(l)
    return Y.encodeStateAsUpdate(l.doc)
  }
  const doc = await loadDoc(pageId, store)
  const u = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return u
}

/** JSON hiện tại của Y.Doc */
export async function readJSON(pageId: string, store: MucDB = db) {
  const schema = await docSchema()
  const doc = new Y.Doc()
  Y.applyUpdate(doc, await readState(pageId, store))
  const json = docToJSON(doc, schema)
  doc.destroy()
  return json
}

/** Tính (chưa áp) update biến Y.Doc hiện tại thành JSON cho trước; null nếu đã khớp */
export async function diffToJSON(pageId: string, json: JSONContent, store: MucDB = db): Promise<Uint8Array | null> {
  const schema = await docSchema()
  const clone = new Y.Doc()
  Y.applyUpdate(clone, await readState(pageId, store))
  if (sameJSON(docToJSON(clone, schema), nodeFromJSON(schema, json).toJSON())) {
    clone.destroy()
    return null
  }
  const out: Uint8Array[] = []
  clone.on('update', (u: Uint8Array) => out.push(u))
  applyJSON(clone, schema, json, LOCAL)
  clone.destroy()
  return out.length ? Y.mergeUpdates(out) : null
}

/** Thay hẳn Y.Doc trên máy bằng trạng thái máy chủ (xung đột seed). Trình soạn đang mở sẽ gắn lại. */
export async function replaceState(pageId: string, state: Uint8Array, rows: YUpdateRec[], seedHash: string, store: MucDB = db) {
  const l = live.get(keyOf(store, pageId))
  if (l) {
    clearTimeout(l.saveTimer)
    clearTimeout(l.matTimer)
    l.buf = []
    await l.saving
    live.delete(l.key)
    l.doc.destroy()
  }
  await store.transaction('rw', store.ydocs, store.yupdates, async () => {
    await store.yupdates.where('pageId').equals(pageId).delete()
    await store.ydocs.put({ id: pageId, state, seedHash, seedDirty: 0 })
    if (rows.length) await store.yupdates.bulkAdd(rows)
  })
  emitYReset(pageId)
}

/* ---------- Lưới an toàn: JSON ghi thẳng → vào Y.Doc ---------- */

const reconciling = new Map<string, Promise<void>>()
/** Đưa JSON ghi thẳng (yjs = 0) của trang vào Y.Doc */
export function reconcileLocal(pageId: string, store: MucDB = db): Promise<void> {
  const key = keyOf(store, pageId)
  const prev = reconciling.get(key) ?? Promise.resolve()
  const p = prev
    .then(async () => {
      const c = await store.contents.get(pageId)
      if (!c?.doc || c.yjs === 1 || c.notebook) return
      if (!(await store.ydocs.get(pageId))) {
        if (!(await ensureY(pageId, store))) return
        const again = await store.contents.get(pageId)
        if (!again?.doc || again.yjs === 1) return
        c.doc = again.doc
      }
      const schema = await docSchema()
      const l = await acquire(pageId, store)
      try {
        applyJSON(l.doc, schema, c.doc, LOCAL)
        await save(l)
        // JSON có thể khớp sẵn (không có update) → vẫn đánh dấu đã vào Y.Doc
        clearTimeout(l.matTimer)
        l.matTimer = undefined
        l.localChange = false
        await materialize(pageId, store, { doc: l.doc, reconciling: true, local: true })
      } finally {
        await release(l)
      }
    })
    .catch((err) => console.error('Không đưa được nội dung vào Y.Doc', err))
  reconciling.set(key, p)
  void p.finally(() => reconciling.get(key) === p && reconciling.delete(key))
  return p
}

/** Mọi JSON ghi thẳng còn chờ (gọi trước khi đẩy) */
export async function reconcileAllLocal(store: MucDB = db) {
  await Promise.all([...reconciling.values()])
  const ids = await store.contents.filter((c) => !!c.doc && c.yjs === 0).primaryKeys()
  for (const id of ids) await reconcileLocal(id, store)
}
