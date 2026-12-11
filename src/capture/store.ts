import { useLiveQuery } from 'dexie-react-hooks'
import { validDoc } from '@/editor/validate'
import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'
import { createPage, db } from '@/db'
import { normalize } from '@/lib/app'
import { putItem, removeItem, type QuickParse, type TaskList } from '@/lib/planner'
import { notifyCardsChanged } from '@/lib/flashcards'
import { notifyReplaced } from '@/lib/versions'
import { loadYdoc, yjsEnabled } from '@/sync/yflags'
import { fetchRemoteFile } from '@/sync/engine'
import { appendNodes, captureNodes, captureTitle, captureToTask, classifyLine, type Capture, type CaptureSource, type LineKind } from './logic'

/* Ghi nhanh — đọc/ghi. Mục chưa xử lý nằm trong bảng items (kind 'capture', đồng bộ như việc/lịch);
 * ảnh nằm trong bảng files (đồng bộ lên Storage như ảnh trong sổ); ghi âm là một Memo (src/audio). */

type Data = Record<string, unknown>
const toCapture = (r: { id: string; data: Data }) => ({ ...(r.data as object), id: r.id }) as Capture
const strip = (c: Capture): Data => {
  const { id: _id, ...rest } = c
  return rest as Data
}

export function useCaptures(): Capture[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.items.where('kind').equals('capture').toArray())
        .filter((r) => !r.deleted)
        .map(toCapture)
        .sort((a, b) => b.createdAt - a.createdAt),
    [],
  )
}

export async function getCapture(id: string): Promise<Capture | null> {
  const r = await db.items.get(id)
  return r && !r.deleted && r.kind === 'capture' ? toCapture(r) : null
}

export async function addCapture(c: Omit<Capture, 'id' | 'createdAt'> & { id?: string; createdAt?: number }): Promise<string> {
  const full: Capture = { ...c, id: c.id ?? nanoid(12), createdAt: c.createdAt ?? Date.now() }
  await db.items.put({ id: full.id, kind: 'capture', data: strip(full), deleted: 0 })
  return full.id
}

export async function patchCapture(id: string, patch: Partial<Omit<Capture, 'id'>>) {
  const cur = await db.items.get(id)
  if (!cur || cur.deleted) return
  await db.items.update(id, { data: { ...cur.data, ...patch } })
}

/** Bỏ mục khỏi Hộp thư. Ảnh giữ lại (để Hoàn tác được) — Cài đặt › Dọn tệp sẽ dọn sau. */
export const dropCapture = (id: string) => removeItem(id)

/** Hoàn tác: đặt lại mục như cũ */
export async function restoreCapture(c: Capture) {
  await db.items.put({ id: c.id, kind: 'capture', data: strip(c), deleted: 0 })
}

/* ---------- Gõ một dòng ---------- */

export type SavedLine = { kind: 'task'; id: string; parse: QuickParse } | { kind: 'capture'; id: string; line: LineKind }

async function liveLists(): Promise<TaskList[]> {
  return (await db.items.where('kind').equals('tasklist').toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as object), id: r.id }) as TaskList)
}

/** Lưu một dòng gõ: có ngày/giờ → việc, có liên kết → liên kết, còn lại → ghi chú */
export async function saveLine(input: string, force?: 'task' | 'note', source: CaptureSource = 'bar'): Promise<SavedLine | null> {
  const line = classifyLine(input, force)
  if (line.kind === 'empty') return null
  if (line.kind === 'task') {
    const p = line.parse
    const list = p.listName ? (await liveLists()).find((l) => normalize(l.name) === normalize(p.listName!)) : undefined
    const now = Date.now()
    const id = await putItem('task', {
      title: p.title,
      status: 'todo',
      priority: p.priority ?? 0,
      due: p.due ?? null,
      dueTime: p.dueTime ?? null,
      remind: null,
      tags: p.tags,
      listId: list?.id ?? null,
      pageId: null,
      repeat: p.repeat ?? null,
      minutes: p.minutes ?? null,
      order: now,
      createdAt: now,
    })
    return { kind: 'task', id, parse: p }
  }
  const id =
    line.kind === 'link'
      ? await addCapture({ type: 'link', text: line.text, url: line.url, source })
      : await addCapture({ type: 'note', text: line.text, source })
  return { kind: 'capture', id, line }
}

/** Ảnh của mục: trên máy, hoặc tải từ máy chủ (mục đồng bộ từ máy khác) */
export async function captureBlob(fileId: string): Promise<Blob | null> {
  return (await db.files.get(fileId))?.blob ?? (await fetchRemoteFile(fileId).catch(() => null))
}

/* ---------- Ảnh: lưu ngay, nhận dạng chữ sau ---------- */

