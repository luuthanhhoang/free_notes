import type { JSONContent } from '@tiptap/react'
import { createPage } from '@/db'
import { collectCards, newCard, notifyCardsChanged } from '@/lib/flashcards'

/* Nhập / xuất bộ thẻ: tệp CSV, TSV, JSON → một trang thẻ ghi nhớ (tự vào lịch Ôn tập),
 * và ngược lại xuất thẻ của một trang ra CSV để mang sang nơi khác. */

export interface DeckItem {
  front: string
  back: string
  ex?: string
  /** collocation / idiom / phrasal verb… */
  tag?: string
}
export interface ParsedDeck {
  title: string
  cards: DeckItem[]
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

/** Tạo trang bộ thẻ; trả về id trang */
export async function importDeck(d: ParsedDeck & { icon?: string; description?: string }, parentId: string | null = null): Promise<string> {
  const id = await createPage('doc', parentId, {
    title: d.title,
    icon: d.icon ?? '🗂️',
    doc: {
      type: 'doc',
      content: [
        ...(d.description ? [para(text(d.description, [{ type: 'italic' }]))] : []),
        ...d.cards.map((c) => cardNode(c.front, { mean: c.back, ex: c.ex, tag: c.tag })),
        para(),
      ],
    },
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
 *  JSON: mảng đối tượng, `{ cards }`, `{ entries }` hoặc gói Mực cũ `{ title, data: { cards | entries } }`. */
export async function parseDeckFile(file: File): Promise<ParsedDeck> {
  const raw = await file.text()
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
  const sep = /\.tsv$/i.test(file.name) || raw.split('\n', 1)[0].includes('\t') ? '\t' : ','
  const rows = raw
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => splitRow(l, sep))
  // bỏ dòng tiêu đề nếu có
  if (rows[0] && /^(term|word|front|từ|tu|mặt trước)$/i.test(rows[0][0]?.trim())) rows.shift()
  return fromRows(rows, base)
}

function splitRow(line: string, sep: string): string[] {
  if (sep === '\t') return line.split('\t')
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === sep) out.push(cur), (cur = '')
    else cur += ch
  }
  out.push(cur)
  return out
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
