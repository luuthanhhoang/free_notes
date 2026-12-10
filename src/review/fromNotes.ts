import type { JSONContent } from '@tiptap/react'
import { nanoid } from 'nanoid'
import type { CardState } from '@/lib/flashcards'
import { dayNum, dayStart, migrate, type Sched } from './fsrs'

/* Biến ghi chú thành thẻ ôn (thuần, không đụng DB hay trình soạn — dễ test):
 *  - tách một dòng "thuật ngữ — định nghĩa" / "thuật ngữ: định nghĩa"
 *  - quét cả trang: dòng thuật ngữ, mục danh sách có danh sách con, tiêu đề + nội dung bên dưới
 *  - bọc một đoạn thành chỗ trống {{cN::…}} (định dạng của src/review/model.ts)
 *  - trạng thái thẻ (chấm nhỏ cạnh khối) và mức thuộc của cả trang
 * Vị trí trong đoạn tính như ProseMirror: mỗi nút không phải chữ (công thức, mốc ghi âm…) dài 1. */

const OBJ = '￼'

/** Chữ của một dãy nút trong dòng, nút không phải chữ thành 1 ký tự giữ chỗ */
export const inlineText = (nodes: JSONContent[] = []) => nodes.map((n) => (n.type === 'text' ? (n.text ?? '') : OBJ)).join('')

const lenOf = (n: JSONContent) => (n.type === 'text' ? (n.text ?? '').length : 1)

/** Cắt dãy nút trong dòng tại vị trí `at` (giữ định dạng hai bên) */
export function splitInline(nodes: JSONContent[], at: number): [JSONContent[], JSONContent[]] {
  const left: JSONContent[] = []
  const right: JSONContent[] = []
  let pos = 0
  for (const n of nodes) {
    const len = lenOf(n)
    if (pos + len <= at) left.push(n)
    else if (pos >= at) right.push(n)
    else {
      const t = n.text ?? ''
      const k = at - pos
      left.push({ ...n, text: t.slice(0, k) })
      right.push({ ...n, text: t.slice(k) })
    }
    pos += len
  }
  return [left, right]
}

/** Bỏ khoảng trắng hai đầu (chỉ ở nút chữ đầu/cuối), bỏ nút chữ rỗng */
export function trimInline(nodes: JSONContent[]): JSONContent[] {
  const out = nodes.map((n) => ({ ...n }))
  while (out.length && out[0].type === 'text' && !(out[0].text = (out[0].text ?? '').replace(/^\s+/, ''))) out.shift()
  while (out.length && out[out.length - 1].type === 'text' && !(out[out.length - 1].text = (out[out.length - 1].text ?? '').replace(/\s+$/, ''))) out.pop()
  return out.filter((n) => n.type !== 'text' || n.text)
}

/** Lấy đoạn [from, to) */
export const sliceInline = (nodes: JSONContent[], from: number, to: number) => splitInline(splitInline(nodes, to)[0], from)[1]

/* ---------- Một dòng "thuật ngữ — định nghĩa" ---------- */

