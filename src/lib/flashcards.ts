import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'
import { db } from '@/db'
import type { Sched } from '@/review/fsrs'

/* Thẻ ghi nhớ = khối thu gọn có thuộc tính `card`:
 *   tiêu đề khối  → mặt trước (câu hỏi; có {{c1::…}} thì là thẻ điền chỗ trống)
 *   nội dung khối → mặt sau (trả lời)
 * Lịch ôn nằm ngay trong trang nên tự đồng bộ theo trang, không cần bảng riêng.
 * Lịch (FSRS) và các thao tác ôn nằm ở src/review/. */

/** basic: hỏi → đáp · reverse: thêm chiều đáp → hỏi · type: gõ đáp án · cloze: điền chỗ trống */
export type CardKind = 'basic' | 'reverse' | 'type' | 'cloze'

export interface CardState extends Sched {
  id: string
  kind?: CardKind
  /** lịch của các thẻ anh em: 'r' chiều ngược, 'c2', 'c3'… chỗ trống thứ 2, 3… */
  x?: Record<string, Sched>
  tags?: string[]
}

export const newCard = (): CardState => ({ id: nanoid(8), due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 })

export interface Flashcard {
  pageId: string
  card: CardState
  front: JSONContent[]
  back: JSONContent[]
}

export function walkCards(doc: JSONContent, fn: (node: JSONContent) => void) {
  const walk = (n: JSONContent) => {
    if (n.type === 'details' && n.attrs?.card) fn(n)
    n.content?.forEach(walk)
  }
  walk(doc)
}

/** Thẻ trong một tài liệu */
export function cardsInDoc(pageId: string, doc: JSONContent): Flashcard[] {
  const out: Flashcard[] = []
  walkCards(doc, (n) => {
    const [summary, body] = n.content ?? []
    out.push({ pageId, card: n.attrs!.card as CardState, front: summary?.content ?? [], back: body?.content ?? [] })
  })
  return out
}

/** Mọi thẻ trong các trang còn sống */
export async function collectCards(): Promise<Flashcard[]> {
  const pages = await db.pages.filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted).primaryKeys()
  const contents = await db.contents.bulkGet(pages)
  const out: Flashcard[] = []
  for (const c of contents) {
    // duyệt cây trực tiếp: rẻ hơn JSON.stringify cả trang chỉ để dò xem có thẻ không
    if (c?.doc) out.push(...cardsInDoc(c.id, c.doc))
  }
  return out
}

/* Số thẻ đến hạn — thanh bên đọc giá trị này */
const listeners = new Set<() => void>()
export const onCardsChanged = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const notifyCardsChanged = () => listeners.forEach((l) => l())
