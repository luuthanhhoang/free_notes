import type { JSONContent } from '@tiptap/react'
import { nanoid } from 'nanoid'
import { createPage, db, trashPage } from '@/db'
import { notifyCardsChanged } from '@/lib/flashcards'
import { ensureValidDoc } from '@/editor/validate'
import { MEDIA, isAudio, mimeOf, sortParentsFirst, type ImportPlan, type PlanMedia } from './model'

/* Ghi kế hoạch nhập vào kho — mọi trang đi qua `createPage` (đường chuẩn) để tầng Yjs tự tạo seed (docs/yjs.md §6–7).
 * Ảnh → data URL trong nút ảnh (thu nhỏ như khi dán ảnh); âm thanh → bảng files + bản ghi âm (items kind 'memo')
 * để khối âm thanh trong trang phát được và tệp được đồng bộ lên Storage. Huỷ giữa chừng → trang đã tạo vào thùng rác. */

export interface WriteOpts {
  parentId?: string | null
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

export interface WriteResult {
  /** trang ở gốc của bản nhập (mở sau khi xong) */
  rootIds: string[]
  created: number
  cancelled: boolean
  /** số chỗ không hợp lệ đã sửa trong nội dung trang (0 = không phải sửa gì) */
  repaired: number
  /** số trang có chỗ phải sửa */
  repairedPages: number
}

const MAX_IMG = 1600

async function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })
}

/** Ảnh lớn → thu nhỏ, nén webp (như khi dán ảnh vào trang); ảnh động/SVG giữ nguyên */
async function imageSrc(m: PlanMedia): Promise<string> {
  const type = mimeOf(m.name)
  const blob = new Blob([m.data as BlobPart], { type })
  if (/gif|svg/.test(type) || typeof createImageBitmap !== 'function') return toDataUrl(blob)
  try {
    const bmp = await createImageBitmap(blob)
    const k = Math.min(1, MAX_IMG / Math.max(bmp.width, bmp.height))
    if (k === 1 && blob.size < 400_000) {
      bmp.close()
      return toDataUrl(blob)
    }
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    return c.toDataURL(type === 'image/png' ? 'image/png' : 'image/webp', 0.86)
  } catch {
    return toDataUrl(blob)
  }
}

function audioDuration(blob: Blob): Promise<number> {
  return new Promise((res) => {
    if (typeof Audio === 'undefined') return res(0)
    const url = URL.createObjectURL(blob)
    const a = new Audio()
    const done = (v: number) => {
      URL.revokeObjectURL(url)
      res(Number.isFinite(v) ? Math.round(v * 1000) : 0)
    }
    const t = setTimeout(() => done(0), 800)
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      clearTimeout(t)
      done(a.duration)
    }
    a.onerror = () => {
      clearTimeout(t)
      done(0)
    }
    a.src = url
  })
}

export async function writePlan(plan: ImportPlan, opts: WriteOpts = {}): Promise<WriteResult> {
  const pages = sortParentsFirst(plan.pages)
  const ids = new Set(pages.map((p) => p.id))
  const total = pages.length
  const base = Date.now()
  const created: string[] = []
  const imgCache = new Map<string, Promise<string>>()
  const memoCache = new Map<string, Promise<string>>()

  const memoFor = (key: string, pageId: string, pageTitle: string) => {
    let p = memoCache.get(key)
    if (!p) {
      const m = plan.media[key]
      p = (async () => {
        const blob = new Blob([m.data as BlobPart], { type: mimeOf(m.name) })
        const fileId = nanoid(12)
        const memoId = nanoid(10)
        const now = Date.now()
        await db.files.add({ id: fileId, name: m.name, type: blob.type, size: blob.size, blob, createdAt: now })
        const { putMemo } = await import('@/audio/memos')
        await putMemo({ id: memoId, title: `${pageTitle} · ${m.name.replace(/\.[^.]+$/, '')}`, fileId, createdAt: now, duration: await audioDuration(blob), tags: [plan.source], pageId })
        return memoId
      })()
      memoCache.set(key, p)
    }
    return p
  }

  const resolveMedia = async (doc: JSONContent, pageId: string, pageTitle: string): Promise<JSONContent> => {
    const walk = async (n: JSONContent): Promise<JSONContent | null> => {
      if (n.type === 'image' && typeof n.attrs?.src === 'string' && n.attrs.src.startsWith(MEDIA)) {
        const key = n.attrs.src.slice(MEDIA.length)
        const m = plan.media[key]
        if (!m) return null
        if (isAudio(m.name)) return { type: 'audioBlock', attrs: { memoId: await memoFor(key, pageId, pageTitle) } }
        if (!imgCache.has(key)) imgCache.set(key, imageSrc(m))
        return { ...n, attrs: { ...n.attrs, src: await imgCache.get(key)! } }
      }
      if (n.type === 'audioBlock' && typeof n.attrs?.memoId === 'string' && n.attrs.memoId.startsWith(MEDIA)) {
        const key = n.attrs.memoId.slice(MEDIA.length)
        return plan.media[key] ? { ...n, attrs: { memoId: await memoFor(key, pageId, pageTitle) } } : null
      }
      if (!n.content) return n
      const kids: JSONContent[] = []
      for (const c of n.content) {
        const r = await walk(c)
        if (r) kids.push(r)
      }
      return { ...n, content: kids }
    }
    return (await walk(doc)) ?? doc
  }

  let cancelled = false
  let repaired = 0
  let repairedPages = 0
  try {
    for (let i = 0; i < pages.length; i++) {
      if (opts.signal?.aborted) {
        cancelled = true
        break
      }
      const p = pages[i]
      const parentId = p.parentId && ids.has(p.parentId) ? p.parentId : (opts.parentId ?? null)
      let doc = p.kind === 'doc' && p.doc ? await resolveMedia(p.doc, p.id, p.title) : undefined
      if (doc) {
        // Kiểm lược đồ ở đây để gộp số chỗ đã sửa vào một thông báo cuối bản nhập (createPage kiểm lại, nhanh vì đã hợp lệ)
        const v = await ensureValidDoc(doc, { pageId: p.id, where: 'khi nhập', notify: false })
        doc = v.doc
        if (v.fixed) {
          repaired += v.fixed
          repairedPages++
        }
      }
      await createPage(p.kind, parentId, { id: p.id, title: p.title, icon: p.icon, doc, order: base + i })
      created.push(p.id)
      opts.onProgress?.(i + 1, total)
    }
  } finally {
    if (plan.source === 'anki' && created.length) notifyCardsChanged()
  }
  const rootIds = pages.filter((p) => !p.parentId || !ids.has(p.parentId)).map((p) => p.id).filter((id) => created.includes(id))
  if (cancelled) for (const id of rootIds) await trashPage(id)
  return { rootIds, created: created.length, cancelled, repaired, repairedPages }
}
