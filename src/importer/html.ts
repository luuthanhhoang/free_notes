import type { JSONContent } from '@tiptap/react'
import { audioNode, imageNode, para, txt } from './model'

/* HTML của trường Anki → khối TipTap. Tự phân tích (không cần DOM) để chạy được trong worker.
 * Giữ: đậm, nghiêng, gạch chân, gạch ngang, mã, liên kết, xuống dòng, đoạn, danh sách (thành “• ”), <small> (chữ xám),
 * ảnh <img> và âm thanh [sound:…] (thành khối riêng, tệp trỏ qua `media`). Bỏ: màu, cỡ chữ, style, script. */

export interface HtmlResult {
  blocks: JSONContent[]
  /** tên tệp ảnh / âm thanh được dùng (theo thứ tự) */
  images: string[]
  sounds: string[]
}

const ENT: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', times: '×', divide: '÷', deg: '°', copy: '©', reg: '®', trade: '™', euro: '€', bull: '•' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENT[e.toLowerCase()] ?? m
  })
}

const BLOCK = new Set(['div', 'p', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'table', 'pre', 'section', 'article', 'hr', 'dt', 'dd'])
const MARK: Record<string, string> = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline', s: 'strike', strike: 'strike', del: 'strike', code: 'code', kbd: 'code', mark: 'highlight' }
/** <small>: Anki hay dùng cho nhãn phụ / ghi chú → chữ màu xám của trình soạn (tự đổi theo sáng/tối) */
const SMALL = { type: 'textStyle', attrs: { color: 'var(--tc-gray)' } }
const SKIP = new Set(['style', 'script', 'head', 'title'])

const attr = (attrs: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : ''
}

/** Tên tệp trong src (Anki lưu tên tệp thô, đôi khi đã mã hoá %20) */
const fileName = (src: string) => {
  try {
    return decodeURIComponent(src)
  } catch {
    return src
  }
}

export function htmlToBlocks(html: string): HtmlResult {
  const blocks: JSONContent[] = []
  const images: string[] = []
  const sounds: string[] = []
  let inline: JSONContent[] = []
  const marks = new Map<string, number>()
  let link: string | null = null
  let skip = 0

  const curMarks = (): JSONContent['marks'] => {
    const out: NonNullable<JSONContent['marks']> = []
    for (const [m, n] of marks) if (n > 0) out.push(m === 'small' ? SMALL : { type: m })
    if (link) out.push({ type: 'link', attrs: { href: link } })
    // định dạng mã loại trừ mọi định dạng khác trong trình soạn (<pre><b>…</b></pre>)
    return out.some((m) => m.type === 'code') ? out.filter((m) => m.type === 'code') : out
  }
  const pushText = (t: string) => {
    if (!t) return
    const ms = curMarks()
    const last = inline[inline.length - 1]
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(ms ?? [])) last.text += t
    else inline.push(txt(t, ms))
  }
  const flush = () => {
    // gộp khoảng trắng như trình duyệt
    const cleaned: JSONContent[] = []
    for (const n of inline) {
      if (n.type !== 'text') {
        cleaned.push(n)
        continue
      }
      const t = n.text!.replace(/[ \t\r\n]+/g, ' ')
      cleaned.push({ ...n, text: t })
    }
    while (cleaned[0]?.type === 'text' && !cleaned[0].text!.trim()) cleaned.shift()
    while (cleaned.length && cleaned[cleaned.length - 1].type === 'hardBreak') cleaned.pop()
    if (cleaned[0]?.type === 'text') cleaned[0] = { ...cleaned[0], text: cleaned[0].text!.replace(/^ +/, '') }
    const li = cleaned.length - 1
    if (cleaned[li]?.type === 'text') cleaned[li] = { ...cleaned[li], text: cleaned[li].text!.replace(/ +$/, '') }
    const final = cleaned.filter((n) => n.type !== 'text' || n.text)
    if (final.length) blocks.push(para(final))
    inline = []
  }

  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|\[sound:([^\]]+)\]|([^<[]+|\[)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const [whole, close, tagRaw, attrs, sound, text] = m
    if (whole.startsWith('<!--')) continue
    if (sound !== undefined) {
      if (skip) continue
      flush()
      const name = fileName(sound.trim())
      sounds.push(name)
      blocks.push(audioNode(name))
      continue
    }
    if (text !== undefined) {
      if (!skip) pushText(decodeEntities(text))
      continue
    }
    const tag = tagRaw.toLowerCase()
    if (SKIP.has(tag)) {
      if (close) skip = Math.max(0, skip - 1)
      else if (!/\/\s*$/.test(attrs)) skip++
      continue
    }
    if (skip) continue
    if (tag === 'br') {
      inline.push({ type: 'hardBreak' })
      continue
    }
    if (tag === 'img') {
      const src = attr(attrs, 'src')
      if (src && !/^(data|https?):/i.test(src)) {
        flush()
        const name = fileName(src)
        images.push(name)
        blocks.push(imageNode(name, attr(attrs, 'alt')))
      }
      continue
    }
    if (tag === 'a') {
      if (close) link = null
      else {
        const href = attr(attrs, 'href')
        link = /^(https?:|mailto:)/i.test(href) ? href : null
      }
      continue
    }
    if (MARK[tag] || tag === 'small') {
      const k = MARK[tag] ?? 'small'
      marks.set(k, Math.max(0, (marks.get(k) ?? 0) + (close ? -1 : 1)))
      continue
    }
    if (tag === 'td' || tag === 'th') {
      if (close) pushText(' ')
      continue
    }
    if (BLOCK.has(tag)) {
      flush()
      if (tag === 'li' && !close) pushText('• ')
    }
  }
  flush()
  return { blocks, images, sounds }
}

/** Mặt trước của thẻ là tiêu đề khối thu gọn: lược đồ chỉ cho chữ (text*), không có xuống dòng
 *  → các dòng / đoạn nối bằng “ · ”; ảnh / âm thanh tách ra để đặt ở mặt sau */
export function toInline(blocks: JSONContent[]): { inline: JSONContent[]; media: JSONContent[] } {
  const inline: JSONContent[] = []
  const media: JSONContent[] = []
  let gap = false
  const push = (n: JSONContent) => {
    if (n.type === 'hardBreak') return void (gap = inline.length > 0)
    if (n.type !== 'text' || !n.text) return
    if (gap) {
      const last = inline[inline.length - 1]
      if (last) inline[inline.length - 1] = { ...last, text: last.text!.replace(/\s+$/, '') }
      inline.push(txt(' · '))
      n = { ...n, text: n.text.replace(/^\s+/, '') }
      gap = false
    }
    inline.push(n)
  }
  for (const b of blocks) {
    if (b.type !== 'paragraph') {
      media.push(b)
      continue
    }
    if (inline.length && b.content?.length) gap = true
    for (const n of b.content ?? []) push(n)
  }
  return { inline: inline.filter((n) => n.text), media }
}

/** Chữ thuần (để đếm, đặt tên) */
export const htmlText = (html: string) =>
  decodeEntities(html.replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\[sound:[^\]]+\]/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
