import Dexie, { liveQuery, type Subscription } from 'dexie'
import * as Y from 'yjs'
import type { RealtimeChannel } from '@supabase/supabase-js'
import type { JSONContent } from '@tiptap/core'
import { supabase } from '@/lib/supabase'
import { snapshot, snapshotBeforeRemote } from '@/lib/versions'
import { db, remoteTx, type ItemKind, type MucDB, type PageContent, type PageKind, type PageMeta, type YUpdateRec } from '@/db'
import {
  EMPTY_UPDATE,
  applyStored,
  compactLocal,
  diffToJSON,
  docSchema,
  docToJSON,
  flushAll,
  fromBase64,
  hashBytes,
  materialize,
  migrateAll,
  onLocalYUpdate,
  readJSON,
  readState,
  sameJSON,
  reconcileAllLocal,
  replaceState,
  toBase64,
  updateDocJSON,
  yjsEnabled,
} from './ydoc'

/* Bộ máy đồng bộ
 * - Đẩy: bản ghi có dirty=1 → upsert lên Supabase (máy chủ tự bỏ bản cũ hơn theo `rev`).
 * - Kéo: lấy bản ghi có server_updated_at > con trỏ, áp dụng nếu mới hơn bản trên máy.
 * - Kích hoạt: thay đổi cục bộ (debounce), sự kiện thời gian thực, mở lại tab, có mạng trở lại, mỗi phút.
 */

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error'
export interface SyncState {
  status: SyncStatus
  pending: number
  lastSyncedAt: number
  error: string
}

let state: SyncState = { status: 'off', pending: 0, lastSyncedAt: 0, error: '' }
const stateListeners = new Set<() => void>()
const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch }
  stateListeners.forEach((l) => l())
}
export const getSyncState = () => state
export const subscribeSync = (l: () => void) => {
  stateListeners.add(l)
  return () => {
    stateListeners.delete(l)
  }
}

/** Báo cho trang đang mở biết nội dung vừa được thiết bị khác cập nhật */
const remoteListeners = new Set<(ids: Set<string>) => void>()
export const onRemoteContent = (l: (ids: Set<string>) => void) => {
  remoteListeners.add(l)
  return () => {
    remoteListeners.delete(l)
  }
}

let userId: string | null = null
export const currentUserId = () => userId

let inflight: Promise<void> | null = null
let again = false
let timer: number | undefined
let retryDelay = 5000
let channel: RealtimeChannel | null = null
let interval: number | undefined
let pendingSub: Subscription | null = null
let offLocalY: (() => void) | null = null
let timerAt = 0
let firstSyncResolve: (() => void) | null = null
export let firstSync: Promise<void> = Promise.resolve()

const onFocus = () => document.visibilityState === 'visible' && scheduleSync(0)
const onOnline = () => scheduleSync(0)
const onOffline = () => setState({ status: 'offline' })

