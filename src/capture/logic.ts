import type { JSONContent } from '@tiptap/react'
import { parseQuick, type QuickParse, type Task } from '@/lib/planner'

/* Ghi nhanh — phần logic thuần (không đụng Dexie/DOM), có test ở logic.test.ts.
 * Một "mục ghi nhanh" (kind 'capture' trong bảng items) là thứ chưa được xử lý: ghi chú, liên kết, ảnh, ghi âm.
 * Dòng gõ có ngày/giờ thì thành việc luôn (kind 'task'), không qua mục ghi nhanh. */

export type CaptureType = 'note' | 'link' | 'image' | 'audio'
export type CaptureSource = 'bar' | 'paste' | 'camera' | 'share' | 'voice'

export interface Capture {
  id: string
  type: CaptureType
  /** chữ người dùng gõ / chú thích ảnh / tên bản ghi */
  text: string
  /** liên kết (type 'link', hoặc liên kết đi kèm ảnh/chữ được chia sẻ) */
  url?: string
  /** ảnh trong bảng files */
  fileId?: string
  /** bản ghi âm (items kind 'memo') */
  memoId?: string
  /** chữ nhận dạng từ ảnh */
  ocr?: string
  /** pending = chưa nhận dạng xong (mất mạng, đóng app giữa chừng) → thử lại khi mở Hộp thư */
  ocrState?: 'pending' | 'done' | 'failed'
  source?: CaptureSource
  createdAt: number
}

/* ---------- Phân loại dòng gõ ---------- */

export type LineKind =
  | { kind: 'empty' }
  | { kind: 'task'; parse: QuickParse }
  | { kind: 'link'; url: string; text: string }
  | { kind: 'note'; text: string }

const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]}])/i

/** Bỏ liên kết khỏi chữ, dọn khoảng trắng và dấu câu sót lại ở hai đầu */
const without = (s: string, url: string | RegExp) =>
  s
    .replace(url, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?–—-]+|[\s.,;:–—-]+$/g, '')
    .replace(/\(\s*\)/g, '')
    .trim()

/** Liên kết đầu tiên trong chữ (thêm https:// cho "www.…") */
export function extractUrl(s: string): string | null {
  const m = s.match(URL_RE)
  if (!m) return null
  return /^www\./i.test(m[1]) ? `https://${m[1]}` : m[1]
}

/**
 * Hiểu một dòng gõ nhanh:
 *  - có liên kết → liên kết (chữ còn lại làm chú thích)
 *  - có ngày, giờ hoặc lặp lại (parseQuick) → việc
 *  - còn lại → ghi chú
 * `force` = người dùng tự chọn loại (chạm vào nhãn xem trước).
 */
export function classifyLine(input: string, force?: 'task' | 'note'): LineKind {
  const s = input.trim()
  if (!s) return { kind: 'empty' }
  const url = force === 'task' ? null : extractUrl(s)
  if (url && force !== 'note') {
    return { kind: 'link', url, text: without(s, URL_RE) }
  }
  if (force === 'note') return { kind: 'note', text: s }
  const parse = parseQuick(s)
  const dated = !!(parse.due || parse.dueTime || parse.repeat)
  // Cả dòng chỉ là ngày giờ ("mai 9h") → tiêu đề rỗng: vẫn là ghi chú, không tạo việc không tên
  if (force === 'task' || (dated && parse.title)) return { kind: 'task', parse: parse.title ? parse : { ...parse, title: s } }
  return { kind: 'note', text: s }
}

/* ---------- Dữ liệu chia sẻ từ app khác (Web Share Target) ---------- */

export interface SharedIn {
  title?: string | null
  text?: string | null
  url?: string | null
  files?: number
}

/** Chuẩn hoá dữ liệu chia sẻ: Android hay nhét liên kết vào `text`, iOS/Chrome đôi khi trùng tiêu đề với chữ */
export function fromShare(p: SharedIn): Pick<Capture, 'type' | 'text' | 'url'> | null {
  const title = (p.title ?? '').trim()
  let text = (p.text ?? '').trim()
  let url = (p.url ?? '').trim() || null
  if (!url) {
    const u = extractUrl(text)
    if (u) {
      url = u
      text = without(text, URL_RE)
    }
  } else if (text.includes(url)) text = without(text, url)
  const parts = [title, text].filter(Boolean)
  if (parts.length === 2 && (parts[0] === parts[1] || parts[1].startsWith(parts[0]))) parts.shift()
  const body = parts.join('\n')
  if (!body && !url) return null
  return url ? { type: 'link', text: body, url } : { type: 'note', text: body }
}

/* ---------- Hiển thị ---------- */

