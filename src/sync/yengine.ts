import * as Y from 'yjs'
import { reportGap } from './serverHealth'
import type { JSONContent } from '@tiptap/core'
import { supabase } from '@/lib/supabase'
import { snapshot } from '@/lib/versions'
import { db, type MucDB, type YUpdateRec } from '@/db'
import { pullTable, scheduleSync } from './engine'
import { yServer, ySyncOn, yjsEnabled } from './yflags'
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
  isComplete,
  materialize,
  migrateAll,
  readJSON,
  readState,
  reconcileAllLocal,
  replaceState,
  sameJSON,
  toBase64,
  updateDocJSON,
} from './ydoc'

/* Phần Yjs của bộ máy đồng bộ (docs/yjs.md) — nạp lười từ engine.ts để gói chính không kéo theo yjs + ProseMirror. */

interface UpdateRow {
  id: string
  page_id: string
  kind: NonNullable<YUpdateRec['kind']>
  data: string
  hash: string
  server_updated_at: string
}

/** Trang có Y.Doc trên máy nhưng thiếu phần đầu (seed/snapshot) — vd: kho trên máy bị xoá mà con trỏ kéo vẫn giữ */
async function suspectPages(store: MucDB) {
  const based = new Set(
    (await store.yupdates.filter((r) => r.kind === 'seed' || r.kind === 'snapshot').toArray()).map((r) => r.pageId),
  )
  const out: string[] = []
  await store.ydocs.each((d) => {
    if (d.state.length <= 2 && !based.has(d.id)) out.push(d.id)
  })
  return out
}

/** Y.Doc thiếu phần phụ thuộc → kéo lại toàn bộ nhật ký của trang đó từ máy chủ */
async function repairIncomplete(uid: string, store: MucDB, touched: Set<string>) {
  if (!ySyncOn()) return
  const candidates = new Set([...touched, ...(await suspectPages(store))])
  for (const pageId of candidates) {
    if (await isComplete(pageId, store)) continue
    const { data, error } = await supabase!.from('page_updates').select('id, kind, data, hash').eq('user_id', uid).eq('page_id', pageId)
    if (error) throw error
    const rows = (data ?? []) as Omit<UpdateRow, 'page_id' | 'server_updated_at'>[]
    const known = new Set((await store.yupdates.where('pageId').equals(pageId).toArray()).map((r) => r.rid))
    const fresh = rows.filter((r) => !known.has(r.id))
    if (!fresh.length) continue
    const datas = fresh.map((r) => fromBase64(r.data))
    await store.yupdates.bulkAdd(fresh.map((r, i) => ({ pageId, data: datas[i], pending: 0 as const, rid: r.id, kind: r.kind })))
    applyStored(pageId, datas, store)
    touched.add(pageId)
  }
}

/** Trước khi đẩy: JSON ghi thẳng vào Y.Doc, update đang gom ghi xuống kho */
export async function beforePush(store: MucDB) {
  await reconcileAllLocal(store)
  await flushAll()
}

/** Sau khi kéo: đưa JSON bản cũ vào Y.Doc, dựng lại JSON trang vừa đổi, chuyển trang chưa có Y.Doc, gộp phía máy chủ */
export async function afterPull(uid: string, store: MucDB, jsonRows: { id: string; doc: JSONContent; rev: number }[], touched: Set<string>, changed: Set<string>) {
  let produced = false
  await repairIncomplete(uid, store, touched)
  for (const j of jsonRows) if (await reconcileRemoteJSON(uid, j.id, j.doc, j.rev, store, touched)) produced = true
  for (const id of touched) {
    if (await materialize(id, store)) {
      produced = true
      changed.add(id)
    }
  }
  if ((await migrateAll(store)) > 0) produced = true
  await compactServer(uid, store)
  return produced
}



/** Một lần mỗi phiên: máy chủ đã có bảng page_updates chưa (trước khi ghi y_rev) */
export async function probeY() {
  if (yServer.probed || !yjsEnabled()) return
  const { error } = await supabase!.from('page_updates').select('id').limit(1)
  if (isMissingY(error)) {
    yServer.missing = true
    warnMissingY()
  } else if (error) throw error
  yServer.probed = true
}
let yWarned = false
export function warnMissingY() {
  if (!yWarned) console.warn('Supabase chưa có bảng page_updates — hãy chạy supabase/migrations/20261216000000_page_updates.sql để gộp chỉnh sửa giữa các thiết bị. Tạm thời đồng bộ như cũ (bản sửa sau thắng).')
  yWarned = true
  reportGap('pageUpdates')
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
      yServer.missing = true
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

export async function pushY(uid: string, store: MucDB) {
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

export async function pullY(uid: string, store: MucDB, touched: Set<string>) {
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
      yServer.missing = true
      warnMissingY()
    } else throw err
  }
}

/** JSON trên máy chủ mới hơn Y.Doc (bản app cũ ghi) → đưa vào Y.Doc đúng một lần: máy nào thêm được hàng `<trang>:j:<rev>` mới áp */
export async function reconcileRemoteJSON(uid: string, pageId: string, json: JSONContent, rev: number, store: MucDB, touched: Set<string>) {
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
export async function compactServer(uid: string, store: MucDB) {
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

