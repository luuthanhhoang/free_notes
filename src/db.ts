import Dexie, { type Table, type Transaction } from 'dexie'
import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'
import { ensureValidDoc, type ValidateCtx } from '@/editor/validate'

/* ---------- Kiểu dữ liệu ---------- */

export type InkTool = 'pen' | 'highlighter'
/** points: [x, y, pressure] theo đơn vị logic của trang */
export interface Stroke {
  id: string
  tool: InkTool
  color: string
  size: number
  points: number[][]
  /** true khi không có áp lực thật (chuột/ngón tay) → giả lập độ thanh đậm */
  sim?: boolean
  /** 1 = hình đã được tự nắn (đường thẳng, đa giác, elip): vẽ nét đều, không thanh đậm */
  shape?: 1
  /** thời điểm vẽ (ms) — để nghe lại bản ghi âm đúng lúc nét được viết */
  at?: number
}

/** Bản ghi âm gắn với sổ; âm thanh nằm trong bảng files (đồng bộ như PDF/ảnh) */
export interface Recording {
  id: string
  fileId: string
  startedAt: number
  /** độ dài (ms) */
  duration: number
}

export type Paper = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell' | 'weekly'

/** Đối tượng đặt trên trang (nằm dưới nét mực để có thể viết đè lên) */
interface ItemBase {
  id: string
  x: number
  y: number
  w: number
  h: number
}
export interface TextItem extends ItemBase {
  type: 'text'
  text: string
  color: string
  /** cỡ chữ theo đơn vị logic của trang */
  size: number
}
export interface ImageItem extends ItemBase {
  type: 'image'
  /** ảnh nằm trong bảng files (đồng bộ lên Storage như PDF) */
  fileId: string
}
export type SheetItem = TextItem | ImageItem

export interface Sheet {
  id: string
  width: number
  height: number
  strokes: Stroke[]
  items?: SheetItem[]
  paper?: Paper
  /** số trang PDF (bắt đầu từ 1) làm nền */
  pdfPage?: number
}

export interface NotebookData {
  paper: Paper
  sheets: Sheet[]
  pdfId?: string
  recordings?: Recording[]
}

/** Mọi tệp một sổ tay dùng: PDF nền và ảnh chèn trên trang */
export function notebookFileIds(nb?: NotebookData): string[] {
  if (!nb) return []
  const ids = new Set<string>()
  if (nb.pdfId) ids.add(nb.pdfId)
  for (const s of nb.sheets) for (const it of s.items ?? []) if (it.type === 'image') ids.add(it.fileId)
  for (const r of nb.recordings ?? []) ids.add(r.fileId)
  return [...ids]
}

/** folder: chỉ chứa trang khác, không có nội dung riêng */
export type PageKind = 'doc' | 'notebook' | 'folder'

/** Trường đồng bộ: tự động gán bởi hook, ứng dụng không cần quan tâm */
interface SyncFields {
  /** 1 = có thay đổi chưa đẩy lên máy chủ */
  dirty?: 0 | 1
  /** thời điểm sửa cuối (ms) — dùng cho last-write-wins */
  rev?: number
}

/** Siêu dữ liệu nhẹ — sidebar chỉ đọc bảng này nên luôn nhanh */
export interface PageMeta extends SyncFields {
  id: string
  parentId: string | null
  kind: PageKind
  title: string
  icon: string
  order: number
  createdAt: number
  updatedAt: number
  favorite: 0 | 1
  trashed: 0 | 1
  /** đã xoá vĩnh viễn — giữ lại làm "bia mộ" để thiết bị khác biết mà xoá */
  deleted?: 0 | 1
  isPublic?: 0 | 1
  /** tệp cần xoá trên máy chủ khi trang bị xoá vĩnh viễn */
  fileIds?: string[]
}

/** Nội dung nặng tách bảng riêng */
export interface PageContent extends SyncFields {
  id: string
  doc?: JSONContent
  notebook?: NotebookData
  /** 1 = `doc` là bản dựng lại từ Y.Doc của trang; 0/không có = JSON ghi trực tiếp, Y.Doc chưa có (xem docs/yjs.md) */
  yjs?: 0 | 1
}

