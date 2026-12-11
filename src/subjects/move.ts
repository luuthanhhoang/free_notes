import { nanoid } from 'nanoid'
import { collectDescendants, createPage, db, trashPage, type PageMeta } from '@/db'
import { pageTitle, toast } from '@/lib/app'

/* Đưa thứ vào môn: chuyển trang có sẵn vào thư mục môn, hoặc nhập tệp từ máy (PDF, Markdown, ảnh, âm thanh).
 * Mọi thao tác đều có Hoàn tác. */

/** MIME riêng khi kéo một trang trong Mực (kèm text/plain = id để tương thích chỗ cũ) */
export const PAGE_MIME = 'application/x-muc-page'

export type FileKind = 'pdf' | 'markdown' | 'image' | 'audio' | null

/** Loại tệp nhập được vào môn (thuần, để test) */
export function fileKind(f: { name: string; type: string }): FileKind {
  const n = f.name.toLowerCase()
  if (f.type === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (f.type === 'text/markdown' || /\.(md|markdown)$/.test(n)) return 'markdown'
  if (f.type.startsWith('image/')) return 'image'
  if (f.type.startsWith('audio/') || /\.(m4a|mp3|wav|ogg|oga|webm|aac|flac)$/.test(n)) return 'audio'
  return null
}

/** Trang chuyển được vào thư mục: không phải chính nó, không phải cha của nó, chưa nằm thẳng trong đó */
export function canMoveInto(pageId: string, folderId: string, pages: Pick<PageMeta, 'id' | 'parentId' | 'deleted'>[]): boolean {
  if (pageId === folderId) return false
  const me = pages.find((p) => p.id === pageId)
  if (!me || me.deleted) return false
  if (me.parentId === folderId) return false
  return !collectDescendants(pageId, pages as PageMeta[]).includes(folderId)
}

/** Đọc id trang đang được kéo (nếu là kéo trang trong Mực) */
export function draggedPageId(dt: DataTransfer | null): string | null {
  if (!dt) return null
  return dt.getData(PAGE_MIME) || null
}
export const isPageDrag = (dt: DataTransfer | null) => !!dt && [...dt.types].includes(PAGE_MIME)
export const isFileDrag = (dt: DataTransfer | null) => !!dt && [...dt.types].includes('Files')

/** Chuyển trang vào thư mục môn, có Hoàn tác */
export async function moveIntoSubject(pageId: string, folderId: string): Promise<boolean> {
  const pages = await db.pages.toArray()
  const me = pages.find((p) => p.id === pageId)
  const folder = pages.find((p) => p.id === folderId)
  if (!me || !folder) return false
  if (me.parentId === folderId) {
    toast(`“${pageTitle(me)}” đã ở trong không gian ${pageTitle(folder)}.`)
    return false
  }
  if (!canMoveInto(pageId, folderId, pages)) {
    toast('Không chuyển một thư mục vào bên trong chính nó được.')
    return false
  }
  const before = { parentId: me.parentId, order: me.order }
  await db.pages.update(pageId, { parentId: folderId, order: Date.now() })
  toast(`Đã chuyển “${pageTitle(me)}” vào không gian ${pageTitle(folder)}.`, { label: 'Hoàn tác', run: () => void db.pages.update(pageId, before) })
  return true
}

const baseName = (n: string) => n.replace(/\.[^.]+$/, '').trim()

function audioDuration(file: File): Promise<number> {
  return new Promise((res) => {
    const a = document.createElement('audio')
    const url = URL.createObjectURL(file)
    const done = (ms: number) => {
      URL.revokeObjectURL(url)
      res(ms)
    }
    a.preload = 'metadata'
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : 0)
    a.onerror = () => done(0)
    a.src = url
    setTimeout(() => done(0), 5000)
  })
}

/** Nhập tệp vào thư mục môn bằng các đường nhập có sẵn; trả về số tệp đã nhập */
export async function importIntoSubject(files: File[], folderId: string): Promise<number> {
  const pagesMade: string[] = []
  const memosMade: string[] = []
  let skipped = 0
  for (const f of files) {
    const kind = fileKind(f)
    try {
      if (kind === 'pdf') {
        const { importPdf } = await import('@/ink/pdf')
        pagesMade.push(await importPdf(f, folderId))
      } else if (kind === 'markdown') {
        const { importMarkdownFile } = await import('@/editor/markdown')
        pagesMade.push(await importMarkdownFile(f, folderId))
      } else if (kind === 'image') {
        const { imageToDataUrl } = await import('@/editor/commands')
        const src = await imageToDataUrl(f)
        pagesMade.push(await createPage('doc', folderId, { title: baseName(f.name), doc: { type: 'doc', content: [{ type: 'image', attrs: { src } }, { type: 'paragraph' }] } }))
      } else if (kind === 'audio') {
        const { putMemo, newMemoId } = await import('@/audio/memos')
        const fileId = nanoid(12)
        const now = Date.now()
        await db.files.add({ id: fileId, name: f.name, type: f.type || 'audio/mp4', size: f.size, blob: f, createdAt: now })
        const id = newMemoId()
        await putMemo({ id, title: baseName(f.name) || 'Bản ghi', fileId, createdAt: now, duration: await audioDuration(f), pageId: folderId })
        memosMade.push(id)
      } else skipped++
    } catch (err) {
      console.error(err)
      skipped++
    }
  }
  const n = pagesMade.length + memosMade.length
  const folder = await db.pages.get(folderId)
  if (n) {
    toast(`Đã nhập ${n} tệp vào không gian ${pageTitle(folder)}${skipped ? `, bỏ qua ${skipped} tệp không hỗ trợ` : ''}.`, {
      label: 'Hoàn tác',
      run: async () => {
        for (const id of pagesMade) await trashPage(id)
        if (memosMade.length) {
          const { trashMemo } = await import('@/audio/memos')
          for (const id of memosMade) await trashMemo(id)
        }
      },
    })
  } else if (skipped) toast('Chỉ nhập được PDF, Markdown, ảnh và tệp âm thanh.')
  return n
}

/** Đọc mọi thứ được thả lên một môn: trang trong Mực (giữ ⌥/Alt → liên kết thay vì chuyển) hoặc tệp từ máy */
export async function dropOnSubject(dt: DataTransfer, folderId: string, link = false) {
  const id = draggedPageId(dt)
  if (id && link) return void (await import('@/links/store')).linkDeck(folderId, id)
  if (id) return void (await moveIntoSubject(id, folderId))
  const files = [...dt.files]
  if (files.length) await importIntoSubject(files, folderId)
}
