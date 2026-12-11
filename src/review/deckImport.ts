import type { JSONContent } from '@tiptap/react'
import { createPage } from '@/db'
import { collectCards, newCard, notifyCardsChanged, type CardKind } from '@/lib/flashcards'
import { htmlText, htmlToBlocks, toInline } from '@/importer/html'
import { MEDIA } from '@/importer/model'

/* Nhập / xuất bộ thẻ: tệp CSV, TSV, JSON → một trang thẻ ghi nhớ (tự vào lịch Ôn tập),
 * và ngược lại xuất thẻ của một trang ra CSV để mang sang nơi khác. */

export interface DeckItem {
  front: string
  back: string
  ex?: string
  /** collocation / idiom / phrasal verb… */
  tag?: string
  /** mặt trước / sau là HTML (tệp xuất từ Anki): dựng thành chữ định dạng thay vì chữ thuần */
  html?: true
  /** các trường còn lại của ghi chú Anki (HTML) → thêm vào mặt sau */
  more?: string[]
  /** nhãn ôn tập (cột tags của Anki) */
  tags?: string[]
  kind?: CardKind
}
export interface ParsedDeck {
  title: string
  cards: DeckItem[]
  /** ảnh / âm thanh được nhắc trong thẻ nhưng tệp văn bản không chứa tệp đó */
  missingMedia?: number
}

/* ---------- Dựng khối thẻ ---------- */

const text = (t: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
const para = (...c: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(c.length ? { content: c } : {}) })

/** Một thẻ ghi nhớ (khối thu gọn có `card`) */
export function cardNode(front: string, back: { mean: string; ipa?: string; ex?: string; tag?: string; pos?: string }): JSONContent {
  const body: JSONContent[] = []
  const head: JSONContent[] = []
  if (back.ipa) head.push(text(back.ipa + '  ', [{ type: 'code' }]))
  if (back.pos) head.push(text(back.pos + ' · ', [{ type: 'italic' }]))
  head.push(text(back.mean))
  body.push(para(...head))
  if (back.ex) body.push(para(text('“' + back.ex + '”', [{ type: 'italic' }])))
  return {
    type: 'details',
    attrs: { open: false, card: newCard() },
    content: [
      { type: 'detailsSummary', content: [text(front, [{ type: 'bold' }]), ...(back.tag ? [text('  ' + back.tag, [{ type: 'highlight' }])] : [])] },
      { type: 'detailsContent', content: body },
    ],
  }
}

/** Thẻ từ HTML (Anki): mặt trước một dòng có định dạng, mặt sau là các đoạn; ảnh / âm thanh không có tệp thì bỏ */
export function htmlCardNode(c: DeckItem): JSONContent {
  const keep = (n: JSONContent) => !String(n.attrs?.src ?? n.attrs?.memoId ?? '').startsWith(MEDIA)
  const { inline } = toInline(htmlToBlocks(c.front).blocks.filter(keep))
  const back = [c.back, ...(c.more ?? [])].flatMap((f) => htmlToBlocks(f).blocks.filter(keep))
  const card = newCard()
  if (c.kind && c.kind !== 'basic') card.kind = c.kind
  if (c.tags?.length) card.tags = c.tags
  return {
    type: 'details',
    attrs: { open: false, card },
    content: [
      { type: 'detailsSummary', content: inline.length ? inline : [text(htmlText(c.front) || '(trống)')] },
      { type: 'detailsContent', content: back.length ? back : [para()] },
    ],
  }
}

/** Tạo trang bộ thẻ; trả về id trang */
export async function importDeck(d: ParsedDeck & { icon?: string; description?: string }, parentId: string | null = null): Promise<string> {
  const id = await createPage('doc', parentId, {
    title: d.title,
    icon: d.icon ?? '🗂️',
    doc: {
      type: 'doc',
      content: [
        ...(d.description ? [para(text(d.description, [{ type: 'italic' }]))] : []),
        ...d.cards.map((c) => (c.html ? htmlCardNode(c) : cardNode(c.front, { mean: c.back, ex: c.ex, tag: c.tag }))),
        para(),
      ],
    },
    validate: { where: 'khi nhập bộ thẻ' },
  })
  notifyCardsChanged()
  return id
}