export function startSync(uid: string) {
  if (!supabase) return
  stopSync()
  userId = uid
  itemsMissing = false // thử lại: có thể vừa chạy migration
  yMissing = false
  yRevMissing = false
  yProbed = false
  firstSync = new Promise((r) => (firstSyncResolve = r))
  setState({ status: navigator.onLine ? 'idle' : 'offline', error: '', lastSyncedAt: Number(localStorage.getItem(`fn:synced:${uid}`)) || 0 })

  channel = supabase
    .channel(`pages:${uid}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pages', filter: `user_id=eq.${uid}` }, () => scheduleSync(400))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `user_id=eq.${uid}` }, () => scheduleSync(400))
    // Update Yjs của trang văn bản từ thiết bị khác → kéo ngay
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'page_updates', filter: `user_id=eq.${uid}` }, () => scheduleSync(150))
    .subscribe()
  // Gõ chữ → đẩy sớm để thiết bị khác thấy gần như tức thì
  offLocalY = onLocalYUpdate(() => scheduleSync(300))

  // Đếm thay đổi chờ đồng bộ; có thay đổi mới → hẹn đồng bộ
  pendingSub = liveQuery(() => countPending()).subscribe((n) => {
    setState({ pending: n })
    if (n > 0) scheduleSync(1500)
  })

  document.addEventListener('visibilitychange', onFocus)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  interval = window.setInterval(() => scheduleSync(0), 60_000)
  scheduleSync(0)
}

/** Số bản ghi chưa đẩy lên máy chủ (trang có update Yjs chờ đẩy tính là một, trùng với nội dung chờ thì không tính thêm) */
export async function countPending(store: MucDB = db) {
  const counts = await Promise.all([store.pages, store.files, store.items].map((t) => t.where('dirty').equals(1).count()))
  const dirtyContents = new Set(await store.contents.where('dirty').equals(1).primaryKeys())
  const yPages = ySyncOn()
    ? ((await store.yupdates.where('[pending+pageId]').between([1, Dexie.minKey], [1, Dexie.maxKey]).uniqueKeys()) as unknown as [number, string][]).map((k) => k[1])
    : []
  return counts.reduce((a, b) => a + b, 0) + dirtyContents.size + yPages.filter((p) => !dirtyContents.has(p)).length
}

/** Dừng đồng bộ; trả về lời hứa xong khi lượt đang chạy (nếu có) kết thúc */
export function stopSync(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  clearInterval(interval)
  pendingSub?.unsubscribe()
  pendingSub = null
  offLocalY?.()
  offLocalY = null
  if (channel) supabase?.removeChannel(channel)
  channel = null
  document.removeEventListener('visibilitychange', onFocus)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  userId = null
  firstSyncResolve?.()
  firstSyncResolve = null
  setState({ status: 'off', pending: 0, error: '' })
  return inflight ?? Promise.resolve()
}

/** Hẹn đồng bộ; đã hẹn sớm hơn thì giữ hẹn cũ */
export function scheduleSync(delay = 1200) {
  if (!userId) return
  const at = Date.now() + delay
  if (timer !== undefined && timerAt > Date.now() && timerAt <= at) return
  clearTimeout(timer)
  timerAt = at
  timer = window.setTimeout(() => {
    timer = undefined
    void syncNow()
  }, delay)
}

/** Đồng bộ ngay. Đang có lượt chạy → chạy thêm một lượt nữa sau nó; lời hứa xong khi mọi lượt đã chạy xong. */
export function syncNow(): Promise<void> {
  if (!supabase || !userId) return Promise.resolve()
  if (!navigator.onLine) {
    setState({ status: 'offline' })
    return Promise.resolve()
  }
  if (inflight) {
    again = true
    return inflight
  }
  inflight = (async () => {
    try {
      do {
        again = false
        if (!(await runOnce())) break
      } while (again && userId)
    } finally {
      inflight = null
      again = false
    }
  })()
  return inflight
}

/** Một lượt đẩy + kéo; false nếu lỗi (đã hẹn thử lại) hoặc tài khoản đã đổi */
async function runOnce(): Promise<boolean> {
  const uid = userId
  if (!uid) return false
  // Giữ đúng kho của tài khoản này dù giữa chừng có chuyển tài khoản (db đổi sang kho khác)
  const store = db
  setState({ status: 'syncing' })
  try {
    await push(uid, store)
    const produced = await pull(uid, store)
    // Lượt kéo vừa sinh việc cần đẩy (chuyển trang sang Yjs, JSON dựng lại) → đẩy luôn
    if (produced && uid === userId && store === db && (await countPending(store)) > 0) await push(uid, store)
    if (uid !== userId) return false
    const now = Date.now()
    localStorage.setItem(`fn:synced:${uid}`, String(now))
    retryDelay = 5000
    setState({ status: 'idle', lastSyncedAt: now, error: '' })
    firstSyncResolve?.()
    firstSyncResolve = null
    return true
  } catch (err) {
    if (uid !== userId) return false
    const offline = !navigator.onLine
    setState({ status: offline ? 'offline' : 'error', error: (err as Error)?.message ?? String(err) })
    // Thử lại với thời gian chờ tăng dần, tối đa 2 phút
    scheduleSync(retryDelay)
    retryDelay = Math.min(retryDelay * 2, 120_000)
    firstSyncResolve?.()
    firstSyncResolve = null
    return false
  }
}

/* ---------- Đẩy lên ---------- */

const pageToRow = (p: PageMeta, uid: string) => ({
  id: p.id,
  user_id: uid,
  parent_id: p.parentId,
  kind: p.kind,
  title: p.title ?? '',
  icon: p.icon ?? '',
  sort_order: p.order,
  favorite: !!p.favorite,
  trashed: !!p.trashed,
  deleted: !!p.deleted,
  is_public: !!p.isPublic,
  created_at: Math.round(p.createdAt),
  updated_at: Math.round(p.updatedAt),
  rev: Math.round(p.rev ?? Date.now()),
})

/** Xác nhận đã đẩy: chỉ xoá cờ dirty nếu bản ghi không bị sửa tiếp trong lúc đẩy */
async function ack(store: MucDB, table: 'pages' | 'contents' | 'files' | 'items', items: { id: string; rev?: number }[]) {
  await remoteTx(async () => {
    const t = store[table]
    for (const it of items) {
      const cur = await t.get(it.id)
      if (cur && cur.rev === it.rev) await t.update(it.id, { dirty: 0 })
    }
  }, store)
}

async function push(uid: string, store: MucDB) {
  const sb = supabase!

  // 1. Trang
  const pages = await store.pages.where('dirty').equals(1).toArray()
  for (let i = 0; i < pages.length; i += 200) {
    const chunk = pages.slice(i, i + 200)
    const { error } = await sb.from('pages').upsert(chunk.map((p) => pageToRow(p, uid)), { onConflict: 'id' })
    if (error) throw error
    // Trang bị xoá vĩnh viễn → dọn nội dung và tệp trên máy chủ
    const dead = chunk.filter((p) => p.deleted)
    if (dead.length) {
      await sb.from('page_contents').delete().in('id', dead.map((p) => p.id))
      if (ySyncOn()) await sb.from('page_updates').delete().eq('user_id', uid).in('page_id', dead.map((p) => p.id))
      const fileIds = dead.flatMap((p) => p.fileIds ?? [])
      if (fileIds.length) {
        await sb.storage.from('files').remove(fileIds.map((f) => `${uid}/${f}`))
        await sb.from('files').delete().in('id', fileIds)
      }
    }
    await ack(store, 'pages', chunk)
  }

  // 2. Tệp (PDF) — tải lên trước nội dung tham chiếu tới nó
  const files = await store.files.where('dirty').equals(1).toArray()
  for (const f of files) {
    if (!f.blob) {
      await ack(store, 'files', [f])
      continue
    }
    const { error: upErr } = await sb.storage
      .from('files')
      .upload(`${uid}/${f.id}`, f.blob, { upsert: true, contentType: f.type || 'application/octet-stream' })
    if (upErr) throw upErr
    const { error } = await sb.from('files').upsert(
      { id: f.id, user_id: uid, name: f.name, type: f.type, size: f.blob.size, created_at: Math.round(f.createdAt), rev: Math.round(f.rev ?? Date.now()) },
      { onConflict: 'id' },
    )
    if (error) throw error
    await ack(store, 'files', [f])
  }

  // 3. Update Yjs của trang văn bản — trước JSON dựng lại từ chúng
  if (yjsEnabled() && store === db) {
    await reconcileAllLocal(store)
    await flushAll()
  }
  await probeY()
  await pushY(uid, store)

  // 4. Nội dung — gom theo dung lượng (~1.5 MB mỗi lượt)
  const contents = await store.contents.where('dirty').equals(1).toArray()
  let batch: PageContent[] = []
  let size = 0
  const flush = async () => {
    if (!batch.length) return
    const rows = batch.map((c) => {
      const rev = Math.round(c.rev ?? Date.now())
      const row: Record<string, unknown> = { id: c.id, user_id: uid, doc: c.doc ?? null, notebook: c.notebook ?? null, rev }
      // y_rev = rev: JSON này là bản dựng lại từ Y.Doc (máy khác không cần đưa nó vào Y.Doc nữa)
      if (!yRevMissing) row.y_rev = c.doc && c.yjs === 1 && ySyncOn() ? rev : null
      return row
    })
    let { error } = await sb.from('page_contents').upsert(rows, { onConflict: 'id' })
    if (error && !yRevMissing && /y_rev/.test(error.message ?? '')) {
      warnMissingY()
      yRevMissing = true
      for (const r of rows) delete r.y_rev
      ;({ error } = await sb.from('page_contents').upsert(rows, { onConflict: 'id' }))
    }
    if (error) throw error
    await ack(store, 'contents', batch)
    batch = []
    size = 0
  }
  for (const c of contents) {
    const s = JSON.stringify(c.doc ?? c.notebook ?? '').length
    if (size + s > 1_500_000) await flush()
    batch.push(c)
    size += s
  }
  await flush()

  // 5. Dữ liệu học tập (việc, lịch, phiên tập trung)
  const items = await store.items.where('dirty').equals(1).toArray()
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500)
    const rows = chunk.map((it) => ({ id: it.id, user_id: uid, kind: it.kind, data: it.data, deleted: !!it.deleted, rev: Math.round(it.rev ?? Date.now()) }))
    const { error } = await sb.from('items').upsert(rows, { onConflict: 'id' })
    if (error && missingTable(error)) return warnMissingItems()
    // Máy chủ chưa nới ràng buộc kind (bản ghi âm, đề luyện nói) → đẩy phần còn lại, giữ mấy loại mới trên máy
    if (error?.code === '23514' && chunk.some((it) => NEW_KINDS.has(it.kind))) {
      warnMissingKinds()
      const old = chunk.filter((it) => !NEW_KINDS.has(it.kind))
      if (!old.length) continue
      const { error: e2 } = await sb.from('items').upsert(rows.filter((r) => !NEW_KINDS.has(r.kind)), { onConflict: 'id' })
      if (e2) throw e2
      await ack(store, 'items', old)
      continue
    }
    if (error) throw error
    await ack(store, 'items', chunk)
  }
}

/* ---------- Kéo về ---------- */

interface PageRow {
  id: string
  parent_id: string | null
  kind: PageKind
  title: string
  icon: string
  sort_order: number
  favorite: boolean
  trashed: boolean
  deleted: boolean
  is_public: boolean
  created_at: number
  updated_at: number
  rev: number
  server_updated_at: string
}
interface ItemRow {
  id: string
  kind: ItemKind
  data: Record<string, unknown> | null
  deleted: boolean
  rev: number
  server_updated_at: string
}
interface ContentRow {
  id: string
  doc: PageContent['doc'] | null
  notebook: PageContent['notebook'] | null
  rev: number
  y_rev?: number | null
  server_updated_at: string
}
interface UpdateRow {
  id: string
  page_id: string
  kind: NonNullable<YUpdateRec['kind']>
  data: string
  hash: string
  server_updated_at: string
}

const rowToPage = (r: PageRow): PageMeta => ({
  id: r.id,
  parentId: r.parent_id,
  kind: r.kind,
  title: r.title,
  icon: r.icon,
  order: r.sort_order,
  favorite: r.favorite ? 1 : 0,
  trashed: r.trashed ? 1 : 0,
  deleted: r.deleted ? 1 : 0,
  isPublic: r.is_public ? 1 : 0,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  rev: Number(r.rev),
  dirty: 0,
})

/* Máy chủ chưa chạy migration bảng items → dữ liệu học tập chỉ lưu trên máy, không làm hỏng đồng bộ trang */
let itemsMissing = false
const missingTable = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST205' || e.code === '42P01' || (/items/.test(e.message ?? '') && /not find|does not exist/.test(e.message ?? ''))
function warnMissingItems() {
  if (!itemsMissing) console.warn('Bảng items chưa có trên Supabase — hãy chạy supabase/migrations/20261210000000_items.sql để đồng bộ việc, lịch và phiên tập trung.')
  itemsMissing = true
}

/* Loại dữ liệu thêm sau bảng items: cần migration 20261212000000_recordings.sql (ghi âm) và 20261215000000_subjects.sql (môn học) trên máy chủ */
const NEW_KINDS = new Set<ItemKind>(['memo', 'prompt', 'subject'])
let kindsWarned = false
function warnMissingKinds() {
  if (!kindsWarned) console.warn('Supabase chưa nhận loại dữ liệu mới (ghi âm, môn học) — hãy chạy các migration mới trong supabase/migrations. Dữ liệu vẫn lưu trên máy này.')
  kindsWarned = true
}

/** Có nên ghi đè bản trên máy bằng bản từ máy chủ? */
function newer(local: { dirty?: 0 | 1; rev?: number } | undefined, remoteRev: number) {
  if (!local) return true
  const lr = local.rev ?? 0
  if (local.dirty) return remoteRev > lr // cả hai cùng sửa → bản sửa sau cùng thắng
  return remoteRev !== lr
}

async function pullTable<R extends { server_updated_at: string }>(
  uid: string,
  table: 'pages' | 'page_contents' | 'items' | 'page_updates',
  pageSize: number,
  apply: (rows: R[]) => Promise<void>,
) {
  const key = `fn:cursor:${uid}:${table}`
  let cursor = localStorage.getItem(key)
  // Lùi 10 giây để không bỏ sót giao dịch ghi xong muộn hơn dấu thời gian của nó
  let since = cursor ? new Date(new Date(cursor).getTime() - 10_000).toISOString() : '1970-01-01T00:00:00Z'
  for (;;) {
    const { data, error } = await supabase!
      .from(table)
      .select('*')
      .eq('user_id', uid)
      .gt('server_updated_at', since)
      .order('server_updated_at', { ascending: true })
      .limit(pageSize)
    if (error) throw error
    if (!data?.length) break
    await apply(data as R[])
    cursor = (data[data.length - 1] as R).server_updated_at
    if (uid === userId) localStorage.setItem(key, cursor)
    if (data.length < pageSize) break
    since = cursor
  }
}

/** Kéo về; true nếu lượt kéo sinh thêm việc cần đẩy (chuyển sang Yjs, JSON dựng lại…) */
async function pull(uid: string, store: MucDB): Promise<boolean> {
  await pullTable<PageRow>(uid, 'pages', 1000, async (rows) => {
    await remoteTx(async () => {
      for (const r of rows) {
        const local = await store.pages.get(r.id)
        if (!newer(local, Number(r.rev))) continue
        await store.pages.put(rowToPage(r))
        if (r.deleted) {
          await store.contents.delete(r.id)
          await store.ydocs.delete(r.id)
          await store.yupdates.where('pageId').equals(r.id).delete()
        }
      }
    }, store)
  })

  // Update Yjs trước nội dung JSON: khi xét JSON đã biết trang nào có Y.Doc
  const touched = new Set<string>()
  await pullY(uid, store, touched)

  const changed = new Set<string>()
  const overwritten: PageContent[] = []
  const jsonRows: { id: string; doc: JSONContent; rev: number }[] = []
  const useY = yjsEnabled()
  await pullTable<ContentRow>(uid, 'page_contents', 40, async (rows) => {
    await remoteTx(async () => {
      for (const r of rows) {
        const local = await store.contents.get(r.id)
        const rev = Number(r.rev)
        if (useY && r.doc && (await store.ydocs.get(r.id))) {
          // Trang đã có Y.Doc: không ghi đè JSON; chỉ giữ rev không thấp hơn máy chủ để lần đẩy sau không bị bỏ qua
          if (!local) {
            await store.contents.put({ id: r.id, doc: r.doc, rev, dirty: 0, yjs: 1 })
            touched.add(r.id)
          } else if (rev > (local.rev ?? 0)) await store.contents.update(r.id, { rev })
          // JSON do bản cũ / máy chưa chuyển ghi → cần đưa vào Y.Doc
          if (r.y_rev == null || Number(r.y_rev) !== rev) jsonRows.push({ id: r.id, doc: r.doc, rev })
          continue
        }
        if (!newer(local, rev)) continue
        if (local && JSON.stringify(local.doc ?? local.notebook ?? null) !== JSON.stringify(r.doc ?? r.notebook ?? null)) overwritten.push(local)
        await store.contents.put({ id: r.id, doc: r.doc ?? undefined, notebook: r.notebook ?? undefined, rev, dirty: 0 })
        if (local) changed.add(r.id)
      }
    }, store)
  })
  if (!itemsMissing) {
    try {
      await pullTable<ItemRow>(uid, 'items', 1000, async (rows) => {
        await remoteTx(async () => {
          for (const r of rows) {
            const local = await store.items.get(r.id)
            if (!newer(local, Number(r.rev))) continue
            await store.items.put({ id: r.id, kind: r.kind, data: r.data ?? {}, deleted: r.deleted ? 1 : 0, rev: Number(r.rev), dirty: 0 })
          }
        }, store)
      })
    } catch (err) {
      if (missingTable(err as { code?: string })) warnMissingItems()
      else throw err
    }
  }

  // Đã chuyển tài khoản giữa chừng → không đụng tới kho của tài khoản mới
  if (uid !== userId || store !== db) return false
  // Giữ lại bản trên máy trước khi bị bản từ thiết bị khác ghi đè (xem lại trong Lịch sử phiên bản)
  for (const c of overwritten) await snapshotBeforeRemote(c).catch(() => {})

  let produced = false
  if (useY) {
    for (const j of jsonRows) if (await reconcileRemoteJSON(uid, j.id, j.doc, j.rev, store, touched)) produced = true
    for (const id of touched) {
      if (await materialize(id, store)) {
        produced = true
        changed.add(id)
      }
    }
    if ((await migrateAll(store)) > 0) produced = true
    await compactServer(uid, store)
  }
  if (changed.size) remoteListeners.forEach((l) => l(changed))
  return produced
}

/* ---------- Yjs: nội dung trang văn bản (docs/yjs.md) ---------- */

/* Máy chủ chưa chạy migration page_updates → mỗi máy giữ Y.Doc riêng, trao đổi JSON như cũ */
let yMissing = false
let yRevMissing = false
let yProbed = false

/** Một lần mỗi phiên: máy chủ đã có bảng page_updates chưa (trước khi ghi y_rev) */
async function probeY() {
  if (yProbed || !yjsEnabled()) return
  const { error } = await supabase!.from('page_updates').select('id').limit(1)
  if (isMissingY(error)) {
    yMissing = true
    warnMissingY()
  } else if (error) throw error
  yProbed = true
}
const ySyncOn = () => yjsEnabled() && !yMissing
let yWarned = false
function warnMissingY() {
  if (!yWarned) console.warn('Supabase chưa có bảng page_updates — hãy chạy supabase/migrations/20261216000000_page_updates.sql để gộp chỉnh sửa giữa các thiết bị. Tạm thời đồng bộ như cũ (bản sửa sau thắng).')
  yWarned = true
}
const isMissingY = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || (/page_updates/.test(e.message ?? '') && /not find|does not exist/.test(e.message ?? '')))

/** Ngưỡng gộp phía máy chủ (số hàng đã áp của một trang) — test có thể hạ xuống */
export const yTuning = { serverCompact: 100 }

interface OutRow {
  user_id: string
  id: string
  page_id: string
  kind: NonNullable<YUpdateRec['kind']>
  data: string
  hash: string
}

/** Thêm hàng vào page_updates; id trùng thì bỏ qua (đẩy lại vô hại). false nếu máy chủ chưa có bảng. */
async function insertUpdates(rows: OutRow[]): Promise<boolean> {
  let chunk: OutRow[] = []
  let size = 0
  const send = async () => {
    if (!chunk.length) return true
    const { error } = await supabase!.from('page_updates').upsert(chunk, { onConflict: 'user_id,id', ignoreDuplicates: true })
    chunk = []
    size = 0
    if (isMissingY(error)) {
      yMissing = true
      warnMissingY()
      return false
    }
    if (error) throw error
    return true
  }
  for (const r of rows) {
    if (chunk.length && size + r.data.length > 1_500_000) if (!(await send())) return false
    chunk.push(r)
    size += r.data.length
  }
  return send()
}

async function serverHashes(uid: string, ids: string[]) {
  const out = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase!.from('page_updates').select('id, hash').eq('user_id', uid).in('id', ids.slice(i, i + 100))
    if (error) throw error
    for (const r of (data ?? []) as { id: string; hash: string }[]) out.set(r.id, r.hash)
  }
  return out
}

async function pushY(uid: string, store: MucDB) {
  if (!ySyncOn()) return
  const pend = await store.yupdates.where('pending').equals(1).toArray()
  if (!pend.length) return
  const byPage = new Map<string, YUpdateRec[]>()
  for (const r of pend) {
    const list = byPage.get(r.pageId) ?? []
    list.push(r)
    byPage.set(r.pageId, list)
  }

  const seeds: { pageId: string; rec: YUpdateRec; row: OutRow }[] = []
  const updates: { recs: YUpdateRec[]; row: OutRow }[] = []
  for (const [pageId, rows] of byPage) {
    const meta = await store.pages.get(pageId)
    if (!meta || meta.deleted) {
      await store.yupdates.bulkDelete(rows.map((r) => r.seq!))
      continue
    }
    const seed = rows.find((r) => r.kind === 'seed' && r.data)
    if (seed) seeds.push({ pageId, rec: seed, row: { user_id: uid, id: seed.rid!, page_id: pageId, kind: 'seed', data: toBase64(seed.data!), hash: hashBytes(seed.data!) } })
    const rest = rows.filter((r) => r !== seed && r.data)
    if (!rest.length) continue
    const data = rest.length === 1 ? rest[0].data! : Y.mergeUpdates(rest.map((r) => r.data!))
    const hash = hashBytes(data)
    const kind = rest.length === 1 && rest[0].kind ? rest[0].kind : 'update'
    updates.push({ recs: rest, row: { user_id: uid, id: rest.length === 1 && rest[0].rid ? rest[0].rid : `${pageId}:u:${hash}`, page_id: pageId, kind, data: toBase64(data), hash } })
  }

  // Seed: hàng `<trang>:seed` là trọng tài — chỉ một bản chuyển từ JSON được giữ
  const conflicted = new Set<string>()
  if (seeds.length) {
    if (!(await insertUpdates(seeds.map((s) => s.row)))) return
    const hashes = await serverHashes(uid, seeds.map((s) => s.row.id))
    for (const s of seeds) {
      const h = hashes.get(s.row.id)
      if (h === undefined) continue // chưa thấy (hiếm) → thử lại lượt sau
      if (h === s.row.hash) await store.yupdates.update(s.rec.seq!, { pending: 0 })
      else conflicted.add(s.pageId)
    }
  }
  for (const pageId of conflicted) await resolveSeedConflict(uid, pageId, store)

  const ok = updates.filter((u) => !conflicted.has(u.row.page_id))
  if (!ok.length) return
  if (!(await insertUpdates(ok.map((u) => u.row)))) return
  await store.transaction('rw', store.yupdates, async () => {
    for (const u of ok) {
      for (const [i, r] of u.recs.entries()) await store.yupdates.update(r.seq!, i === 0 ? { pending: 0, rid: u.row.id } : { pending: 0, rid: undefined })
    }
  })
}

/** Máy chủ đã có bản chuyển khác (máy khác chuyển từ JSON khác) → dùng Y.Doc của máy chủ; nếu máy này đã sửa thì áp bản của mình lên trên */
async function resolveSeedConflict(uid: string, pageId: string, store: MucDB) {
  const { data, error } = await supabase!.from('page_updates').select('id, kind, data, hash').eq('user_id', uid).eq('page_id', pageId)
  if (error) throw error
  const rows = (data ?? []) as Omit<UpdateRow, 'page_id' | 'server_updated_at'>[]
  const schema = await docSchema()
  const serverDoc = new Y.Doc()
  Y.applyUpdate(serverDoc, Y.mergeUpdates(rows.map((r) => fromBase64(r.data))))
  const serverJSON = docToJSON(serverDoc, schema)
  const state = Y.encodeStateAsUpdate(serverDoc)
  serverDoc.destroy()

  const rec = await store.ydocs.get(pageId)
  const seedRec = (await store.yupdates.where('pageId').equals(pageId).toArray()).find((r) => r.kind === 'seed' && r.pending)
  const ours = await readJSON(pageId, store)
  let seedJSON: JSONContent | null = null
  if (seedRec?.data) {
    const d = new Y.Doc()
    Y.applyUpdate(d, seedRec.data)
    seedJSON = docToJSON(d, schema)
    d.destroy()
  }
  const hadEdits = rec?.seedDirty === 1 || !seedJSON || !sameJSON(ours, seedJSON)
  if (store === db) await snapshot(pageId, 'remote', { doc: ours }).catch(() => {})

  const serverSeed = rows.find((r) => r.kind === 'seed')
  await replaceState(
    pageId,
    state,
    rows.map((r) => ({ pageId, data: null, pending: 0 as const, rid: r.id, kind: r.kind })),
    serverSeed?.hash ?? '',
    store,
  )
  if (hadEdits && !sameJSON(ours, serverJSON)) {
    // Bản trên máy chủ (có thể gồm chữ máy khác sửa sau khi chuyển) vào lịch sử trước khi áp bản của mình lên
    if (store === db) await snapshot(pageId, 'remote', { doc: serverJSON }).catch(() => {})
    await updateDocJSON(pageId, () => ours, store)
  }
  else await materialize(pageId, store)
}

async function pullY(uid: string, store: MucDB, touched: Set<string>) {
  if (!ySyncOn()) return
  try {
    await pullTable<UpdateRow>(uid, 'page_updates', 200, async (rows) => {
      const known = new Set((await store.yupdates.where('rid').anyOf(rows.map((r) => r.id)).toArray()).map((r) => r.rid))
      const byPage = new Map<string, UpdateRow[]>()
      for (const r of rows) {
        if (known.has(r.id)) continue
        const list = byPage.get(r.page_id) ?? []
        list.push(r)
        byPage.set(r.page_id, list)
      }
      if (!byPage.size) return
      const applied: [string, Uint8Array[]][] = []
      await store.transaction('rw', store.pages, store.ydocs, store.yupdates, async () => {
        for (const [pageId, rs] of byPage) {
          const meta = await store.pages.get(pageId)
          if (meta?.deleted) continue
          const datas = rs.map((r) => fromBase64(r.data))
          if (!(await store.ydocs.get(pageId))) await store.ydocs.put({ id: pageId, state: EMPTY_UPDATE, seedHash: rs.find((r) => r.kind === 'seed')?.hash })
          await store.yupdates.bulkAdd(rs.map((r, i) => ({ pageId, data: datas[i], pending: 0 as const, rid: r.id, kind: r.kind })))
          applied.push([pageId, datas])
          touched.add(pageId)
        }
      })
      for (const [pageId, datas] of applied) applyStored(pageId, datas, store)
    })
  } catch (err) {
    if (isMissingY(err as { code?: string })) {
      yMissing = true
      warnMissingY()
    } else throw err
  }
}

/** JSON trên máy chủ mới hơn Y.Doc (bản app cũ ghi) → đưa vào Y.Doc đúng một lần: máy nào thêm được hàng `<trang>:j:<rev>` mới áp */
async function reconcileRemoteJSON(uid: string, pageId: string, json: JSONContent, rev: number, store: MucDB, touched: Set<string>) {
  const upd = await diffToJSON(pageId, json, store)
  if (!upd) return false
  const before = await readJSON(pageId, store)
  if (!ySyncOn()) {
    // Máy chủ chưa có Yjs: JSON kéo về thắng như cũ, bản trên máy vào lịch sử
    await snapshot(pageId, 'remote', { doc: before }).catch(() => {})
    await updateDocJSON(pageId, () => json, store)
    return true
  }
  const id = `${pageId}:j:${rev}`
  const hash = hashBytes(upd)
  if (!(await insertUpdates([{ user_id: uid, id, page_id: pageId, kind: 'json', data: toBase64(upd), hash }]))) return false
  const won = (await serverHashes(uid, [id])).get(id) === hash
  if (!won) {
    scheduleSync(500) // máy khác đã đưa vào → kéo bản của nó
    return false
  }
  await snapshot(pageId, 'remote', { doc: before }).catch(() => {})
  await store.yupdates.add({ pageId, data: upd, pending: 0, rid: id, kind: 'json' })
  applyStored(pageId, [upd], store)
  touched.add(pageId)
  return true
}

/** Gộp phía máy chủ: trang có quá nhiều hàng → thêm một snapshot rồi xoá đúng các hàng máy này đã áp (trừ seed) */
async function compactServer(uid: string, store: MucDB) {
  if (!ySyncOn()) return
  const applied = await store.yupdates.where('pending').equals(0).toArray()
  const byPage = new Map<string, YUpdateRec[]>()
  for (const r of applied) {
    if (!r.rid || r.kind === 'seed') continue
    const list = byPage.get(r.pageId) ?? []
    list.push(r)
    byPage.set(r.pageId, list)
  }
  for (const [pageId, rows] of byPage) {
    if (rows.length <= yTuning.serverCompact) continue
    if ((await store.yupdates.where('[pending+pageId]').equals([1, pageId]).count()) > 0) continue
    await compactLocal(pageId, store)
    const state = await readState(pageId, store)
    const hash = hashBytes(state)
    const id = `${pageId}:s:${hash}`
    if (!(await insertUpdates([{ user_id: uid, id, page_id: pageId, kind: 'snapshot', data: toBase64(state), hash }]))) return
    const doomed = rows.map((r) => r.rid!).filter((rid) => rid !== id)
    for (let i = 0; i < doomed.length; i += 100) {
      const { error } = await supabase!.from('page_updates').delete().eq('user_id', uid).in('id', doomed.slice(i, i + 100))
      if (error) throw error
    }
    await store.transaction('rw', store.yupdates, async () => {
      await store.yupdates.bulkDelete(rows.map((r) => r.seq!))
      if (!(await store.yupdates.where('rid').equals(id).count())) await store.yupdates.add({ pageId, data: null, pending: 0, rid: id, kind: 'snapshot' })
    })
  }
}

/* ---------- Dọn tệp không dùng (Cài đặt → Dọn tệp) ---------- */

/** Danh sách tệp của tài khoản trên máy chủ; null nếu chưa đăng nhập */
export async function listRemoteFiles(): Promise<{ id: string; size: number; createdAt: number }[] | null> {
  if (!supabase || !userId) return null
  const out: { id: string; size: number; createdAt: number }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('files').select('id, size, created_at').range(from, from + 999)
    if (error) throw error
    out.push(...(data ?? []).map((r) => ({ id: r.id as string, size: Number(r.size), createdAt: Number(r.created_at) })))
    if (!data || data.length < 1000) break
  }
  return out
}

export async function deleteRemoteFiles(ids: string[]) {
  if (!supabase || !userId || !ids.length) return
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const { error: sErr } = await supabase.storage.from('files').remove(chunk.map((f) => `${userId}/${f}`))
    if (sErr) throw sErr
    const { error } = await supabase.from('files').delete().in('id', chunk)
    if (error) throw error
  }
}

/* ---------- Tải tệp khi cần (vd: PDF mở trên thiết bị khác) ---------- */

export async function fetchRemoteFile(fileId: string, ownerId?: string): Promise<Blob | null> {
  const owner = ownerId ?? userId
  if (!supabase || !owner) return null
  const { data, error } = await supabase.storage.from('files').download(`${owner}/${fileId}`)
  if (error || !data) return null
  if (owner === userId) {
    await remoteTx(async () => {
      await db.files.put({ id: fileId, name: '', type: data.type, size: data.size, blob: data, createdAt: Date.now(), dirty: 0, rev: 0 })
    })
  }
  return data
}