/** Trạng thái Y.Doc đã gộp của một trang văn bản */
export interface YDocRec {
  id: string
  state: Uint8Array
  /** hash của bản chuyển từ JSON (seed) mà máy này dùng */
  seedHash?: string
  /** 1 = JSON dùng để chuyển chưa từng được đẩy lên máy chủ */
  seedDirty?: 0 | 1
}
/** Một update Yjs của trang (cục bộ chờ đẩy, hoặc đã có trên máy chủ) */
export interface YUpdateRec {
  seq?: number
  pageId: string
  /** null khi đã gộp vào YDocRec.state */
  data: Uint8Array | null
  /** 1 = chưa đẩy lên máy chủ */
  pending: 0 | 1
  /** id hàng trên máy chủ (page_updates.id) */
  rid?: string
  kind?: 'seed' | 'update' | 'snapshot' | 'json'
}

export interface FileRec extends SyncFields {
  id: string
  name: string
  type: string
  size?: number
  blob: Blob
  createdAt: number
}

/* ---------- Đánh dấu thay đổi tự động ---------- */

/** rev tăng nghiêm ngặt: không trùng khi sửa hai lần trong cùng 1 ms, và luôn vượt rev cũ của bản ghi */
let lastRev = 0
export function nextRev(prev = 0) {
  lastRev = Math.max(Date.now(), lastRev + 1, Math.round(prev) + 1)
  return lastRev
}

const REMOTE = '__mucRemote'
const YMAT = '__mucY'
type Tx = Transaction & { [REMOTE]?: boolean; [YMAT]?: boolean; parent?: Tx }
const txFlag = (tx: Transaction | undefined, flag: typeof REMOTE | typeof YMAT) => {
  let t = tx as Tx | undefined
  while (t) {
    if (t[flag]) return true
    t = t.parent
  }
  return false
}
const isRemote = (tx?: Transaction) => txFlag(tx, REMOTE)

/* Ai đó ghi thẳng `doc` JSON (không qua Y.Doc) → tầng Yjs đưa thay đổi vào Y.Doc */
type DocWriteListener = (pageId: string, store: MucDB) => void
const docWriteListeners = new Set<DocWriteListener>()
export function onLocalDocWrite(l: DocWriteListener) {
  docWriteListeners.add(l)
  return () => void docWriteListeners.delete(l)
}

/** Ảnh chụp nội dung một trang tại một thời điểm — chỉ lưu trên máy này, không đồng bộ */
export interface PageVersion {
  id?: number
  pageId: string
  at: number
  /** auto: tự lưu khi đang sửa · remote: trước khi bản từ thiết bị khác ghi đè · restore: trước khi khôi phục · manual: người dùng tự lưu */
  reason: 'auto' | 'remote' | 'restore' | 'manual'
  doc?: JSONContent
  notebook?: NotebookData
}

/** Dữ liệu học tập (việc, danh sách việc, lịch, phiên tập trung, bản ghi âm, đề luyện nói, môn học, liên kết, mục tiêu) — đồng bộ qua bảng `items` */
export type ItemKind = 'task' | 'tasklist' | 'event' | 'focus' | 'memo' | 'prompt' | 'subject' | 'capture' | 'link' | 'goal'
export interface ItemRec extends SyncFields {
  id: string
  kind: ItemKind
  data: Record<string, unknown>
  deleted?: 0 | 1
}

/** Chữ nhận dạng từ nét viết tay của một trang giấy — chỉ để tìm kiếm, lưu trên máy này */
export interface OcrRec {
  /** `${pageId}:${sheetId}` */
  id: string
  pageId: string
  /** dấu vân tay nét viết lúc nhận dạng; khác → cần nhận dạng lại */
  key: string
  text: string
}