/** Bộ thẻ trống trong một thư mục: một thẻ chưa có chữ để người dùng gõ ngay */
export async function createEmptyDeck(title: string, parentId: string | null): Promise<string> {
  const id = await createPage('doc', parentId, {
    title,
    icon: '🗂️',
    doc: {
      type: 'doc',
      content: [
        { type: 'details', attrs: { open: true, card: newCard() }, content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [para()] }] },
        para(),
      ],
    },
  })
  notifyCardsChanged()
  return id
}

/* ---------- Đọc tệp ---------- */

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))

/** CSV/TSV: cột 1 = mặt trước, cột 2 = mặt sau, cột 3 = phiên âm (bỏ qua), cột 4 = ví dụ.
 *  Tệp “Notes in Plain Text” của Anki: dòng tiêu đề `#separator:tab`, `#html:true`, `#deck:…`, `#tags column:3`…
 *  → đọc theo tiêu đề, ô HTML thành chữ định dạng, cột tags thành nhãn ôn tập.
 *  JSON: mảng đối tượng, `{ cards }`, `{ entries }` hoặc gói Mực cũ `{ title, data: { cards | entries } }`. */
export async function parseDeckFile(file: File): Promise<ParsedDeck> {
  const raw = (await file.text()).replace(/^\uFEFF/, '')
  const base = file.name.replace(/\.[^.]+$/, '')
  if (/\.json$/i.test(file.name)) {
    const j = JSON.parse(raw)
    const src = j && !Array.isArray(j) && j.data ? j.data : j
    const arr: Row[] = Array.isArray(src) ? src : (src?.cards ?? src?.entries ?? [])
    const title = (j && !Array.isArray(j) && typeof j.title === 'string' && j.title.trim()) || base
    return fromRows(
      arr.map((o) => [str(o.front ?? o.term ?? o.word), str(o.back ?? o.mean ?? o.meaning), str(o.ipa), str(o.ex ?? o.example), str(o.tag)]),
      title,
    )
  }
  const { head, body } = ankiHeader(raw)
  const firstLine = body.split(/\r?\n/).find((l) => l.trim()) ?? ''
  const sep = head.sep ?? (/\.tsv$/i.test(file.name) || firstLine.includes('\t') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',')
  const rows = splitRows(body, sep).filter((r) => r.some((x) => x.trim()))
  // bỏ dòng tiêu đề cột nếu có
  if (rows[0] && /^(term|word|front|từ|tu|mặt trước)$/i.test(rows[0][0]?.trim())) rows.shift()
  const html = head.html ?? rows.some((r) => r.some(looksHtml))
  if (!html) return fromRows(rows, head.deck ?? base)
  return fromAnkiRows(rows, head, head.deck ?? base)
}

const looksHtml = (s: string) => /<\/?(b|i|u|br|div|span|small|p|img|ul|ol|li|em|strong|font|sup|sub)\b[^>]*>|\[sound:[^\]]+\]|&(nbsp|amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(s)

interface AnkiHead {
  sep?: string
  html?: boolean
  /** tên deck (phần cuối của A::B) */
  deck?: string
  notetype?: string
  /** cột (đếm từ 0) không phải nội dung thẻ */
  tags?: number
  skip: Set<number>
}

const SEPS: Record<string, string> = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' }

/** Đọc các dòng `#khoá:giá trị` ở đầu tệp xuất từ Anki */
function ankiHeader(raw: string): { head: AnkiHead; body: string } {
  const head: AnkiHead = { skip: new Set() }
  const lines = raw.split(/\r?\n/)
  let i = 0
  for (; i < lines.length; i++) {
    const m = /^#([a-z ]+):(.*)$/i.exec(lines[i])
    if (!m) break
    const k = m[1].trim().toLowerCase()
    const v = m[2].trim()
    if (k === 'separator') head.sep = SEPS[v.toLowerCase()] ?? (v.length === 1 ? v : undefined)
    else if (k === 'html') head.html = v.toLowerCase() === 'true'
    else if (k === 'deck') head.deck = v.split('::').pop()?.trim() || undefined
    else if (k === 'notetype') head.notetype = v
    else if (k === 'tags column') head.tags = Number(v) - 1
    else if (k === 'guid column' || k === 'notetype column' || k === 'deck column') head.skip.add(Number(v) - 1)
  }
  return { head, body: lines.slice(i).join('\n') }
}

/** Tách cả tệp thành hàng/ô; ô bọc nháy kép được chứa dấu phân cách, xuống dòng và "" (kiểu Anki / Excel) */
function splitRows(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  let start = true
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') q = false
      else cur += ch
      continue
    }
    if (ch === '"' && start) {
      q = true
      start = false
    } else if (ch === sep) {
      row.push(cur)
      cur = ''
      start = true
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
      start = true
    } else {
      cur += ch
      if (ch !== ' ') start = false
    }
  }
  if (cur || row.length) row.push(cur), rows.push(row)
  return rows
}

