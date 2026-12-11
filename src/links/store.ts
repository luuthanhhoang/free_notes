import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type PageMeta } from '@/db'
import { notifyCardsChanged } from '@/lib/flashcards'
import { pageTitle, toast } from '@/lib/app'
import { deckGraph, linkIdFor, liveLinks, type DeckGraph, type Link, type LinkRel } from './model'

/* Đọc/ghi liên kết (bảng items, kind 'link'). Xem src/links/model.ts và docs/lien-ket.md. */

const parentMap = (pages: PageMeta[]) => {
  const m = new Map(pages.map((p) => [p.id, p.parentId]))
  return (id: string) => m.get(id) ?? null
}
const livePage = (pages: PageMeta[]) => {
  const ok = new Set(pages.filter((p) => !p.trashed && !p.deleted).map((p) => p.id))
  return (id: string) => ok.has(id)
}
const rawLinks = async () => (await db.items.where('kind').equals('link').toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as Partial<Link>), id: r.id }))

/** Liên kết còn hiệu lực (hai đầu còn sống) */
export async function getLinks(pages?: PageMeta[], rel: LinkRel = 'deck'): Promise<Link[]> {
  const [raw, metas] = await Promise.all([rawLinks(), pages ? Promise.resolve(pages) : db.pages.toArray()])
  return liveLinks(raw, livePage(metas), rel)
}

/** Đồ thị bộ thẻ (cây trang + liên kết) — cho các chỗ không dùng React */
export async function getDeckGraph(pages?: PageMeta[]): Promise<DeckGraph> {
  const metas = pages ?? (await db.pages.toArray())
  return deckGraph(parentMap(metas), await getLinks(metas))
}

export function useLinks(pages: PageMeta[] | undefined, rel: LinkRel = 'deck'): Link[] | undefined {
  const raw = useLiveQuery(rawLinks, [])
  return useMemo(() => (raw && pages ? liveLinks(raw, livePage(pages), rel) : undefined), [raw, pages, rel])
}

export function useDeckGraph(pages: PageMeta[] | undefined): DeckGraph | undefined {
  const links = useLinks(pages)
  return useMemo(() => (pages && links ? deckGraph(parentMap(pages), links) : undefined), [pages, links])
}

/** Liên kết bộ `to` vào nơi `from`. Trả false nếu đã có. */
export async function addLink(from: string, to: string, rel: LinkRel = 'deck'): Promise<boolean> {
  if (from === to) return false
  const id = linkIdFor(rel, from, to)
  const cur = await db.items.get(id)
  if (cur && !cur.deleted) return false
  await db.items.put({ id, kind: 'link', deleted: 0, data: { rel, from, to, createdAt: Date.now() } })
  notifyCardsChanged()
  return true
}

export async function removeLink(from: string, to: string, rel: LinkRel = 'deck') {
  const id = linkIdFor(rel, from, to)
  const cur = await db.items.get(id)
  if (!cur || cur.deleted) return
  await db.items.update(id, { deleted: 1, data: { rel, from, to } })
  notifyCardsChanged()
}

const titleOf = async (id: string) => pageTitle(await db.pages.get(id))

/** Liên kết + báo kèm Hoàn tác (dùng chung cho mọi lối vào: khu Thẻ ôn tập, menu ⋯, thả có Alt) */
export async function linkDeck(from: string, to: string) {
  const [a, b] = await Promise.all([titleOf(from), titleOf(to)])
  if (!(await addLink(from, to))) return toast(`“${b}” đã được liên kết vào “${a}”.`)
  toast(`Đã liên kết “${b}” vào “${a}”. Trang vẫn ở chỗ cũ.`, { label: 'Hoàn tác', run: () => removeLink(from, to) })
}

export async function unlinkDeck(from: string, to: string) {
  const [a, b] = await Promise.all([titleOf(from), titleOf(to)])
  await removeLink(from, to)
  toast(`Đã bỏ liên kết “${b}” khỏi “${a}”. Thẻ không bị xoá.`, { label: 'Hoàn tác', run: () => addLink(from, to) })
}
