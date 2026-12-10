import { useEffect, useMemo, useState } from 'react'
import type { JSONContent } from '@tiptap/react'
import { onCardsChanged } from '@/lib/flashcards'
import { pageTitle, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import type { PageMeta } from '@/db'
import { ReadOnlyDoc } from '@/editor/DocView'
import { MIN, dayNum, type Sched } from './fsrs'
import { ALL, bucketOf, plain, renderCloze, stripCloze, type Bucket, type Item } from './model'
import { loadItems } from './store'

/* Mảnh giao diện dùng chung của Ôn tập */

/** Mọi lượt ôn + trang, tự nạp lại khi thẻ đổi */
export function useReviewData() {
  const pages = usePages()
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    let alive = true
    let t: number | undefined
    const load = () => loadItems().then((x) => alive && setItems(x))
    load()
    const off = onCardsChanged(() => {
      clearTimeout(t)
      t = window.setTimeout(load, 150)
    })
    return () => {
      alive = false
      off()
      clearTimeout(t)
    }
  }, [])
  return { items, pages }
}

export function useDeckName(pages: PageMeta[] | undefined) {
  return useMemo(() => {
    const m = new Map((pages ?? []).map((p) => [p.id, p]))
    return (deck: string) => (deck === ALL ? 'Tất cả thẻ' : deck.startsWith('#') ? deck : pageTitle(m.get(deck)))
  }, [pages])
}

/* ---------- Mặt thẻ ---------- */

/** Nội dung mặt trước / sau theo kiểu thẻ */
export function faces(it: Item, revealed: boolean): { q: JSONContent[]; a: JSONContent[] | null } {
  const para = (c: JSONContent[]): JSONContent[] => [{ type: 'paragraph', content: c }]
  if (it.kind === 'cloze') {
    const n = it.cloze ?? 1
    return { q: para(renderCloze(it.front, n, revealed)), a: revealed ? it.back : null }
  }
  if (it.ord === 'r') return { q: it.back, a: revealed ? para(it.front) : null }
  return { q: para(it.front), a: revealed ? it.back : null }
}

export function Face({ content, className }: { content: JSONContent[]; className?: string }) {
  const key = useMemo(() => JSON.stringify(content), [content])
  if (!content.length || !plain(content).trim()) {
    if (!content.some((n) => n.type !== 'paragraph')) return <p className={cn('text-sm text-muted-foreground', className)}>(Trống)</p>
  }
  return (
    <div className={className}>
      <ReadOnlyDoc key={key} content={{ type: 'doc', content }} />
    </div>
  )
}

/** Một dòng chữ tóm tắt thẻ (danh sách, duyệt) */
export const summaryText = (it: Item) => stripCloze(plain(it.front)).replace(/\s+/g, ' ').trim() || '(Mặt trước trống)'
export const backText = (it: Item) => plain(it.back).replace(/\s+/g, ' ').trim()

/* ---------- Nhãn trạng thái, cờ ---------- */

export const BUCKET: Record<Bucket, { label: string; dot: string }> = {
  new: { label: 'Mới', dot: 'bg-ink' },
  learning: { label: 'Đang học', dot: 'bg-amber-500' },
  young: { label: 'Đang nhớ', dot: 'bg-emerald-400' },
  mature: { label: 'Nhớ lâu', dot: 'bg-emerald-600 dark:bg-emerald-500' },
  suspended: { label: 'Tạm ngưng', dot: 'bg-muted-foreground/50' },
}

export function StateBadge({ s, className }: { s: Sched; className?: string }) {
  const b = BUCKET[bucketOf(s)]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', className)}>
      <span className={cn('size-1.5 rounded-full', b.dot)} />
      {b.label}
    </span>
  )
}

export const FLAGS: { n: 1 | 2 | 3 | 4; label: string; cls: string }[] = [
  { n: 1, label: 'Đỏ', cls: 'text-red-500' },
  { n: 2, label: 'Cam', cls: 'text-orange-500' },
  { n: 3, label: 'Xanh lá', cls: 'text-emerald-500' },
  { n: 4, label: 'Xanh dương', cls: 'text-sky-500' },
]
export const flagCls = (n?: number) => FLAGS.find((f) => f.n === n)?.cls ?? ''

/** Số mới · đang học · đến hạn (màu như Anki, dịu hơn) */
export function Counts({ fresh, learning, review, className, active }: { fresh: number; learning: number; review: number; className?: string; active?: 'fresh' | 'learning' | 'review' }) {
  const cell = (n: number, cls: string, k: string) => (
    <span className={cn('min-w-6 text-right tabular-nums', n ? cls : 'text-muted-foreground/40', active === k && 'underline decoration-2 underline-offset-4')}>{n}</span>
  )
  return (
    <span className={cn('inline-flex items-center gap-3 text-sm font-medium', className)}>
      {cell(fresh, 'text-ink', 'fresh')}
      {cell(learning, 'text-amber-600 dark:text-amber-400', 'learning')}
      {cell(review, 'text-emerald-600 dark:text-emerald-400', 'review')}
    </span>
  )
}

/** "hôm nay", "mai", "3 ngày nữa", "quá hạn 2 ngày" */
export function dueLabel(s: Sched, now = Date.now()) {
  if (s.susp) return 'Tạm ngưng'
  if (!s.st) return 'Mới'
  if (s.st === 1 || s.st === 3) {
    const m = Math.round((s.due - now) / MIN)
    return m <= 0 ? 'Đến hạn' : m < 60 ? `${m} phút nữa` : 'Hôm nay'
  }
  const d = dayNum(s.due) - dayNum(now)
  if (d < 0) return `Quá hạn ${-d} ngày`
  if (d === 0) return 'Hôm nay'
  if (d === 1) return 'Ngày mai'
  if (d < 31) return `${d} ngày nữa`
  if (d < 365) return `${Math.round(d / 30)} tháng nữa`
  return `${(d / 365).toFixed(1).replace('.', ',')} năm nữa`
}

export const fmtPct = (x: number) => `${Math.round(x * 100)}%`
export const fmtMinutes = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} giây` : `${Math.round(ms / 60_000)} phút`)
