import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'
import { db } from '@/db'

/* Thẻ ghi nhớ = khối thu gọn có thuộc tính `card`:
 *   tiêu đề khối  → mặt trước (câu hỏi)
 *   nội dung khối → mặt sau (trả lời)
 * Lịch ôn nằm ngay trong trang nên tự đồng bộ theo trang, không cần bảng riêng. */

export interface CardState {
  id: string
  /** hạn ôn tiếp theo (ms); 0 = thẻ mới */
  due: number
  /** khoảng cách hiện tại (ngày) */
  ivl: number
  /** hệ số dễ (SM-2) */
  ease: number
  reps: number
  lapses: number
}

export const newCard = (): CardState => ({ id: nanoid(8), due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 })

export interface Flashcard {
  pageId: string
  card: CardState
  front: JSONContent[]
  back: JSONContent[]
}

export type Grade = 1 | 2 | 3 | 4
export const GRADES: { g: Grade; label: string; key: string; tone: string }[] = [
  { g: 1, label: 'Học lại', key: '1', tone: 'text-destructive' },
  { g: 2, label: 'Khó', key: '2', tone: 'text-amber-600 dark:text-amber-400' },
  { g: 3, label: 'Được', key: '3', tone: 'text-emerald-600 dark:text-emerald-400' },
  { g: 4, label: 'Dễ', key: '4', tone: 'text-sky-600 dark:text-sky-400' },
]

const DAY = 86_400_000
const MIN = 60_000

/** Lịch ôn kiểu SM-2 rút gọn (giống Anki): trả về trạng thái mới của thẻ */
export function schedule(c: CardState, g: Grade, now = Date.now()): CardState {
  const n = { ...c }
  if (g === 1) {
    n.lapses += c.reps > 0 ? 1 : 0
    n.reps = 0
    n.ivl = 0
    n.ease = Math.max(1.3, c.ease - 0.2)
    n.due = now + 10 * MIN
    return n
  }
  if (g === 2) {
    n.ease = Math.max(1.3, c.ease - 0.15)
    n.ivl = c.reps === 0 ? 0 : Math.max(1, Math.round(c.ivl * 1.2))
  } else {
    const good = c.reps === 0 ? 1 : c.reps === 1 ? 3 : Math.round(c.ivl * c.ease)
    n.ivl = g === 4 ? Math.max(good + 1, Math.round(good * 1.3)) : good
    if (g === 4) n.ease = c.ease + 0.15
  }
  n.reps = c.reps + 1
  // Thẻ mới bấm “Khó” → ôn lại sau 30 phút
  n.due = n.ivl === 0 ? now + 30 * MIN : now + n.ivl * DAY
  return n
}

/** “10 phút”, “3 ngày”… để hiện trên nút chấm điểm */
export function intervalLabel(c: CardState, g: Grade) {
  const ms = schedule(c, g, 0).due
  if (ms < 60 * MIN) return `${Math.round(ms / MIN)} phút`
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))} giờ`
  const d = Math.round(ms / DAY)
  if (d < 31) return `${d} ngày`
  if (d < 365) return `${Math.round(d / 30)} tháng`
  return `${(d / 365).toFixed(1)} năm`
}

function walkCards(doc: JSONContent, fn: (node: JSONContent) => void) {
  const walk = (n: JSONContent) => {
    if (n.type === 'details' && n.attrs?.card) fn(n)
    n.content?.forEach(walk)
  }
  walk(doc)
}

/** Mọi thẻ trong các trang còn sống */
export async function collectCards(): Promise<Flashcard[]> {
  const pages = await db.pages.filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted).primaryKeys()
  const contents = await db.contents.bulkGet(pages)
  const out: Flashcard[] = []
  for (const c of contents) {
    if (!c?.doc || !JSON.stringify(c.doc).includes('"card":{')) continue
    walkCards(c.doc, (n) => {
      const [summary, body] = n.content ?? []
      out.push({ pageId: c.id, card: n.attrs!.card as CardState, front: summary?.content ?? [], back: body?.content ?? [] })
    })
  }
  return out
}

export const isDue = (c: CardState, now = Date.now()) => c.due <= now

/** Ghi lịch ôn mới của một thẻ vào trang chứa nó */
export async function saveCard(pageId: string, card: CardState) {
  const c = await db.contents.get(pageId)
  if (!c?.doc) return
  const doc = structuredClone(c.doc)
  let hit = false
  walkCards(doc, (n) => {
    if ((n.attrs!.card as CardState).id === card.id) {
      n.attrs = { ...n.attrs, card }
      hit = true
    }
  })
  if (hit) await db.contents.update(pageId, { doc })
}

/* Số thẻ đến hạn — thanh bên đọc giá trị này */
const listeners = new Set<() => void>()
export const onCardsChanged = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const notifyCardsChanged = () => listeners.forEach((l) => l())
