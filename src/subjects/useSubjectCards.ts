import { useEffect, useMemo, useState } from 'react'
import type { PageMeta } from '@/db'
import { onCardsChanged } from '@/lib/flashcards'
import { buildQueue, countsOf, type Counts, type Item } from '@/review/model'
import { getSettings, limitsFor, loadItems, parentMap } from '@/review/store'
import { useDeckGraph, useLinks } from '@/links/store'
import { placeDecks, type PlaceDeck } from '@/links/model'

export interface SubjectCards {
  /** tổng số lượt ôn (thẻ × chiều) trong bộ của nơi này — gồm cả bộ liên kết, không đếm trùng */
  total: number
  /** cần ôn hôm nay theo giới hạn của bộ = nơi này */
  counts: Counts
  /** theo từng trang có thẻ nằm TRONG cây của nơi này: tổng và số cần ôn hôm nay */
  byPage: Map<string, { total: number; due: number }>
  /** các bộ hiện trong khu "Thẻ ôn tập": con trực tiếp có thẻ + bộ liên kết thẳng vào đây */
  decks: (PlaceDeck & { total: number; due: number })[]
}

/** Mọi lượt ôn, tự nạp lại khi thẻ (hoặc liên kết) đổi */
export function useCardItems() {
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    let alive = true
    let t: number | undefined
    const load = () =>
      loadItems()
        .then((x) => alive && setItems(x))
        .catch(() => alive && setItems([]))
    load()
    const off = onCardsChanged(() => {
      clearTimeout(t)
      t = window.setTimeout(load, 150)
    })
    return () => {
      alive = false
      clearTimeout(t)
      off()
    }
  }, [])
  return items
}

/** Thẻ ôn tập của một thư mục / môn: bộ thẻ = cây con ∪ bộ liên kết (cùng cách tính với trang Ôn tập) */
export function useSubjectCards(folderId: string, pages: PageMeta[] | undefined): SubjectCards | null {
  const items = useCardItems()
  const graph = useDeckGraph(pages)
  const links = useLinks(pages)
  return useMemo(() => {
    if (!items || !pages || !graph || !links) return null
    const live = new Set(pages.filter((p) => !p.trashed && !p.deleted).map((p) => p.id))
    const valid = items.filter((it) => live.has(it.pageId))
    const parentOf = parentMap(pages)
    const now = Date.now()
    const limits = limitsFor(getSettings(), now)
    const q = buildQueue(valid, { now, deck: folderId, parentOf, graph, limits })
    const dueKeys = new Set([...q.learning, ...q.main].map((it) => it.key))
    // thuộc cây thật của nơi này (không qua liên kết) → danh sách ghi chú có thẻ
    const inTree = (id: string) => {
      let cur: string | null = id
      const seen = new Set<string>()
      while (cur && !seen.has(cur)) {
        if (cur === folderId) return true
        seen.add(cur)
        cur = parentOf(cur)
      }
      return false
    }
    const byPage = new Map<string, { total: number; due: number }>()
    let total = 0
    for (const it of valid) {
      if (!graph.contains(folderId, it.pageId)) continue
      total++
      if (!inTree(it.pageId)) continue
      const b = byPage.get(it.pageId) ?? (byPage.set(it.pageId, { total: 0, due: 0 }), byPage.get(it.pageId)!)
      b.total++
      if (dueKeys.has(it.key)) b.due++
    }
    const decks = placeDecks(folderId, pages, links, graph)
      .map((d) => {
        let n = 0
        for (const it of valid) if (graph.contains(d.id, it.pageId)) n++
        // số cần ôn theo giới hạn của chính bộ đó = đúng phiên mở ra khi bấm "Ôn" ở dòng này
        const c = n ? countsOf(buildQueue(valid, { now, deck: d.id, parentOf, graph, limits })) : null
        return { ...d, total: n, due: c ? c.fresh + c.learning + c.review : 0 }
      })
      .filter((d) => d.total > 0 || d.linked)
    return { total, counts: countsOf(q), byPage, decks }
  }, [items, pages, graph, links, folderId])
}