export interface TermSplit {
  term: string
  def: string
  /** vị trí bắt đầu và độ dài dấu ngăn */
  at: number
  len: number
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

/** Tách dòng thành thuật ngữ / định nghĩa; null nếu dòng không có dạng đó */
export function splitTermLine(line: string): TermSplit | null {
  if (line.length > 600 || !line.trim()) return null
  // Dấu gạch có khoảng trắng hai bên: — – - =  (ưu tiên vì rõ ràng hơn dấu hai chấm)
  const dash = /\s+(?:—|–|-{1,2}|=|→|⇒)\s+/.exec(line)
  // Dấu hai chấm theo sau là khoảng trắng (không phải giờ 10:30 hay https://)
  const colon = /(?<![:/])\s*:\s+/.exec(line)
  const pick = [dash && { m: dash, maxWords: 12 }, colon && { m: colon, maxWords: 10 }]
    .filter(Boolean)
    .sort((a, b) => a!.m.index - b!.m.index)
  for (const p of pick) {
    const { m, maxWords } = p!
    const term = line.slice(0, m.index).trim()
    const def = line.slice(m.index + m[0].length).trim()
    if (!term || !def || term.length > 90 || words(term) > maxWords) continue
    if (/https?$|^[\d\s.,]+$/i.test(term) || /^[\d\s.,]+$/.test(def)) continue
    // gạch đầu dòng gõ tay ("- ý") không phải dấu ngăn
    if (!line.slice(0, m.index).replace(/[\s\-–—*•]/g, '')) continue
    return { term, def, at: m.index, len: m[0].length }
  }
  return null
}

/* ---------- Khối thẻ ---------- */

export const newCardState = (): CardState => ({ id: nanoid(8), due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 })

/** Khối thẻ ghi nhớ (khối thu gọn có thuộc tính `card`, xem src/lib/flashcards.ts) */
export function cardBlock(front: JSONContent[], back: JSONContent[], opts: { open?: boolean; card?: CardState } = {}): JSONContent {
  return {
    type: 'details',
    attrs: { open: opts.open ?? false, card: opts.card ?? newCardState() },
    content: [
      { type: 'detailsSummary', ...(front.length ? { content: front } : {}) },
      { type: 'detailsContent', content: back.length ? back : [{ type: 'paragraph' }] },
    ],
  }
}

/* ---------- Chỗ trống {{cN::…}} ---------- */

/** Số chỗ trống kế tiếp trong một mặt trước */
export function nextClozeNum(text: string): number {
  let max = 0
  for (const m of text.matchAll(/\{\{c(\d+)::/g)) max = Math.max(max, Number(m[1]))
  return max + 1
}

/** Bọc đoạn [from, to) của dòng thành chỗ trống số n; giữ định dạng của chữ bên trong */
export function clozeInline(nodes: JSONContent[], from: number, to: number, n: number): JSONContent[] {
  const [before, rest] = splitInline(nodes, from)
  const [mid, after] = splitInline(rest, to - from)
  // khoảng trắng ở mép đoạn được chọn để ra ngoài chỗ trống
  const t = inlineText(mid)
  const lead = t.length - t.trimStart().length
  const tail = t.length - t.trimEnd().length
  const core = sliceInline(mid, lead, t.length - tail)
  const open = { type: 'text', text: `${lead ? t.slice(0, lead) : ''}{{c${n}::` }
  const close = { type: 'text', text: `}}${tail ? t.slice(t.length - tail) : ''}` }
  return mergeText([...before, open, ...core, close, ...after])
}

/** Gộp các nút chữ liền nhau cùng định dạng */
export function mergeText(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = []
  const key = (n: JSONContent) => JSON.stringify(n.marks ?? [])
  for (const n of nodes) {
    if (n.type === 'text' && !n.text) continue
    const last = out[out.length - 1]
    if (last && last.type === 'text' && n.type === 'text' && key(last) === key(n)) out[out.length - 1] = { ...last, text: (last.text ?? '') + n.text }
    else out.push(n)
  }
  return out
}

/* ---------- Quét cả trang ---------- */

export type Source = 'line' | 'list' | 'heading'

export interface Candidate {
  key: string
  source: Source
  front: JSONContent[]
  back: JSONContent[]
  frontText: string
  backText: string
  /** trang đã có thẻ cùng mặt trước */
  exists: boolean
  /** tiêu đề mà phần bên dưới đã sinh thẻ khác → mặc định không chọn để khỏi trùng */
  covers: boolean
}

export const SOURCE_LABEL: Record<Source, string> = {
  line: 'Thuật ngữ — định nghĩa',
  list: 'Danh sách lồng',
  heading: 'Tiêu đề + nội dung',
}

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

/** Chữ thuần của các khối (để xem trước) */
export function blocksText(blocks: JSONContent[] = []): string {
  const out: string[] = []
  const walk = (n: JSONContent) => {
    if (n.content?.some((c) => c.type === 'text' || c.type === 'hardBreak' || isInlineAtom(c))) {
      const t = inlineText(n.content).replaceAll(OBJ, '').trim()
      if (t) out.push(t)
      return
    }
    n.content?.forEach(walk)
  }
  blocks.forEach(walk)
  return out.join(' · ')
}
const isInlineAtom = (n: JSONContent) => n.type === 'inlineMath' || n.type === 'pageMention' || n.type === 'audioStamp'

/** Tách một đoạn văn thành các dòng theo dấu xuống dòng mềm */
function lines(inline: JSONContent[] = []): JSONContent[][] {
  const out: JSONContent[][] = [[]]
  for (const n of inline) {
    if (n.type === 'hardBreak') out.push([])
    else out[out.length - 1].push(n)
  }
  return out.filter((l) => l.length)
}

function termCard(line: JSONContent[]): { front: JSONContent[]; back: JSONContent[] } | null {
  const s = splitTermLine(inlineText(line))
  if (!s) return null
  const [left, rest] = splitInline(line, s.at)
  const right = splitInline(rest, s.len)[1]
  const front = trimInline(left)
  const def = trimInline(right)
  if (!front.length || !def.length) return null
  return { front, back: [{ type: 'paragraph', content: def }] }
}

export interface ExtractOpts {
  /** mặt trước của các thẻ đang có trong trang (để đánh dấu trùng) */
  existing?: string[]
  /** giới hạn số khối ở mặt sau của thẻ tiêu đề */
  maxBack?: number
}

/** Mọi thẻ có thể tạo từ một trang */
export function extractCards(doc: JSONContent, opts: ExtractOpts = {}): Candidate[] {
  const have = new Set((opts.existing ?? []).map(norm))
  const maxBack = opts.maxBack ?? 12
  const out: Candidate[] = []
  const add = (source: Source, front: JSONContent[], back: JSONContent[]) => {
    const frontText = inlineText(front).replaceAll(OBJ, '').trim()
    if (!frontText) return
    out.push({
      key: `${source}:${out.length}`,
      source,
      front,
      back,
      frontText,
      backText: blocksText(back),
      exists: have.has(norm(frontText)),
      covers: false,
    })
  }

  const walkBlocks = (blocks: JSONContent[]) => {
    for (const b of blocks) walkBlock(b)
  }
  const walkBlock = (b: JSONContent) => {
    switch (b.type) {
      case 'paragraph':
        for (const l of lines(b.content)) {
          const c = termCard(l)
          if (c) add('line', c.front, c.back)
        }
        return
      case 'bulletList':
      case 'orderedList':
        for (const li of b.content ?? []) {
          const [first, ...rest] = li.content ?? []
          const nested = rest.filter((r) => r.type === 'bulletList' || r.type === 'orderedList')
          const term = first?.type === 'paragraph' ? termCard(first.content ?? []) : null
          if (term) add('line', term.front, term.back)
          else if (first?.type === 'paragraph' && nested.length && inlineText(first.content).trim()) {
            add('list', trimInline((first.content ?? []).filter((n) => n.type !== 'hardBreak')), structuredClone(rest))
          }
          for (const r of rest) walkBlock(r)
        }
        return
      case 'blockquote':
      case 'callout':
        walkBlocks(b.content ?? [])
        return
      default:
        // tiêu đề xử lý theo mục bên dưới; thẻ/khối thu gọn, mã, bảng, việc cần làm: bỏ qua
        return
    }
  }

  // Theo mục: tiêu đề → các khối tới tiêu đề kế tiếp
  const top = doc.content ?? []
  let i = 0
  while (i < top.length) {
    const b = top[i]
    if (b.type !== 'heading') {
      walkBlock(b)
      i++
      continue
    }
    let j = i + 1
    while (j < top.length && top[j].type !== 'heading') j++
    const body = top.slice(i + 1, j).filter((x) => !(x.type === 'paragraph' && !inlineText(x.content).trim()) && !(x.type === 'details' && x.attrs?.card))
    const before = out.length
    walkBlocks(top.slice(i + 1, j))
    const inner = out.length - before
    if (body.length) {
      add('heading', trimInline(b.content ?? []), structuredClone(body.slice(0, maxBack)))
      if (inner && out[out.length - 1]?.source === 'heading') out[out.length - 1].covers = true
    }
    i = j
  }
  return out
}

/** Mặc định chọn: thẻ chưa có, và tiêu đề không trùng với các thẻ bên dưới nó */
export const defaultPicked = (c: Candidate) => !c.exists && !(c.source === 'heading' && c.covers)

/* ---------- Thẻ từ đoạn đang bôi đen ---------- */

/**
 * "Tạo thẻ" từ một đoạn trong một dòng:
 *  - đoạn có dạng thuật ngữ — định nghĩa → tách hai mặt
 *  - chọn một phần của dòng → mặt trước là phần đó, mặt sau là cả dòng (ngữ cảnh)
 *  - chọn cả dòng → mặt trước là dòng, mặt sau để trống cho người dùng gõ
 */
export function cardFromSelection(line: JSONContent[], from: number, to: number): { front: JSONContent[]; back: JSONContent[]; needsBack: boolean } {
  const sel = trimInline(sliceInline(line, from, to))
  const term = termCard(sel)
  if (term) return { ...term, needsBack: false }
  const whole = trimInline(line)
  const partial = inlineText(sel).trim() !== inlineText(whole).trim()
  if (partial) return { front: sel, back: [{ type: 'paragraph', content: whole }], needsBack: false }
  return { front: sel, back: [], needsBack: true }
}

/* ---------- Trạng thái thẻ và mức thuộc của trang ---------- */

export type CardStatus = 'new' | 'learning' | 'due' | 'young' | 'mature' | 'suspended'

export const STATUS_LABEL: Record<CardStatus, string> = {
  new: 'Thẻ mới',
  learning: 'Đang học',
  due: 'Đến hạn',
  young: 'Đang nhớ',
  mature: 'Đã thuộc',
  suspended: 'Tạm ngưng',
}

/** Các lịch của một thẻ (thẻ chính + chiều ngược / chỗ trống khác) */
function scheds(card: CardState): Sched[] {
  const main: Sched = migrate(card)
  return [main, ...Object.values(card.x ?? {}).map((s) => migrate(s))]
}

const endOfToday = (now: number) => dayStart(dayNum(now) + 1)

/** Trạng thái để vẽ chấm cạnh khối thẻ */
export function cardStatus(card: CardState, now: number): CardStatus {
  if (card.susp) return 'suspended'
  const all = scheds(card).filter((s) => !s.susp)
  if (!all.length) return 'suspended'
  const end = endOfToday(now)
  const started = all.filter((s) => (s.st ?? 0) > 0)
  if (started.some((s) => s.due < end && !(s.bury !== undefined && s.bury >= dayNum(now)))) return 'due'
  if (!started.length) return 'new'
  if (started.some((s) => s.st === 1 || s.st === 3)) return 'learning'
  return started.every((s) => s.ivl >= 21) && started.length === all.length ? 'mature' : 'young'
}

/** Điểm thuộc 0–1 của một lịch: mới 0, đang học 0,15, ôn 0,4 → 1 theo khoảng cách (21 ngày = thuộc) */
export function masteryOf(s: Sched): number {
  const st = s.st ?? 0
  if (st === 0) return 0
  if (st === 1 || st === 3) return 0.15
  return Math.min(1, 0.4 + 0.6 * Math.min(1, s.ivl / 21))
}

export interface PageCardStats {
  total: number
  /** lượt đến hạn hôm nay (không tính thẻ mới) */
  due: number
  fresh: number
  /** 0–1 */
  mastery: number
  counts: Record<CardStatus, number>
}

export function pageCardStats(cards: CardState[], now: number): PageCardStats {
  const counts: Record<CardStatus, number> = { new: 0, learning: 0, due: 0, young: 0, mature: 0, suspended: 0 }
  let due = 0
  let fresh = 0
  let sum = 0
  let n = 0
  const end = endOfToday(now)
  for (const c of cards) {
    counts[cardStatus(c, now)]++
    if (c.susp) continue
    for (const s of scheds(c)) {
      if (s.susp) continue
      n++
      sum += masteryOf(s)
      if (!s.st) fresh++
      else if (s.due < end) due++
    }
  }
  return { total: cards.length, due, fresh, mastery: n ? sum / n : 0, counts }
}