export class MucDB extends Dexie {
  pages!: Table<PageMeta, string>
  contents!: Table<PageContent, string>
  files!: Table<FileRec, string>
  versions!: Table<PageVersion, number>
  ocr!: Table<OcrRec, string>
  items!: Table<ItemRec, string>
  ydocs!: Table<YDocRec, string>
  yupdates!: Table<YUpdateRec, number>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ pages: 'id, parentId, updatedAt', contents: 'id', files: 'id' })
    this.version(2)
      .stores({ pages: 'id, parentId, updatedAt, dirty', contents: 'id, dirty', files: 'id, dirty' })
      .upgrade(async (tx) => {
        const now = Date.now()
        await tx.table('pages').toCollection().modify({ dirty: 1, rev: now })
        await tx.table('contents').toCollection().modify({ dirty: 1, rev: now })
        await tx.table('files').toCollection().modify({ dirty: 1, rev: now })
      })

    this.version(3).stores({ versions: '++id, pageId, [pageId+at]' })
    this.version(4).stores({ ocr: 'id, pageId' })
    this.version(5).stores({ items: 'id, kind, dirty' })
    this.version(6).stores({ packs: 'id, kind', dict: 'id, w, pack' })
    // Bỏ Thư viện (12/2026): xoá gói và từ điển đã cài — chỉ là bản sao tải về, không phải ghi chú của người dùng
    this.version(7).stores({ packs: null, dict: null })
    // Yjs cho nội dung trang văn bản (docs/yjs.md)
    this.version(8).stores({ ydocs: 'id', yupdates: '++seq, pageId, pending, rid, [pending+pageId]' })

    // Mọi lần ghi từ ứng dụng → đánh dấu chờ đồng bộ. Ghi từ máy chủ thì không.
    for (const table of [this.pages, this.contents, this.files, this.items] as Table<SyncFields>[]) {
      table.hook('creating', (_k, obj, tx) => {
        if (isRemote(tx)) return
        obj.dirty = 1
        obj.rev = nextRev()
      })
      table.hook('updating', (mods, _k, obj, tx) => {
        if (isRemote(tx)) return undefined
        if ('dirty' in mods && Object.keys(mods).length === 1) return undefined
        // Luôn lớn hơn rev đang có: đồng hồ máy này chậm hơn máy đã sửa trước vẫn không bị máy chủ bỏ qua
        return { dirty: 1, rev: nextRev(obj.rev) }
      })
    }

    // Nội dung trang văn bản: ghi từ Y.Doc → yjs = 1; ghi thẳng JSON → yjs = 0 và báo tầng Yjs sau khi giao dịch xong
    const notifyDocWrite = (key: string, tx: Transaction) =>
      tx.on('complete', () => docWriteListeners.forEach((l) => l(key, this)))
    this.contents.hook('creating', (key, obj, tx) => {
      if (isRemote(tx) || !obj.doc) return
      if (txFlag(tx, YMAT)) obj.yjs = 1
      else {
        obj.yjs = 0
        notifyDocWrite(key as string, tx)
      }
    })
    this.contents.hook('updating', (mods, key, _obj, tx) => {
      if (isRemote(tx)) return undefined
      if (txFlag(tx, YMAT)) return { yjs: 1 }
      // Dexie 4 có thể đưa thay đổi theo đường dẫn ('doc.content'…)
      const touchesDoc = Object.keys(mods).some((k) => (k === 'doc' && (mods as Partial<PageContent>).doc) || k.startsWith('doc.'))
      if (!touchesDoc) return undefined
      notifyDocWrite(key as string, tx)
      return { yjs: 0 }
    })
  }
}

/* ---------- Mỗi tài khoản một kho cục bộ riêng ---------- */

export const GUEST_DB = 'muc-notes'
export const dbNameFor = (userId: string | null) => (userId ? `muc-notes-${userId}` : GUEST_DB)

// `export let` → mọi nơi import đều thấy kho hiện tại sau khi chuyển tài khoản
export let db = new MucDB(GUEST_DB)
export let currentDbName = GUEST_DB
const dbListeners = new Set<(name: string) => void>()