/** Thu nhỏ ảnh lớn (ảnh chụp điện thoại 12 MP → ~2000 px) để đồng bộ nhẹ; nhận dạng chữ vẫn đủ nét */
async function shrink(file: Blob): Promise<Blob> {
  const MAX = 2200
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
    if (k === 1 && file.size < 1_500_000 && /^image\/(jpeg|png|webp)$/.test(file.type)) {
      bmp.close()
      return file
    }
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? file), type, 0.86))
  } catch {
    return file // định dạng lạ (HEIC trên trình duyệt không giải mã được) → giữ nguyên
  }
}

/** Lưu ảnh vào bảng files + tạo mục; trả id mục. Nhận dạng chữ chạy nền (runOcr). */
export async function addImage(file: Blob, opts: { text?: string; url?: string; source?: CaptureSource } = {}): Promise<string> {
  const blob = await shrink(file)
  const fileId = nanoid(12)
  const id = nanoid(12)
  const now = Date.now()
  // Một giao dịch: không bao giờ có mục trỏ tới ảnh chưa lưu (đóng app giữa chừng)
  await db.transaction('rw', db.files, db.items, async () => {
    await db.files.put({ id: fileId, name: 'ghi-nhanh', type: blob.type || 'image/jpeg', size: blob.size, blob, createdAt: now })
    await db.items.put({
      id,
      kind: 'capture',
      deleted: 0,
      data: strip({ id, type: 'image', text: opts.text ?? '', ...(opts.url ? { url: opts.url } : null), fileId, ocrState: 'pending', source: opts.source ?? 'camera', createdAt: now }),
    })
  })
  void runOcr(id)
  return id
}

/* Nhận dạng chữ trong ảnh bằng Tesseract.js (miễn phí, chạy trên máy; gói ngôn ngữ tải lần đầu rồi lưu sẵn).
 * Worker riêng của Ghi nhanh để không kéo src/ink/ocr.ts vào gói này; nghỉ 1 phút thì giải phóng. */
type TWorker = import('tesseract.js').Worker
let worker: Promise<TWorker> | null = null
let idle: number | undefined
const running = new Set<string>()

function getWorker() {
  clearTimeout(idle)
  worker ??= import('tesseract.js').then(({ createWorker }) => createWorker(['vie', 'eng'], 1, { logger: () => {} }))
  worker.catch(() => (worker = null))
  return worker
}
function releaseLater() {
  clearTimeout(idle)
  idle = window.setTimeout(async () => {
    const w = worker
    worker = null
    await (await w?.catch(() => null))?.terminate()
  }, 60_000)
}

