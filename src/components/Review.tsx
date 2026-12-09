import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Layers, Loader2, PartyPopper } from 'lucide-react'
import { GRADES, collectCards, intervalLabel, isDue, notifyCardsChanged, saveCard, schedule, type Flashcard, type Grade } from '@/lib/flashcards'
import { notifyReplaced } from '@/lib/versions'
import { openPage, pageTitle, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ReadOnlyDoc } from '@/editor/DocView'
import { PageIcon } from './shell'

/** Phiên ôn tập: lần lượt các thẻ đến hạn, tự chấm điểm → lịch ôn tiếp theo */
export default function Review({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const pages = usePages()
  const [all, setAll] = useState<Flashcard[] | null>(null)
  const [queue, setQueue] = useState<Flashcard[]>([])
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)

  useEffect(() => {
    if (!open) return
    setAll(null)
    setDone(0)
    setShown(false)
    collectCards().then((cards) => {
      setAll(cards)
      // Thẻ quá hạn lâu nhất trước, thẻ mới sau
      const due = cards.filter((c) => isDue(c.card)).sort((a, b) => (a.card.due || Infinity) - (b.card.due || Infinity))
      setQueue(due.slice(0, 200))
    })
  }, [open])

  const cur = queue[0]
  const meta = cur && pages?.find((p) => p.id === cur.pageId)

  const grade = useCallback(
    async (g: Grade) => {
      if (!cur) return
      const card = schedule(cur.card, g)
      await saveCard(cur.pageId, card)
      notifyReplaced(cur.pageId)
      setAll((prev) => prev?.map((c) => (c.card.id === card.id ? { ...c, card } : c)) ?? prev)
      setShown(false)
      setDone((d) => d + 1)
      // “Học lại” → quay lại cuối hàng trong phiên này
      setQueue((q) => (g === 1 ? [...q.slice(1), { ...cur, card }] : q.slice(1)))
    },
    [cur],
  )

  useEffect(() => {
    if (!open || !cur) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (!shown && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setShown(true)
      } else if (shown && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        grade(Number(e.key) as Grade)
      } else if (shown && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        grade(3)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, cur, shown, grade])

  const close = (o: boolean) => {
    if (!o) notifyCardsChanged()
    onOpenChange(o)
  }

  const nextDue = useMemo(() => {
    const later = (all ?? []).map((c) => c.card.due).filter((d) => d > Date.now())
    return later.length ? Math.min(...later) : null
  }, [all])

  const total = done + queue.length

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[min(44rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <div className="border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 font-heading text-xl">
            <Layers className="size-5 text-ink" /> Ôn tập
          </DialogTitle>
          <DialogDescription className="mt-0.5">
            {all === null ? 'Đang tìm thẻ…' : `${all.length} thẻ trong ghi chú · ${queue.length} thẻ cần ôn bây giờ`}
          </DialogDescription>
          {total > 0 && (
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} />
            </div>
          )}
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          {all === null ? (
            <Loader2 className="mx-auto my-16 size-6 animate-spin text-muted-foreground" />
          ) : !cur ? (
            <Empty hasCards={all.length > 0} done={done} nextDue={nextDue} onClose={() => close(false)} />
          ) : (
            <div className="px-6 py-6 sm:px-10">
              {meta && (
                <button
                  onClick={() => {
                    close(false)
                    openPage(meta.id)
                  }}
                  className="mb-4 inline-flex items-center gap-1.5 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <PageIcon meta={meta} size={12} /> {pageTitle(meta)} <ArrowUpRight className="size-3" />
                </button>
              )}
              <div key={cur.card.id + done} className="rounded-2xl border bg-card px-6 py-7 shadow-card">
                <div className="text-[1.15rem] font-medium [&_.doc-prose]:text-[1.15rem]">
                  <ReadOnlyDoc content={{ type: 'doc', content: [{ type: 'paragraph', content: cur.front }] }} />
                </div>
                {shown && (
                  <div className="mt-5 border-t border-dashed pt-5 animate-in fade-in-0 slide-in-from-top-1">
                    {cur.back.length ? <ReadOnlyDoc content={{ type: 'doc', content: cur.back }} /> : <p className="text-sm text-muted-foreground">(Mặt sau trống)</p>}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {cur && (
          <div className="border-t px-5 py-3">
            {!shown ? (
              <Button className="w-full" size="lg" onClick={() => setShown(true)}>
                Hiện đáp án <Kbd className="ml-1 bg-white/15 text-inherit">Space</Kbd>
              </Button>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {GRADES.map(({ g, label, key, tone }) => (
                  <button
                    key={g}
                    onClick={() => grade(g)}
                    className="flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2 transition-colors hover:bg-accent"
                  >
                    <span className={cn('text-sm font-semibold', tone)}>{label}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {intervalLabel(cur.card, g)} · <span className="font-mono">{key}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Empty({ hasCards, done, nextDue, onClose }: { hasCards: boolean; done: number; nextDue: number | null; onClose: () => void }) {
  if (!hasCards) {
    return (
      <div className="mx-auto max-w-md px-6 py-12 text-center">
        <Layers className="mx-auto size-9 text-ink/70" strokeWidth={1.5} />
        <h3 className="mt-3 font-heading text-lg font-semibold">Chưa có thẻ ghi nhớ nào</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Trong một trang, gõ <Kbd>/</Kbd> rồi chọn <b>Thẻ ghi nhớ</b>: dòng tiêu đề là câu hỏi, phần bên trong là câu trả lời. Khối thu gọn có sẵn cũng
          biến thành thẻ được, qua menu <b>⋮⋮</b> bên trái khối.
        </p>
        <Button variant="outline" className="mt-5" onClick={onClose}>
          Đã hiểu
        </Button>
      </div>
    )
  }
  const when = nextDue
    ? new Date(nextDue).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', weekday: 'long', day: 'numeric', month: 'numeric' })
    : null
  return (
    <div className="mx-auto max-w-md px-6 py-12 text-center">
      <PartyPopper className="mx-auto size-9 text-ink/80" strokeWidth={1.5} />
      <h3 className="mt-3 font-heading text-lg font-semibold">{done ? `Xong! Bạn đã ôn ${done} thẻ` : 'Không có thẻ nào đến hạn'}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{when ? `Lượt ôn tiếp theo: ${when}.` : 'Hẹn bạn lần sau.'}</p>
      <Button variant="outline" className="mt-5" onClick={onClose}>
        Đóng
      </Button>
    </div>
  )
}