export function switchDatabase(name: string) {
  if (name === currentDbName) return
  db.close()
  db = new MucDB(name)
  currentDbName = name
  dbListeners.forEach((l) => l(name))
}
export function onDatabaseChange(l: (name: string) => void) {
  dbListeners.add(l)
  return () => dbListeners.delete(l)
}
export function openStandalone(name: string) {
  return new MucDB(name)
}

/** Ghi dữ liệu đến từ máy chủ: không bị đánh dấu "chờ đồng bộ" */
export function remoteTx<T>(fn: () => Promise<T>, store: MucDB = db): Promise<T> {
  return store.transaction('rw', [store.pages, store.contents, store.files, store.items, store.ydocs, store.yupdates], async (tx) => {
    ;(tx as Tx)[REMOTE] = true
    return fn()
  })
}

/** Ghi `doc` JSON dựng lại từ Y.Doc: vẫn chờ đồng bộ (để trang công khai/bản cũ đọc được) nhưng không quay lại tầng Yjs */
export function yTx<T>(fn: () => Promise<T>, store: MucDB = db): Promise<T> {
  return store.transaction('rw', [store.contents, store.ydocs, store.yupdates], async (tx) => {
    ;(tx as Tx)[YMAT] = true
    return fn()
  })
}

/* ---------- Hằng số ---------- */

export const A4 = { w: 794, h: 1123 }

export const newSheet = (paper?: Paper): Sheet => ({
  id: nanoid(10),
  width: A4.w,
  height: A4.h,
  strokes: [],
  paper,
})

export const newNotebook = (paper: Paper = 'lined'): NotebookData => ({
  paper,
  sheets: [newSheet()],
})

/* ---------- Thao tác ---------- */

export async function createPage(
  kind: PageKind,
  parentId: string | null = null,
  /** id/order: trình nhập (src/importer) cấp sẵn id để liên kết giữa các trang trỏ đúng, và giữ thứ tự gốc */
  opts: { title?: string; icon?: string; doc?: JSONContent; notebook?: NotebookData; id?: string; order?: number; validate?: ValidateCtx } = {},
): Promise<string> {
  const id = opts.id ?? nanoid(10)
  const now = Date.now()
  // Kiểm lược đồ trước giao dịch (nạp lược đồ là việc bất đồng bộ ngoài Dexie): nội dung sai không bao giờ vào kho
  const doc = kind === 'doc' && opts.doc ? (await ensureValidDoc(opts.doc, { pageId: id, where: 'khi tạo trang', ...opts.validate })).doc : undefined
  await db.transaction('rw', db.pages, db.contents, async () => {
    await db.pages.add({
      id,
      parentId,
      kind,
      title: opts.title ?? '',
      icon: opts.icon ?? '',
      order: opts.order ?? now,
      createdAt: now,
      updatedAt: now,
      favorite: 0,
      trashed: 0,
    })
    await db.contents.add({
      id,
      doc: kind === 'doc' ? (doc ?? { type: 'doc', content: [{ type: 'paragraph' }] }) : undefined,
      notebook: kind === 'notebook' ? (opts.notebook ?? newNotebook()) : undefined,
    })
  })
  return id
}

export function collectDescendants(id: string, all: PageMeta[]): string[] {
  const byParent = new Map<string, string[]>()
  for (const p of all) {
    if (!p.parentId || p.deleted) continue
    const arr = byParent.get(p.parentId) ?? []
    arr.push(p.id)
    byParent.set(p.parentId, arr)
  }
  const out: string[] = []
  const stack = [id]
  const seen = new Set<string>()
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    out.push(cur)
    for (const c of byParent.get(cur) ?? []) stack.push(c)
  }
  return out
}

export async function trashPage(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  await db.pages.bulkUpdate(ids.map((key) => ({ key, changes: { trashed: 1 as const } })))
}

