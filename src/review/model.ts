import type { JSONContent } from '@tiptap/react'
import type { CardKind, CardState, Flashcard } from '@/lib/flashcards'
import { DAY, dayNum, dayStart, migrate, type Sched } from './fsrs'
import type { DeckGraph } from '@/links/model'

/* Mô hình ôn tập (thuần, không đụng DB — dễ test):
 *  - một thẻ trong trang (note) sinh ra một hay nhiều "lượt ôn" (item): chiều thuận, chiều ngược, từng chỗ trống
 *  - bộ thẻ = cây trang/thư mục (trang con là bộ con) ∪ các bộ được liên kết vào (src/links), hoặc một nhãn
 *  - hàng đợi mỗi ngày theo giới hạn thẻ mới / thẻ ôn của bộ đang chọn và mọi bộ con trên đường đi (như Anki v3) */

export interface Item {
  /** `${cardId}:${ord}` */
  key: string
  cardId: string
  /** '' thẻ chính · 'r' chiều ngược · 'c2', 'c3'… chỗ trống thứ 2, 3… */
  ord: string
  pageId: string
  kind: CardKind
  /** số chỗ trống đang hỏi (thẻ cloze) */
  cloze?: number
  sched: Sched
  front: JSONContent[]
  back: JSONContent[]
  tags: string[]
}

const SCHED_KEYS = ['due', 'ivl', 'ease', 'reps', 'lapses', 'v', 'st', 's', 'd', 'step', 'lr', 'fr', 'fd', 'susp', 'bury', 'flag'] as const
export const freshSched = (): Sched => ({ due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 })

/** Phần lịch của thẻ chính */
export function schedOf(card: CardState): Sched {
  const s = {} as Record<string, unknown>
  for (const k of SCHED_KEYS) if (card[k] !== undefined) s[k] = card[k]
  return s as unknown as Sched
}

/** Thẻ mới sau khi thay lịch của một lượt (không sửa thẻ gốc) */
export function withSched(card: CardState, ord: string, s: Sched): CardState {
  const clean = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as unknown as Sched
  if (ord) return { ...card, x: { ...card.x, [ord]: clean } }
  const n = { ...card } as Record<string, unknown>
  for (const k of SCHED_KEYS) delete n[k]
  return { ...(n as unknown as CardState), ...clean }
}

/* ---------- Văn bản ---------- */

export const plain = (nodes: JSONContent[] = []): string =>
  nodes
    .map((n) => (n.type === 'hardBreak' ? '\n' : (n.text ?? '') + (n.content ? plain(n.content) : '') + (n.type === 'paragraph' || n.type === 'heading' ? '\n' : '')))
    .join('')

const hasMark = (n: JSONContent, m: string) => !!n.marks?.some((x) => x.type === m)