/** Tên miền gọn để hiện thay cho cả liên kết */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Dòng tiêu đề của một mục */
export function captureTitle(c: Pick<Capture, 'type' | 'text' | 'url' | 'ocr'>): string {
  const first = (s?: string) => (s ?? '').split('\n').map((x) => x.trim()).find(Boolean) ?? ''
  if (c.type === 'link') return first(c.text) || (c.url ? hostOf(c.url) : 'Liên kết')
  if (c.type === 'image') return first(c.text) || first(c.ocr) || 'Ảnh chụp'
  if (c.type === 'audio') return first(c.text) || 'Ghi âm'
  return first(c.text) || 'Ghi chú'
}

/** Chữ đầy đủ của mục (chú thích + chữ trong ảnh) — dùng để chép, tìm, tạo thẻ */
export function captureText(c: Pick<Capture, 'text' | 'url' | 'ocr'>): string {
  return [c.text?.trim(), c.ocr?.trim(), c.url].filter(Boolean).join('\n')
}

/* ---------- Xử lý một mục ---------- */

/** Mục → việc (tiêu đề hiểu lại bằng parseQuick để giữ ngày/giờ/nhãn nếu có) */
export function captureToTask(c: Capture, now = Date.now()): Omit<Task, 'id'> {
  const head = captureTitle(c)
  const p = parseQuick(head)
  const rest = [c.text.split('\n').slice(1).join('\n').trim(), c.type === 'image' ? c.ocr?.trim() : '', c.url].filter(Boolean)
  return {
    title: p.title || head,
    status: 'todo',
    priority: p.priority ?? 0,
    due: p.due ?? null,
    dueTime: p.dueTime ?? null,
    tags: p.tags.length ? p.tags : undefined,
    notes: rest.length ? rest.join('\n') : undefined,
    order: now,
    createdAt: now,
    ...(p.repeat ? { repeat: p.repeat } : null),
    ...(p.minutes ? { minutes: p.minutes } : null),
  }
}

/** Thẻ ghi nhớ gợi ý: dòng đầu làm mặt trước, phần còn lại làm mặt sau */
export function cardDraft(c: Capture): { front: string; back: string } {
  const all = captureText({ text: c.text, ocr: c.ocr }).split('\n').map((s) => s.trim()).filter(Boolean)
  // "từ — nghĩa", "từ: nghĩa", "từ = nghĩa" trên một dòng
  if (all.length === 1) {
    const m = all[0].match(/^(.{1,80}?)\s*(?:—|–|-|:|=)\s+(.+)$/)
    if (m) return { front: m[1].trim(), back: m[2].trim() }
  }
  return { front: all[0] ?? '', back: [...all.slice(1), c.url].filter(Boolean).join('\n') }
}

const txt = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : null) })
const para = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(content.length ? { content } : null) })
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean)

/** Khối chèn vào trang văn bản. `imageSrc` = ảnh đã đổi sang data URL (trang văn bản lưu ảnh ngay trong nội dung). */
export function captureNodes(c: Capture, opts: { imageSrc?: string; memoTitle?: string } = {}): JSONContent[] {
  const out: JSONContent[] = []
  if (c.type === 'audio' && c.memoId) {
    out.push({ type: 'audioBlock', attrs: { memoId: c.memoId } })
    for (const l of lines(c.text)) out.push(para(txt(l)))
    return out
  }
  if (c.type === 'image' && opts.imageSrc) out.push({ type: 'image', attrs: { src: opts.imageSrc, alt: captureTitle(c) } })
  for (const l of lines(c.text)) out.push(para(txt(l)))
  if (c.url) out.push(para(txt(c.url, [{ type: 'link', attrs: { href: c.url } }])))
  if (c.type === 'image' && c.ocr?.trim()) {
    // Chữ nhận dạng nằm trong một khối trích dẫn để phân biệt với chữ tự gõ
    out.push({ type: 'blockquote', content: lines(c.ocr).map((l) => para(txt(l))) })
  }
  return out
}

/** Thêm khối vào cuối trang (trước đoạn trống cuối nếu có) — không sửa `doc` gốc */
export function appendNodes(doc: JSONContent | null | undefined, nodes: JSONContent[], heading?: string): JSONContent {
  const content = [...(doc?.content ?? [])]
  const last = content[content.length - 1]
  const at = last?.type === 'paragraph' && !last.content?.length ? content.length - 1 : content.length
  const add = heading ? [{ type: 'heading', attrs: { level: 3 }, content: [txt(heading)] }, ...nodes] : nodes
  content.splice(at, 0, ...add)
  if (content[content.length - 1]?.type !== 'paragraph') content.push(para())
  return { ...(doc ?? {}), type: 'doc', content }
}

/** Nhãn giờ ghi ngắn gọn: "14:05" hôm nay, "Hôm qua", "T3 8/12" */
export function capturedLabel(at: number, now = Date.now()): string {
  const d = new Date(at)
  const n = new Date(now)
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (sameDay(d, n)) return hm
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (sameDay(d, y)) return `Hôm qua ${hm}`
  const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][d.getDay()]
  return `${wd} ${d.getDate()}/${d.getMonth() + 1}${d.getFullYear() !== n.getFullYear() ? '/' + d.getFullYear() : ''}`
}