export async function restorePage(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  const self = all.find((p) => p.id === id)
  const parent = self?.parentId ? all.find((p) => p.id === self.parentId) : null
  await db.transaction('rw', db.pages, async () => {
    await db.pages.bulkUpdate(ids.map((key) => ({ key, changes: { trashed: 0 as const } })))
    // Trang cha vẫn ở thùng rác hoặc đã mất → đưa trang này ra gốc
    if (self?.parentId && (!parent || parent.trashed || parent.deleted)) await db.pages.update(id, { parentId: null })
  })
}

/** Xoá vĩnh viễn: bỏ nội dung, giữ "bia mộ" nhỏ để đồng bộ việc xoá sang thiết bị khác */
export async function deleteForever(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  const contents = await db.contents.bulkGet(ids)
  // Tệp còn được sổ khác dùng (vd: bản sao) thì giữ lại
  const doomed = new Set(ids)
  const inUse = new Set<string>()
  await db.contents.each((c) => {
    if (c.notebook && !doomed.has(c.id)) for (const f of notebookFileIds(c.notebook)) inUse.add(f)
  })
  await db.transaction('rw', [db.pages, db.contents, db.files, db.ydocs, db.yupdates], async () => {
    for (let i = 0; i < ids.length; i++) {
      const fileIds = notebookFileIds(contents[i]?.notebook).filter((f) => !inUse.has(f))
      await db.pages.update(ids[i], {
        deleted: 1,
        trashed: 1,
        isPublic: 0,
        title: '',
        fileIds,
      })
      if (fileIds.length) await db.files.bulkDelete(fileIds)
    }
    await db.contents.bulkDelete(ids)
    await db.ydocs.bulkDelete(ids)
    await db.yupdates.where('pageId').anyOf(ids).delete()
  })
  await db.versions.where('pageId').anyOf(ids).delete()
  await db.ocr.where('pageId').anyOf(ids).delete()
}

/** Đổi id trang được nhắc/liên kết bên trong một văn bản (dùng khi nhân bản cả cây trang) */
function remapPageRefs(doc: JSONContent | undefined, map: Map<string, string>): JSONContent | undefined {
  if (!doc) return doc
  const walk = (n: JSONContent): JSONContent => {
    const pid = n.attrs?.pageId as string | undefined
    const attrs = pid && map.has(pid) ? { ...n.attrs, pageId: map.get(pid) } : n.attrs
    return { ...n, ...(attrs ? { attrs } : null), ...(n.content ? { content: n.content.map(walk) } : null) }
  }
  return walk(doc)
}

const copyNotebook = (nb?: NotebookData): NotebookData | undefined =>
  nb
    ? {
        ...nb,
        sheets: nb.sheets.map((s) => ({
          ...s,
          id: nanoid(10),
          items: s.items?.map((it) => ({ ...it, id: nanoid(10) })),
        })),
      }
    : undefined

/** Nhân bản trang cùng toàn bộ trang con (thư mục → sao chép cả cây). Tệp PDF/ảnh/ghi âm dùng chung, không chép */
export async function duplicatePage(id: string): Promise<string | null> {
  const all = await db.pages.toArray()
  const root = all.find((p) => p.id === id)
  if (!root) return null
  const ids = collectDescendants(id, all).filter((x) => {
    const p = all.find((q) => q.id === x)
    return p && !p.trashed && !p.deleted
  })
  const map = new Map(ids.map((x) => [x, nanoid(10)]))
  const metas = new Map(all.map((p) => [p.id, p]))
  const contents = await db.contents.bulkGet(ids)
  const docs: (JSONContent | undefined)[] = []
  for (let i = 0; i < ids.length; i++) {
    const d = remapPageRefs(contents[i]?.doc, map)
    docs.push(d ? (await ensureValidDoc(d, { pageId: map.get(ids[i]), where: 'khi nhân bản' })).doc : undefined)
  }
  const now = Date.now()
  await db.transaction('rw', db.pages, db.contents, async () => {
    for (let i = 0; i < ids.length; i++) {
      const old = ids[i]
      const m = metas.get(old)!
      const isRoot = old === id
      await db.pages.add({
        id: map.get(old)!,
        parentId: isRoot ? m.parentId : map.get(m.parentId!) ?? null,
        kind: m.kind,
        title: isRoot && m.title ? `${m.title} (bản sao)` : m.title,
        icon: m.icon,
        order: isRoot ? m.order + 1 : m.order,
        createdAt: now,
        updatedAt: now,
        favorite: 0,
        trashed: 0,
      })
      const c = contents[i]
      await db.contents.add({ id: map.get(old)!, doc: docs[i], notebook: copyNotebook(c?.notebook) })
    }
  })
  return map.get(id)!
}