/** Dọn chữ nhận dạng: bỏ ký tự rác, gộp dòng trống */
export const cleanOcr = (s: string) =>
  s
    .replace(/[|_~`^]+/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l, i, a) => l || (i > 0 && a[i - 1]))
    .join('\n')
    .trim()

export async function runOcr(id: string) {
  if (running.has(id)) return
  running.add(id)
  try {
    const c = await getCapture(id)
    if (!c?.fileId || c.ocrState === 'done') return
    const blob = await captureBlob(c.fileId)
    if (!blob) return
    const w = await getWorker()
    const { data } = await w.recognize(blob)
    await patchCapture(id, { ocr: cleanOcr(data.text), ocrState: 'done' })
  } catch (e) {
    console.warn('OCR', e)
    // Mất mạng lần đầu (chưa có gói ngôn ngữ) → để 'pending', mở Hộp thư lần sau thử lại
    if (navigator.onLine) await patchCapture(id, { ocrState: 'failed' })
  } finally {
    running.delete(id)
    releaseLater()
  }
}

/** Thử lại các ảnh chưa nhận dạng xong (đóng app giữa chừng, mất mạng) */
export async function retryPendingOcr() {
  const rows = (await db.items.where('kind').equals('capture').toArray()).filter((r) => !r.deleted && r.data.ocrState === 'pending')
  for (const r of rows) await runOcr(r.id)
}

/* ---------- Xử lý mục: thành việc, chèn vào trang/môn, tạo thẻ ---------- */

/** Thành việc (giữ ngày/giờ/nhãn nếu chữ có); trả id việc */
export async function captureToTaskItem(c: Capture, listId: string | null = null): Promise<string> {
  const id = await putItem('task', { ...captureToTask(c), listId, remind: null })
  await dropCapture(c.id)
  return id
}

const blobToDataUrl = (b: Blob, max = 1600) =>
  (async () => {
    const bmp = await createImageBitmap(b)
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const cv = document.createElement('canvas')
    cv.width = Math.round(bmp.width * k)
    cv.height = Math.round(bmp.height * k)
    cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height)
    bmp.close()
    return cv.toDataURL(b.type === 'image/png' ? 'image/png' : 'image/webp', 0.86)
  })()

/** Sửa nội dung trang văn bản — luôn đi qua tầng Yjs khi bật (docs/yjs.md §7) */
async function editDoc(pageId: string, fn: (doc: JSONContent) => JSONContent) {
  if (yjsEnabled()) {
    const ok = await (await loadYdoc()).updateDocJSON(pageId, fn)
    if (!ok) throw new Error('Không mở được trang.')
  } else {
    const cur = await db.contents.get(pageId)
    await db.contents.update(pageId, { doc: await validDoc(fn(structuredClone(cur?.doc ?? { type: 'doc', content: [] })), { pageId }) })
    notifyReplaced(pageId)
  }
  await db.pages.update(pageId, { updatedAt: Date.now() })
}

/** Chèn mục vào cuối một trang văn bản rồi bỏ khỏi Hộp thư */
export async function insertIntoPage(c: Capture, pageId: string) {
  const meta = await db.pages.get(pageId)
  if (!meta || meta.kind !== 'doc' || meta.trashed || meta.deleted) throw new Error('Chỉ chèn được vào trang văn bản.')
  let imageSrc: string | undefined
  if (c.type === 'image' && c.fileId) {
    const blob = await captureBlob(c.fileId)
    if (blob) imageSrc = await blobToDataUrl(blob)
  }
  const nodes = captureNodes(c, { imageSrc })
  await editDoc(pageId, (doc) => appendNodes(doc, nodes))
  if (c.type === 'audio' && c.memoId) {
    const m = await db.items.get(c.memoId)
    if (m && !m.deleted && !m.data.pageId) await db.items.update(c.memoId, { data: { ...m.data, pageId } })
  }
  await dropCapture(c.id)
}

const INBOX_PAGE = 'Ghi nhanh'

/** Trang "Ghi nhanh" trong thư mục môn (tạo nếu chưa có) */
export async function subjectInboxPage(folderId: string): Promise<string> {
  const found = await db.pages
    .where('parentId')
    .equals(folderId)
    .filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted && p.title === INBOX_PAGE)
    .first()
  if (found) return found.id
  return createPage('doc', folderId, { title: INBOX_PAGE, icon: '' })
}

export async function insertIntoSubject(c: Capture, folderId: string): Promise<string> {
  const pageId = await subjectInboxPage(folderId)
  await insertIntoPage(c, pageId)
  return pageId
}

const CARD_PAGE = 'Thẻ ghi nhanh'

/** Thêm một thẻ ghi nhớ vào trang (mặc định: trang "Thẻ ghi nhanh" ở gốc, hoặc trang Ghi nhanh của môn) */
export async function captureToCard(c: Capture, card: { front: string; back: string }, folderId: string | null): Promise<string> {
  let pageId: string
  if (folderId) pageId = await subjectInboxPage(folderId)
  else {
    const found = await db.pages.filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted && !p.parentId && p.title === CARD_PAGE).first()
    pageId = found?.id ?? (await createPage('doc', null, { title: CARD_PAGE, icon: '' }))
  }
  const { cardNode } = await import('@/review/deckImport')
  await editDoc(pageId, (doc) => appendNodes(doc, [cardNode(card.front.trim(), { mean: card.back.trim() })]))
  notifyCardsChanged()
  await dropCapture(c.id)
  return pageId
}

/* ---------- Ghi âm một chạm ---------- */

/** Bản ghi từ thanh Ghi nhanh mang nhãn này; mục Hộp thư có id cố định theo bản ghi → không tạo trùng */
export const VOICE_TAG = 'ghi-nhanh'
export const voiceCaptureId = (memoId: string) => `cap-${memoId}`

/** Bản ghi lưu xong → thành mục trong Hộp thư (một lần duy nhất, kể cả khi đã xử lý rồi) */
export async function captureFromMemo(memoId: string, title: string, createdAt = Date.now()) {
  const id = voiceCaptureId(memoId)
  if (await db.items.get(id)) return
  await addCapture({ id, type: 'audio', text: title, memoId, source: 'voice', createdAt })
}

/** Lưới an toàn: app đóng ngay sau khi bản ghi lưu, trước khi kịp tạo mục → tạo bù */
export async function reconcileVoice() {
  const since = Date.now() - 14 * 86_400_000
  const memos = (await db.items.where('kind').equals('memo').toArray()).filter(
    (r) => !r.deleted && !r.data.trashedAt && (r.data.createdAt as number) > since && (r.data.tags as string[] | undefined)?.includes(VOICE_TAG),
  )
  for (const m of memos) await captureFromMemo(m.id, (m.data.title as string) ?? '', m.data.createdAt as number)
}

export { captureTitle }
