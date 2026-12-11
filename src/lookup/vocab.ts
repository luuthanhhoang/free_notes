import type { JSONContent } from '@tiptap/react'
import { validDoc } from '@/editor/validate'
import { createPage, currentDbName, db } from '@/db'
import { notifyCardsChanged } from '@/lib/flashcards'
import { notifyReplaced } from '@/lib/versions'
import { cardNode } from '@/review/deckImport'

/* Sổ từ vựng: mỗi từ/cụm lưu từ bảng tra cứu là một thẻ ghi nhớ trong một trang riêng,
 * nên tự vào lịch Ôn tập và đồng bộ theo trang như mọi thẻ khác. */

export const VOCAB_TYPES = ['từ vựng', 'collocation', 'chunk', 'idiom', 'phrasal verb'] as const
export type VocabType = (typeof VOCAB_TYPES)[number]

const key = () => `fn:vocab-page:${currentDbName}`

export async function vocabPageId(create = true): Promise<string | null> {
  const saved = localStorage.getItem(key())
  if (saved) {
    const m = await db.pages.get(saved)
    if (m && !m.trashed && !m.deleted) return saved
  }
  // tìm theo tên nếu máy khác đã tạo
  const found = await db.pages.filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted && p.title === 'Sổ từ vựng').first()
  if (found) {
    localStorage.setItem(key(), found.id)
    return found.id
  }
  if (!create) return null
  const id = await createPage('doc', null, {
    title: 'Sổ từ vựng',
    icon: '📒',
    doc: {
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { emoji: '✨' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bôi đen một từ ở bất kỳ trang nào → Tra cứu → “Lưu thẻ”. Mỗi từ ở đây là một thẻ ghi nhớ, ôn trong mục Ôn tập.' }] }],
        },
        { type: 'paragraph' },
      ],
    },
  })
  localStorage.setItem(key(), id)
  return id
}

const plain = (n: JSONContent): string => (n.text ?? '') + (n.content?.map(plain).join('') ?? '')

/** Từ đã có trong sổ chưa (so mặt trước, không phân biệt hoa thường) */
export async function hasVocab(term: string): Promise<boolean> {
  const id = await vocabPageId(false)
  if (!id) return false
  const c = await db.contents.get(id)
  const t = term.trim().toLowerCase()
  return !!c?.doc?.content?.some((n) => n.type === 'details' && n.attrs?.card && plain(n.content?.[0] ?? {}).toLowerCase().replace(/\s{2,}.*$/, '').trim() === t)
}

export async function addVocab(v: { term: string; mean: string; type: VocabType; ipa?: string; pos?: string; ex?: string }): Promise<string> {
  const id = (await vocabPageId())!
  const c = await db.contents.get(id)
  const doc = structuredClone(c?.doc ?? { type: 'doc', content: [] })
  const content = doc.content ?? []
  // chèn trước đoạn trống cuối trang
  const last = content[content.length - 1]
  const at = last?.type === 'paragraph' && !last.content?.length ? content.length - 1 : content.length
  content.splice(at, 0, cardNode(v.term.trim(), { mean: v.mean.trim(), ipa: v.ipa, pos: v.pos, ex: v.ex, tag: v.type === 'từ vựng' ? undefined : v.type }))
  doc.content = content
  await db.contents.update(id, { doc: await validDoc(doc, { pageId: id }) })
  await db.pages.update(id, { updatedAt: Date.now() })
  notifyReplaced(id)
  notifyCardsChanged()
  return id
}
