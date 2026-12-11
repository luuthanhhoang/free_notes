import { db, type PageContent, type PageVersion } from '@/db'
import { validDoc } from '@/editor/validate'
import { loadYdoc, yjsEnabled } from '@/sync/yflags'

/* Lịch sử phiên bản: ảnh chụp nội dung trang, lưu cục bộ trên máy này.
 * - Đang sửa: tối đa mỗi 10 phút một bản (chụp trạng thái TRƯỚC lần ghi mới).
 * - Trước khi bản từ thiết bị khác ghi đè, và trước khi khôi phục: luôn chụp. */

const AUTO_EVERY = 10 * 60_000
const KEEP_MAX = 60
const KEEP_DAYS = 30
const KEEP_MIN = 5

const lastAuto = new Map<string, number>()
const sameContent = (a?: Pick<PageContent, 'doc' | 'notebook'>, b?: Pick<PageContent, 'doc' | 'notebook'>) =>
  JSON.stringify(a?.doc ?? a?.notebook ?? null) === JSON.stringify(b?.doc ?? b?.notebook ?? null)

const isEmpty = (c: Pick<PageContent, 'doc' | 'notebook'>) => {
  if (c.notebook) return c.notebook.sheets.every((s) => !s.strokes.length && !s.items?.length) && !c.notebook.pdfId
  const blocks = c.doc?.content ?? []
  return blocks.every((b) => b.type === 'paragraph' && !b.content?.length)
}

export async function latestVersion(pageId: string) {
  return db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).last()
}

/** Chụp một bản từ nội dung cho trước (hoặc nội dung đang lưu) */
export async function snapshot(pageId: string, reason: PageVersion['reason'], content?: Pick<PageContent, 'doc' | 'notebook'>) {
  const c = content ?? (await db.contents.get(pageId))
  if (!c || (!c.doc && !c.notebook) || isEmpty(c)) return
  const last = await latestVersion(pageId)
  if (last && sameContent(last, c)) return
  await db.versions.add({ pageId, at: Date.now(), reason, doc: c.doc, notebook: c.notebook })
  await prune(pageId)
}

const lastRemote = new Map<string, number>()
/** Trước khi bản từ thiết bị khác ghi đè: chụp lại bản trên máy (tối đa mỗi 5 phút một trang) */
export async function snapshotBeforeRemote(local: PageContent) {
  const now = Date.now()
  if (now - (lastRemote.get(local.id) ?? 0) < 5 * 60_000) return
  lastRemote.set(local.id, now)
  await snapshot(local.id, 'remote', local)
}

/** Có cần chụp bản trước lần ghi này không (kiểm tra đồng bộ, không tốn gì) */
export const snapshotDue = (pageId: string) => Date.now() - (lastAuto.get(pageId) ?? 0) >= AUTO_EVERY

/** Ghi nội dung mới; nếu đến hạn thì chụp bản cũ trước */
export function saveWithHistory(pageId: string, write: () => unknown) {
  if (!snapshotDue(pageId)) return void write()
  autoSnapshot(pageId).finally(write)
}

/** Gọi ngay trước khi ghi nội dung mới do người dùng sửa */
export async function autoSnapshot(pageId: string) {
  const now = Date.now()
  if (now - (lastAuto.get(pageId) ?? 0) < AUTO_EVERY) return
  lastAuto.set(pageId, now)
  try {
    const v = await latestVersion(pageId)
    if (v && now - v.at < AUTO_EVERY) return
    await snapshot(pageId, 'auto')
  } catch (err) {
    console.warn('Không lưu được phiên bản', err)
  }
}

async function prune(pageId: string) {
  const all = await db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).primaryKeys()
  if (all.length <= KEEP_MIN) return
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000
  const rows = await db.versions.bulkGet(all)
  const doomed: number[] = []
  rows.forEach((v, i) => {
    if (!v) return
    const fromEnd = rows.length - i
    if (fromEnd > KEEP_MAX || (fromEnd > KEEP_MIN && v.at < cutoff)) doomed.push(v.id!)
  })
  if (doomed.length) await db.versions.bulkDelete(doomed)
}

export async function listVersions(pageId: string) {
  return (await db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).toArray()).reverse()
}

/* ---------- Báo cho trang đang mở biết nội dung vừa bị thay ---------- */

const replaced = new Set<(id: string) => void>()
export const onContentReplaced = (l: (id: string) => void) => {
  replaced.add(l)
  return () => void replaced.delete(l)
}

/** Nội dung trang vừa bị thay từ bên ngoài trình soạn (khôi phục, chấm điểm thẻ…) → trang đang mở nạp lại */
export const notifyReplaced = (id: string) => replaced.forEach((l) => l(id))

/** Khôi phục: chụp bản hiện tại trước (để có thể quay lại), rồi ghi bản cũ */
export async function restoreVersion(v: PageVersion) {
  await snapshot(v.pageId, 'restore')
  // Trang văn bản: khôi phục là một lần sửa Yjs bình thường (đồng bộ sang máy khác, không đè chỗ máy khác sửa sau)
  // Bản cũ có thể lưu từ phiên bản app khác / trước khi có kiểm lược đồ → kiểm trước khi ghi
  const doc = v.doc ? await validDoc(v.doc, { pageId: v.pageId, where: 'khi khôi phục phiên bản' }) : undefined
  if (doc && yjsEnabled()) await (await loadYdoc()).updateDocJSON(v.pageId, () => doc)
  else await db.contents.update(v.pageId, doc ? { doc } : { notebook: v.notebook })
  await db.pages.update(v.pageId, { updatedAt: Date.now() })
  lastAuto.set(v.pageId, Date.now())
  replaced.forEach((l) => l(v.pageId))
}