/* ---------- Sao lưu ---------- */

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(b)
  })

const strip = <T extends SyncFields & { yjs?: 0 | 1 }>(o: T) => {
  const { dirty: _d, rev: _r, yjs: _y, ...rest } = o
  return rest
}

export async function exportBackup() {
  const [pages, contents, files, items] = await Promise.all([db.pages.toArray(), db.contents.toArray(), db.files.toArray(), db.items.toArray()])
  const filesOut = await Promise.all(
    files
      .filter((f) => f.blob)
      .map(async (f) => ({ id: f.id, name: f.name, type: f.type, createdAt: f.createdAt, data: await blobToDataUrl(f.blob) })),
  )
  const blob = new Blob(
    [
      JSON.stringify({
        app: 'muc',
        version: 1,
        exportedAt: Date.now(),
        pages: pages.filter((p) => !p.deleted).map(strip),
        contents: contents.map(strip),
        files: filesOut,
        items: items.filter((i) => !i.deleted).map(strip),
      }),
    ],
    { type: 'application/json' },
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `muc-sao-luu-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Kiểm lược đồ nội dung trang văn bản trong một loạt bản ghi (sao lưu, chép kho) */
async function validContents(list: PageContent[], where: string): Promise<PageContent[]> {
  const out: PageContent[] = []
  for (const c of list) out.push(c?.doc ? { ...c, doc: (await ensureValidDoc(c.doc, { pageId: c.id, where })).doc } : c)
  return out
}

export async function importBackup(file: File): Promise<number> {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'muc' || !Array.isArray(data.pages)) throw new Error('Tệp này không phải bản sao lưu của Mực.')
  const files: FileRec[] = await Promise.all(
    (data.files ?? []).map(async (f: { id: string; name: string; type: string; createdAt: number; data: string }) => {
      const blob = await (await fetch(f.data)).blob()
      return { id: f.id, name: f.name, type: f.type, createdAt: f.createdAt, size: blob.size, blob }
    }),
  )
  const contents = await validContents(data.contents ?? [], 'khi khôi phục sao lưu')
  await db.transaction('rw', [db.pages, db.contents, db.files, db.items], async () => {
    await db.pages.bulkPut(data.pages)
    await db.contents.bulkPut(contents)
    await db.files.bulkPut(files)
    await db.items.bulkPut(data.items ?? [])
  })
  return data.pages.length
}

/** Chép toàn bộ ghi chú từ một kho khác (vd: ghi chú khách → tài khoản) */
export async function copyAllFrom(source: MucDB): Promise<number> {
  const [pages, contents, files, items] = await Promise.all([source.pages.toArray(), source.contents.toArray(), source.files.toArray(), source.items.toArray()])
  const live = pages.filter((p) => !p.deleted)
  const liveIds = new Set(live.map((p) => p.id))
  const liveContents = await validContents(contents.filter((c) => liveIds.has(c.id)).map(strip) as PageContent[], 'khi chép ghi chú')
  await db.transaction('rw', db.pages, db.contents, db.files, async () => {
    await db.pages.bulkPut(live.map(strip) as PageMeta[])
    await db.contents.bulkPut(liveContents)
    await db.files.bulkPut(files.filter((f) => f.blob).map(strip) as FileRec[])
  })
  await db.items.bulkPut(items.filter((i) => !i.deleted).map(strip) as ItemRec[])
  return live.length
}