/** Nhãn của thẻ: nhãn gán tay, #hashtag trong nội dung, nhãn loại từ của Sổ từ vựng */
export function tagsOf(card: CardState, front: JSONContent[], back: JSONContent[]): string[] {
  const out = new Set((card.tags ?? []).map((t) => t.toLowerCase()))
  for (const m of (plain(front) + ' ' + plain(back)).matchAll(/(?:^|\s)#([\p{L}\d_-]{2,})/gu)) out.add(m[1].toLowerCase())
  for (const n of front) if (n.type === 'text' && hasMark(n, 'highlight') && n.text && /^\s*(collocation|chunk|idiom|phrasal verb)\s*$/i.test(n.text)) out.add(n.text.trim().toLowerCase())
  return [...out]
}

/* ---------- Điền chỗ trống {{c1::đáp án::gợi ý}} ---------- */

const OPEN = /\{\{c(\d+)::/

export function clozeNums(inline: JSONContent[]): number[] {
  const s = new Set<number>()
  for (const m of plain(inline).matchAll(/\{\{c(\d+)::/g)) s.add(Number(m[1]))
  return [...s].filter((n) => n > 0).sort((a, b) => a - b)
}

const BLANK_MARKS = [{ type: 'bold' }, { type: 'highlight', attrs: { color: 'var(--ink-soft)' } }]

/** Mặt trước/sau của thẻ cloze: chỗ trống đang hỏi thành […] (hoặc [gợi ý]), lật ra thì tô đậm đáp án */
export function renderCloze(inline: JSONContent[], active: number, reveal: boolean): JSONContent[] {
  const out: JSONContent[] = []
  let mode: 'out' | 'ans' | 'hint' = 'out'
  let num = 0
  let hint = ''
  const emit = (text: string, marks?: JSONContent['marks'], extra?: JSONContent['marks']) => {
    if (!text) return
    const m = [...(marks ?? []), ...(extra ?? [])]
    out.push({ type: 'text', text, ...(m.length ? { marks: m } : {}) })
  }
  const close = () => {
    if (num === active && !reveal) emit(hint ? `[${hint}]` : '[…]', undefined, BLANK_MARKS)
    mode = 'out'
    hint = ''
  }
  for (const n of inline) {
    if (n.type !== 'text') {
      if (mode === 'out' || (mode === 'ans' && (num !== active || reveal))) out.push(n)
      continue
    }
    let t = n.text ?? ''
    while (t) {
      if (mode === 'out') {
        const m = OPEN.exec(t)
        if (!m) {
          emit(t, n.marks)
          break
        }
        emit(t.slice(0, m.index), n.marks)
        num = Number(m[1])
        mode = 'ans'
        t = t.slice(m.index + m[0].length)
      } else if (mode === 'ans') {
        const end = t.indexOf('}}')
        const sep = t.indexOf('::')
        const cut = sep >= 0 && (end < 0 || sep < end) ? sep : end
        const piece = cut >= 0 ? t.slice(0, cut) : t
        if (num !== active) emit(piece, n.marks)
        else if (reveal) emit(piece, n.marks, BLANK_MARKS)
        if (cut < 0) break
        if (cut === sep) {
          mode = 'hint'
          t = t.slice(sep + 2)
        } else {
          close()
          t = t.slice(end + 2)
        }
      } else {
        const end = t.indexOf('}}')
        hint += end >= 0 ? t.slice(0, end) : t
        if (end < 0) break
        close()
        t = t.slice(end + 2)
      }
    }
  }
  if (mode !== 'out') close()
  return out
}

/** Đáp án của chỗ trống đang hỏi (để gõ đáp án) */
export function clozeAnswers(inline: JSONContent[], active: number): string[] {
  const out: string[] = []
  for (const m of plain(inline).matchAll(/\{\{c(\d+)::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g)) if (Number(m[1]) === active) out.push(m[2].trim())
  return out
}

/** Bỏ cú pháp cloze, giữ đáp án (để hiện trong danh sách) */
export const stripCloze = (s: string) => s.replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1')

/* ---------- Tách thẻ thành lượt ôn ---------- */

export function resolveKind(card: CardState, front: JSONContent[]): CardKind {
  if (card.kind && card.kind !== 'cloze') return card.kind
  return clozeNums(front).length ? 'cloze' : 'basic'
}

export function expand(f: Flashcard): Item[] {
  const { card, front, back, pageId } = f
  const kind = resolveKind(card, front)
  const tags = tagsOf(card, front, back)
  const base = { cardId: card.id, pageId, kind, front, back, tags }
  const sib = (ord: string) => migrate(card.x?.[ord] ?? freshSched())
  if (kind === 'cloze') {
    return clozeNums(front).map((n) => {
      const ord = n === 1 ? '' : `c${n}`
      return { ...base, key: `${card.id}:${ord}`, ord, cloze: n, sched: ord ? sib(ord) : migrate(schedOf(card)) }
    })
  }
  const items: Item[] = [{ ...base, key: `${card.id}:`, ord: '', sched: migrate(schedOf(card)) }]
  if (kind === 'reverse') items.push({ ...base, key: `${card.id}:r`, ord: 'r', sched: sib('r') })
  return items
}

/** Đáp án mong đợi khi gõ */
export function expectedAnswer(it: Item): string {
  if (it.kind === 'cloze') return clozeAnswers(it.front, it.cloze ?? 1).join(', ')
  if (it.ord === 'r') return plain(it.front.filter((n) => !(n.type === 'text' && hasMark(n, 'highlight')))).trim()
  const first = it.back.find((b) => plain([b]).trim())
  if (!first) return ''
  const inline = (first.content ?? []).filter((n) => !hasMark(n, 'code'))
  return plain(inline)
    .trim()
    .replace(/^[\p{L}.]{1,12}\s·\s/u, '')
    .trim()
}

/* ---------- So đáp án gõ ---------- */

const norm = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[“”"'’.!?;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export interface DiffPart {
  t: string
  k: 'ok' | 'miss' | 'extra'
}

/** Đúng nếu khớp cả câu, hoặc khớp một trong các phương án ngăn bởi , ; / */
export function checkTyped(typed: string, expected: string): { ok: boolean; parts: DiffPart[] } {
  const a = norm(typed)
  const b = norm(expected)
  const alts = [...new Set([b, ...b.split(/\s*[,;/|]\s*/)])].filter(Boolean)
  const ok = !!a && alts.includes(a)
  const score = (y: string) => lcsLen(a, y) / Math.max(y.length, a.length, 1)
  const best = ok ? a : alts.reduce((x, y) => (score(y) > score(x) ? y : x), b)
  return { ok, parts: diffChars(a, best) }
}

function lcsLen(a: string, b: string): number {
  let prev = new Uint16Array(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    const cur = new Uint16Array(b.length + 1)
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1])
    prev = cur
  }
  return prev[b.length]
}

/** Chữ thừa (gõ sai) / chữ thiếu so với đáp án */
export function diffChars(typed: string, expected: string): DiffPart[] {
  const a = typed.slice(0, 300)
  const b = expected.slice(0, 300)
  const n = a.length
  const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const parts: DiffPart[] = []
  const push = (t: string, k: DiffPart['k']) => {
    const last = parts[parts.length - 1]
    if (last?.k === k) last.t += t
    else parts.push({ t, k })
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) push(a[i++], 'ok'), j++
    else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) push(b[j++], 'miss')
    else push(a[i++], 'extra')
  }
  return parts
}

/* ---------- Bộ thẻ ---------- */

export const ALL = 'all'
export interface Limits {
  newPerDay: number
  reviewPerDay: number
}
export const DEFAULT_LIMITS: Limits = { newPerDay: 20, reviewPerDay: 200 }

/** Đường đi bộ thẻ: từ bộ đang chọn xuống tới trang chứa thẻ; rỗng nếu thẻ không thuộc bộ */
export function deckPath(selected: string, pageId: string, parentOf: (id: string) => string | null): string[] {
  const chain: string[] = []
  let cur: string | null = pageId
  const seen = new Set<string>()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    chain.unshift(cur)
    if (cur === selected) return chain
    cur = parentOf(cur)
  }
  return selected === ALL ? [ALL, ...chain] : []
}

export interface QueueOpts {
  now: number
  /** bộ đang chọn: ALL, id trang/thư mục, hoặc '#nhãn' */
  deck: string
  parentOf: (id: string) => string | null
  /** đồ thị có liên kết (src/links/model deckGraph) — không có thì chỉ theo cây trang */
  graph?: DeckGraph
  limits: (deckId: string) => Limits
  newOrder?: 'mix' | 'after' | 'before'
}

export interface Queue {
  learning: Item[]
  review: Item[]
  fresh: Item[]
  /** các lượt chính theo thứ tự ôn (thẻ ôn + thẻ mới đã xếp xen) */
  main: Item[]
}

export const isSuspended = (s: Sched) => !!s.susp
export const isBuried = (s: Sched, now: number) => s.bury !== undefined && s.bury >= dayNum(now)

/** Hàng đợi hôm nay của một bộ thẻ */
export function buildQueue(items: Item[], o: QueueOpts): Queue {
  const today = dayNum(o.now)
  const start = dayStart(today)
  const end = dayStart(today + 1)
  const tag = o.deck.startsWith('#') ? o.deck.slice(1) : null
  const pathOf = (it: Item) =>
    tag ? (it.tags.includes(tag) ? [o.deck] : []) : o.graph && o.deck !== ALL ? o.graph.pathTo(o.deck, it.pageId) : deckPath(o.deck, it.pageId, o.parentOf)

  const used = new Map<string, { n: number; r: number }>()
  const use = (id: string) => used.get(id) ?? (used.set(id, { n: 0, r: 0 }), used.get(id)!)
  const touched = new Map<string, string>()
  const inDeck: { it: Item; path: string[] }[] = []
  for (const it of items) {
    const path = pathOf(it)
    if (!path.length) continue
    inDeck.push({ it, path })
    const s = it.sched
    if (s.fr !== undefined && s.fr >= start) for (const d of path) use(d).n++
    else if (s.lr !== undefined && s.lr >= start) for (const d of path) use(d).r++
    if (s.lr !== undefined && s.lr >= start) touched.set(it.cardId, it.key)
  }

  const learning: Item[] = []
  const reviews: { it: Item; path: string[] }[] = []
  const news: { it: Item; path: string[] }[] = []
  for (const x of inDeck) {
    const s = x.it.sched
    if (isSuspended(s) || isBuried(s, o.now)) continue
    const st = s.st ?? 0
    if (st === 1 || st === 3) {
      if (s.due < end) learning.push(x.it)
    } else if (st === 2) {
      if (s.due < end) reviews.push(x)
    } else news.push(x)
  }
  learning.sort((a, b) => a.sched.due - b.sched.due)
  reviews.sort((a, b) => a.it.sched.due - b.it.sched.due || (a.it.key < b.it.key ? -1 : 1))

  const picked = new Set<string>()
  const take = (list: { it: Item; path: string[] }[], field: 'n' | 'r') => {
    const out: Item[] = []
    for (const { it, path } of list) {
      // anh em (chiều ngược, chỗ trống khác) của thẻ đã ôn / đã chọn hôm nay → để mai
      const t = touched.get(it.cardId)
      if ((t && t !== it.key) || picked.has(it.cardId)) continue
      if (!path.every((d) => use(d)[field] < (field === 'n' ? o.limits(d).newPerDay : o.limits(d).reviewPerDay))) continue
      for (const d of path) use(d)[field]++
      picked.add(it.cardId)
      out.push(it)
    }
    return out
  }
  const review = take(reviews, 'r')
  const fresh = take(news, 'n')
  return { learning, review, fresh, main: interleave(review, fresh, o.newOrder ?? 'mix') }
}

/** Xếp thẻ mới xen đều giữa các thẻ ôn */
export function interleave<T>(review: T[], fresh: T[], order: 'mix' | 'after' | 'before'): T[] {
  if (order === 'after' || !fresh.length) return [...review, ...fresh]
  if (order === 'before' || !review.length) return [...fresh, ...review]
  const out: T[] = []
  const gap = (review.length + fresh.length) / fresh.length
  let r = 0
  let f = 0
  for (let i = 0; i < review.length + fresh.length; i++) {
    if (f < fresh.length && i >= Math.round(f * gap + gap / 2) - 1) out.push(fresh[f++])
    else if (r < review.length) out.push(review[r++])
    else out.push(fresh[f++])
  }
  return out
}

export interface Counts {
  fresh: number
  learning: number
  review: number
}
/** Lượt ôn thuộc một bộ (ALL, '#nhãn', hay id trang/thư mục — tính cả bộ liên kết nếu có đồ thị) */
export function inDeck(it: Pick<Item, 'pageId' | 'tags'>, deck: string, parentOf: (id: string) => string | null, graph?: DeckGraph): boolean {
  if (deck === ALL) return true
  if (deck.startsWith('#')) return it.tags.includes(deck.slice(1))
  return graph ? graph.contains(deck, it.pageId) : deckPath(deck, it.pageId, parentOf).length > 0
}

export const countsOf = (q: Queue): Counts => ({ fresh: q.fresh.length, learning: q.learning.length, review: q.review.length })

/* ---------- Ôn ngoài lịch ---------- */

export type CramFilter = 'all' | 'lapses' | 'flagged' | 'due-soon' | 'new'
export const CRAM_LABEL: Record<CramFilter, string> = {
  lapses: 'Thẻ hay sai',
  flagged: 'Thẻ đã cắm cờ',
  'due-soon': 'Sắp đến hạn (7 ngày)',
  new: 'Thẻ chưa học',
  all: 'Tất cả thẻ',
}

/** Thẻ hay sai: quên ≥ 2 lần, hoặc độ khó cao */
export const isLeechy = (s: Sched) => s.lapses >= 2 || (s.d ?? 0) >= 7.5

export function cramPick(items: Item[], filter: CramFilter, now: number, limit: number, seed = 1): Item[] {
  const ok = items.filter((it) => {
    const s = it.sched
    if (isSuspended(s)) return false
    if (filter === 'lapses') return isLeechy(s)
    if (filter === 'flagged') return !!s.flag
    if (filter === 'due-soon') return (s.st ?? 0) > 0 && s.due < now + 7 * DAY
    if (filter === 'new') return !s.st
    return true
  })
  if (filter === 'lapses') ok.sort((a, b) => b.sched.lapses - a.sched.lapses || (b.sched.d ?? 0) - (a.sched.d ?? 0))
  else shuffle(ok, seed)
  return ok.slice(0, limit)
}

export function shuffle<T>(a: T[], seed: number) {
  let x = seed >>> 0 || 1
  for (let i = a.length - 1; i > 0; i--) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    const j = (x >>> 0) % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/* ---------- Thống kê từ lịch ---------- */

export type Bucket = 'new' | 'learning' | 'young' | 'mature' | 'suspended'
export function bucketOf(s: Sched): Bucket {
  if (s.susp) return 'suspended'
  const st = s.st ?? 0
  if (st === 0) return 'new'
  if (st === 1 || st === 3) return 'learning'
  return s.ivl >= 21 ? 'mature' : 'young'
}

/** Số thẻ đến hạn mỗi ngày trong `days` ngày tới (ngày 0 gồm cả thẻ quá hạn) */
export function forecast(items: Item[], now: number, days: number): number[] {
  const today = dayNum(now)
  const out = new Array(days).fill(0)
  for (const it of items) {
    const s = it.sched
    if (!s.st || s.susp) continue
    const d = Math.max(0, dayNum(s.due) - today)
    if (d < days) out[d]++
  }
  return out
}

