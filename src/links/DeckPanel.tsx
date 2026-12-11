import { useState } from 'react'
import { ChevronDown, FileUp, Layers, Link2, Play, Plus, Unlink } from 'lucide-react'
import type { PageMeta } from '@/db'
import { goReview, openPage, pageTitle, toast, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PageIcon } from '@/components/shell'
import { createEmptyDeck } from '@/review/deckImport'
import { ImportDeckDialog } from '@/review/ImportDeck'
import { useSubjectCards } from '@/subjects/useSubjectCards'
import { openLinkPicker } from './open'
import { unlinkDeck } from './store'

/* Khu "Thẻ ôn tập" ở thư mục và môn học: số cần ôn, Ôn ngay, danh sách bộ (con + liên kết),
 * Liên kết bộ thẻ / Tạo bộ thẻ ở đây / Nhập bộ Anki-CSV vào đây. Một khu dùng chung → cùng chữ, cùng chỗ. */

const SHOW = 5

export default function DeckPanel({ place, kind = 'folder', className }: { place: PageMeta; kind?: 'folder' | 'subject'; className?: string }) {
  const pages = usePages()
  const cards = useSubjectCards(place.id, pages)
  const [all, setAll] = useState(false)
  const [importing, setImporting] = useState(false)
  const byId = new Map((pages ?? []).map((p) => [p.id, p]))
  const name = pageTitle(place)

  const due = cards ? cards.counts.fresh + cards.counts.learning + cards.counts.review : 0
  const decks = cards?.decks ?? []
  const shown = all ? decks : decks.slice(0, SHOW)
  const empty = cards && !decks.length

  const createHere = async () => {
    const id = await createEmptyDeck(`Thẻ ${name}`.trim(), place.id)
    openPage(id)
    toast('Đã tạo bộ thẻ trong thư mục này. Gõ câu hỏi ở dòng đầu thẻ, câu trả lời bên trong.')
  }

  const actions = (
    <div className="flex flex-wrap items-center gap-1">
      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => void openLinkPicker('deck', place.id)}>
        <Link2 /> Liên kết bộ thẻ
      </Button>
      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => void createHere()}>
        <Plus /> Tạo bộ thẻ ở đây
      </Button>
      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setImporting(true)}>
        <FileUp /> Nhập bộ Anki/CSV vào đây
      </Button>
    </div>
  )

  return (
    <section aria-label="Thẻ ôn tập" className={cn('rounded-2xl border bg-card shadow-card', className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink-soft text-ink">
            <Layers className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-medium">Thẻ ôn tập</h2>
            <p className="truncate text-xs text-muted-foreground tabular-nums">
              {!cards
                ? 'Đang đếm thẻ…'
                : empty
                  ? kind === 'subject'
                    ? 'Không gian này chưa có bộ thẻ nào.'
                    : 'Chưa có bộ thẻ nào ở đây.'
                  : `${due ? `${due} cần ôn hôm nay` : 'Đã ôn xong hôm nay'} · ${cards.total} thẻ trong ${decks.length} bộ`}
            </p>
          </div>
        </div>
        {!empty && (
          <Button size="sm" className="rounded-full" disabled={!due} onClick={() => goReview(place.id)}>
            <Play className="fill-current" /> {due ? `Ôn ngay · ${due}` : 'Không còn thẻ'}
          </Button>
        )}
      </div>

      {shown.length > 0 && (
        <ul className="border-t">
          {shown.map((d, i) => {
            const p = byId.get(d.id)
            if (!p) return null
            const inner = d.inner.map((id) => pageTitle(byId.get(id))).filter(Boolean)
            return (
              <li key={d.id} className={cn('group flex items-center gap-2 px-4 py-2', i && 'border-t border-border/60')}>
                <PageIcon meta={p} size={15} />
                <button onClick={() => openPage(p.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium hover:underline">{pageTitle(p)}</span>
                    {d.linked && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[11px] text-muted-foreground" title="Bộ được liên kết vào đây — trang vẫn ở chỗ cũ">
                        <Link2 className="size-3" /> liên kết
                      </span>
                    )}
                  </span>
                  {inner.length > 0 && (
                    <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <Link2 className="size-3 shrink-0" /> gồm {inner.join(', ')}
                    </span>
                  )}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{d.total} thẻ</span>
                <Button size="sm" variant={d.due ? 'secondary' : 'ghost'} disabled={!d.due} onClick={() => goReview(d.id)} className="w-16 shrink-0 tabular-nums">
                  {d.due ? `Ôn ${d.due}` : 'Xong'}
                </Button>
                {d.linked ? (
                  <button
                    onClick={() => void unlinkDeck(place.id, d.id)}
                    className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    aria-label={`Bỏ liên kết “${pageTitle(p)}” khỏi “${name}”`}
                    title="Bỏ liên kết (thẻ không bị xoá)"
                  >
                    <Unlink className="size-3.5" />
                  </button>
                ) : (
                  <span className="size-8 shrink-0" aria-hidden />
                )}
              </li>
            )
          })}
          {decks.length > SHOW && (
            <li className="border-t border-border/60">
              <button onClick={() => setAll((a) => !a)} className="flex w-full items-center justify-center gap-1 py-2 text-xs text-muted-foreground hover:text-foreground">
                {all ? 'Thu gọn' : `Xem cả ${decks.length} bộ`} <ChevronDown className={cn('size-3.5 transition-transform', all && 'rotate-180')} />
              </button>
            </li>
          )}
        </ul>
      )}

      <div className="border-t px-2 py-1.5">{actions}</div>
      {importing && <ImportDeckDialog parentId={place.id} placeTitle={name} onClose={() => setImporting(false)} />}
    </section>
  )
}
