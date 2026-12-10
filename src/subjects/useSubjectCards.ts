import { useEffect, useState } from 'react'
import type { PageMeta } from '@/db'
import { onCardsChanged } from '@/lib/flashcards'
import { buildQueue, countsOf, type Counts, type Item } from '@/review/model'
import { getSettings, limitsFor, loadItems, parentMap } from '@/review/store'

export interface SubjectCards {
  /** tổng số lượt ôn (thẻ × chiều) trong môn */
  total: number
  /** cần ôn hôm nay theo giới hạn của bộ = thư mục môn */
  counts: Counts
  /** theo từng trang có thẻ: tổng và số cần ôn hôm nay */
  byPage: Map<string, { total: number; due: number }>
}

/** Thẻ ghi nhớ của một môn: bộ thẻ = thư mục môn (cùng cách tính với trang Ôn tập) */
export function useSubjectCards(folderId: string, pages: PageMeta[] | undefined): SubjectCards | null {
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    let alive = true
    const load = () =>
      loadItems()
        .then((x) => alive && setItems(x))
        .catch(() => alive && setItems([]))
    load()
    const off = onCardsChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [])
  const [out, setOut] = useState<SubjectCards | null>(null)
  useEffect(() => {
    if (!items || !pages) return
    const live = new Set(pages.filter((p) => !p.trashed && !p.deleted).map((p) => p.id))
    const parentOf = parentMap(pages)
    const q = buildQueue(
      items.filter((it) => live.has(it.pageId)),
      { now: Date.now(), deck: folderId, parentOf, limits: limitsFor(getSettings()) },
    )
    const byPage = new Map<string, { total: number; due: number }>()
    // thuộc môn = đi ngược lên gặp thư mục môn
    const inSubject = (id: string) => {
      let cur: string | null = id
      const seen = new Set<string>()
      while (cur && !seen.has(cur)) {
        if (cur === folderId) return true
        seen.add(cur)
        cur = parentOf(cur)
      }
      return false
    }
    let total = 0
    for (const it of items) {
      if (!live.has(it.pageId) || !inSubject(it.pageId)) continue
      total++
      const b = byPage.get(it.pageId) ?? (byPage.set(it.pageId, { total: 0, due: 0 }), byPage.get(it.pageId)!)
      b.total++
    }
    for (const it of [...q.learning, ...q.main]) {
      const b = byPage.get(it.pageId)
      if (b) b.due++
    }
    setOut({ total, counts: countsOf(q), byPage })
  }, [items, pages, folderId])
  return out
}
