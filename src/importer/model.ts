import type { JSONContent } from '@tiptap/react'
import { nanoid } from 'nanoid'
import type { PageKind } from '@/db'

/* Kế hoạch nhập: kết quả phân tích tệp của app khác, chưa ghi gì vào kho.
 * Trang được cấp sẵn id thật (để liên kết/nhắc trang trỏ đúng) và xếp cha trước con.
 * Ảnh/âm thanh nằm riêng trong `media`; trong nội dung trang chỉ là chỗ giữ `MEDIA + key`. */

export type ImportSource = 'anki' | 'notion' | 'markdown'

export interface PlanPage {
  id: string
  parentId: string | null
  kind: PageKind
  title: string
  icon?: string
  doc?: JSONContent
  /** số thẻ ghi nhớ trong trang (xem trước) */
  cards?: number
}

export interface PlanMedia {
  name: string
  data: Uint8Array
}

export interface ImportPlan {
  source: ImportSource
  /** tên gợi ý cho trang gốc / thông báo */
  title: string
  pages: PlanPage[]
  media: Record<string, PlanMedia>
  stats: {
    pages: number
    /** Anki: ghi chú (note) và lượt ôn (card) */
    notes?: number
    cards?: number
    /** thẻ đã có lịch ôn (đã học) */
    scheduled?: number
    images: number
    audio: number
    tables?: number
    links?: number
  }
  warnings: string[]
}

/** Chỗ giữ tệp trong nội dung (ảnh: attrs.src, âm thanh: attrs.memoId) — trình ghi thay bằng dữ liệu thật */
export const MEDIA = 'muc-media:'

export const newId = () => nanoid(10)

const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|avif|heic)$/i
const AUD = /\.(mp3|m4a|aac|wav|ogg|oga|opus|webm|flac)$/i
export const isImage = (name: string) => IMG.test(name)
export const isAudio = (name: string) => AUD.test(name)

export function mimeOf(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    avif: 'image/avif',
    heic: 'image/heic',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    webm: 'audio/webm',
    flac: 'audio/flac',
  }
  return map[ext] ?? 'application/octet-stream'
}

/* ---------- Dựng nút ---------- */

export const txt = (t: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: t, ...(marks?.length ? { marks } : {}) })
export const para = (content?: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(content?.length ? { content } : {}) })
export const imageNode = (key: string, alt = ''): JSONContent => ({ type: 'image', attrs: { src: MEDIA + key, alt: alt || null } })
export const audioNode = (key: string): JSONContent => ({ type: 'audioBlock', attrs: { memoId: MEDIA + key } })
export const mention = (pageId: string, label: string): JSONContent => ({ type: 'pageMention', attrs: { pageId, label } })

/** Bảng TipTap từ các dòng (dòng đầu là tiêu đề cột) */
export function tableNode(rows: (string | JSONContent[])[][]): JSONContent {
  const width = Math.max(1, ...rows.map((r) => r.length))
  return {
    type: 'table',
    content: rows.map((r, i) => ({
      type: 'tableRow',
      content: Array.from({ length: width }, (_, j) => {
        const v = r[j] ?? ''
        const inline = typeof v === 'string' ? (v ? [txt(v)] : []) : v
        return { type: i === 0 ? 'tableHeader' : 'tableCell', content: [para(inline)] }
      }),
    })),
  }
}

/** Cha luôn đứng trước con (thứ tự ghi) */
export function sortParentsFirst(pages: PlanPage[]): PlanPage[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const out: PlanPage[] = []
  const done = new Set<string>()
  const visit = (p: PlanPage, guard = 0) => {
    if (done.has(p.id) || guard > 200) return
    const parent = p.parentId ? byId.get(p.parentId) : undefined
    if (parent) visit(parent, guard + 1)
    if (done.has(p.id)) return
    done.add(p.id)
    out.push(p)
  }
  pages.forEach((p) => visit(p))
  return out
}

/** Đếm nút theo kiểu trong mọi trang */
export function countNodes(pages: PlanPage[], type: string): number {
  let n = 0
  const walk = (x: JSONContent) => {
    if (x.type === type) n++
    x.content?.forEach(walk)
  }
  pages.forEach((p) => p.doc && walk(p.doc))
  return n
}