function fromAnkiRows(rows: string[][], head: AnkiHead, title: string): ParsedDeck {
  const nt = head.notetype?.toLowerCase() ?? ''
  let missingMedia = 0
  const cards: DeckItem[] = []
  for (const r of rows) {
    const fields = r.filter((_, i) => i !== head.tags && !head.skip.has(i))
    const [front = '', back = '', ...more] = fields.map((f) => f.trim())
    if (!htmlText(front) && !/<img|\[sound:/i.test(front)) continue
    if (!htmlText(back) && !/<img|\[sound:/i.test(back) && !more.some((f) => htmlText(f))) continue
    for (const f of [front, back, ...more]) missingMedia += (f.match(/<img\b[^>]*\bsrc\s*=\s*["']?(?!https?:|data:)|\[sound:/gi) ?? []).length
    const tags = head.tags !== undefined ? (r[head.tags] ?? '').trim().split(/\s+/).filter(Boolean).map((t) => t.toLowerCase()) : []
    const kind: CardKind = /\{\{c\d+::/.test(front) || nt.includes('cloze') ? 'cloze' : nt.includes('reverse') ? 'reverse' : 'basic'
    cards.push({ front, back, html: true, ...(more.some((f) => htmlText(f)) ? { more: more.filter((f) => htmlText(f) || /<img|\[sound:/i.test(f)) } : {}), ...(tags.length ? { tags } : {}), ...(kind !== 'basic' ? { kind } : {}) })
  }
  if (!cards.length) throw new Error('Không tìm thấy dòng nào có đủ mặt trước và mặt sau.')
  return { title, cards, ...(missingMedia ? { missingMedia } : {}) }
}

function fromRows(rows: string[][], title: string): ParsedDeck {
  const clean = rows.map((r) => r.map((x) => (x ?? '').trim())).filter((r) => r[0] && r[1])
  if (!clean.length) throw new Error('Không tìm thấy dòng nào có đủ mặt trước và mặt sau.')
  return { title, cards: clean.map(([front, back, , ex, tag]) => ({ front, back, ex: ex || undefined, ...(tag ? { tag } : {}) })) }
}

/* ---------- Xuất ---------- */

/** Các thẻ ghi nhớ nằm ngay trong một trang */
export async function deckFromPage(pageId: string): Promise<DeckItem[]> {
  const all = (await collectCards()).filter((c) => c.pageId === pageId)
  const plain = (nodes: JSONContent[]): string => nodes.map((n) => (n.text ?? '') + (n.content ? plain(n.content) : '') + (n.type === 'paragraph' ? '\n' : '')).join('')
  return all
    .map((c) => {
      // tách lại đúng như cardNode đã dựng: “mặt trước  nhãn” và dòng ví dụ “…” cuối mặt sau
      const [front, ...tag] = plain(c.front).trim().split(/\s{2,}/)
      const lines = plain(c.back).trim().split('\n')
      const ex = lines.length > 1 ? lines[lines.length - 1].match(/^“(.+)”$/)?.[1] : undefined
      const back = (ex ? lines.slice(0, -1) : lines).join('\n').trim()
      return { front: front.trim(), back, ...(ex ? { ex } : {}), ...(tag.length ? { tag: tag.join(' ') } : {}) }
    })
    .filter((c) => c.front && c.back)
}

/** Mỗi thẻ đúng một dòng: xuống dòng trong thẻ đổi thành “ / ” */
const cell = (raw: string) => {
  const s = raw.replace(/\s*[\r\n]+\s*/g, ' / ')
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV mà parseDeckFile đọc lại được */
export function deckToCsv(cards: DeckItem[]): string {
  return ['front,back,ipa,ex,tag', ...cards.map((c) => [c.front, c.back, '', c.ex ?? '', c.tag ?? ''].map(cell).join(','))].join('\n') + '\n'
}
