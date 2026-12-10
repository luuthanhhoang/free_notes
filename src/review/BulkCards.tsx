import { useMemo, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import { Check, Layers, WandSparkles } from 'lucide-react'
import { cardsInDoc, notifyCardsChanged } from '@/lib/flashcards'
import { toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SOURCE_LABEL, cardBlock, defaultPicked, extractCards, inlineText, type Candidate, type Source } from './fromNotes'
import { plain } from './model'

/* Tạo thẻ hàng loạt từ cả trang: xem trước, bỏ chọn từng thẻ, rồi chèn vào cuối trang (qua trình soạn → Y.Doc). */

const SECTION = 'Thẻ ôn tập'
const SOURCES: Source[] = ['line', 'list', 'heading']

export default function BulkCardsDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const cands = useMemo(() => {
    const doc = editor.getJSON()
    const existing = cardsInDoc('', doc).map((c) => plain(c.front).trim())
    return extractCards(doc, { existing })
  }, [editor])
  const [picked, setPicked] = useState(() => new Set(cands.filter(defaultPicked).map((c) => c.key)))
  const [hidden, setHidden] = useState<Set<Source>>(new Set())
  const shown = cands.filter((c) => !hidden.has(c.source))
  const chosen = shown.filter((c) => picked.has(c.key))
  const bySource = (s: Source) => cands.filter((c) => c.source === s)

  const toggle = (k: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })
  const toggleSource = (s: Source) =>
    setHidden((h) => {
      const n = new Set(h)
      if (n.has(s)) n.delete(s)
      else n.add(s)
      return n
    })
  const allOn = shown.length > 0 && shown.every((c) => picked.has(c.key))

  const insert = () => {
    if (!chosen.length) return
    const blocks: JSONContent[] = chosen.map((c) => cardBlock(c.front, c.back))
    const doc = editor.state.doc
    const last = doc.lastChild
    // Gom vào mục "Thẻ ôn tập" ở cuối trang (đã có thì nối tiếp)
    const hasSection = doc.content.content.some((n) => n.type.name === 'heading' && n.textContent.trim() === SECTION)
    const head: JSONContent[] = hasSection ? [] : [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: SECTION }] }]
    const emptyTail = last?.type.name === 'paragraph' && last.content.size === 0
    const at = emptyTail ? doc.content.size - last!.nodeSize : doc.content.size
    editor
      .chain()
      .insertContentAt(emptyTail ? { from: at, to: doc.content.size } : at, [...head, ...blocks, { type: 'paragraph' }])
      .run()
    notifyCardsChanged()
    onClose()
    requestAnimationFrame(() => {
      const dom = editor.view.nodeDOM(at) as HTMLElement | null
      dom?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    })
    toast(`Đã thêm ${chosen.length} thẻ vào cuối trang.`)
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[min(44rem,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WandSparkles className="size-4 text-ink" /> Tạo thẻ từ trang
          </DialogTitle>
          <DialogDescription>
            Mỗi dòng “thuật ngữ — định nghĩa”, mỗi ý có ý con, mỗi tiêu đề kèm nội dung thành một thẻ. Bỏ chọn thẻ không cần rồi chèn vào cuối trang.
          </DialogDescription>
        </DialogHeader>

        {cands.length === 0 ? (
          <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            <Layers className="mx-auto mb-2 size-5" />
            Chưa thấy ý nào để tạo thẻ. Thử viết dạng <span className="font-medium text-foreground">Thuật ngữ — định nghĩa</span>, danh sách có ý con, hoặc
            tiêu đề kèm đoạn giải thích.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {SOURCES.map((s) => {
                const n = bySource(s).length
                if (!n) return null
                const on = !hidden.has(s)
                return (
                  <button
                    key={s}
                    onClick={() => toggleSource(s)}
                    aria-pressed={on}
                    className={cn(
                      'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
                      on ? 'border-foreground/20 bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {on && <Check className="size-3" />}
                    {SOURCE_LABEL[s]} <span className="tabular-nums text-muted-foreground">{n}</span>
                  </button>
                )
              })}
              <button
                onClick={() => setPicked((p) => (allOn ? new Set([...p].filter((k) => !shown.some((c) => c.key === k))) : new Set([...p, ...shown.map((c) => c.key)])))}
                className="ml-auto h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {allOn ? 'Bỏ chọn hết' : 'Chọn hết'}
              </button>
            </div>
            <ul className="thin-scroll -mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
              {shown.map((c) => (
                <Row key={c.key} c={c} on={picked.has(c.key)} onToggle={() => toggle(c.key)} />
              ))}
            </ul>
          </>
        )}

        <DialogFooter className="items-center">
          <span className="mr-auto text-xs text-muted-foreground max-sm:hidden">Thẻ mới vào lịch ôn ngay; sửa thẻ trong trang như ghi chú.</span>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={insert} disabled={!chosen.length}>
            <Layers /> Chèn {chosen.length} thẻ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Row({ c, on, onToggle }: { c: Candidate; on: boolean; onToggle: () => void }) {
  return (
    <li>
      <label
        className={cn(
          'flex cursor-pointer gap-3 rounded-xl border px-3 py-2.5 transition-colors',
          on ? 'border-ink/30 bg-ink/[0.03]' : 'border-transparent bg-muted/40 opacity-70 hover:opacity-100',
        )}
      >
        <input type="checkbox" checked={on} onChange={onToggle} className="mt-0.5 size-4 shrink-0 accent-[var(--ink)]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{inlineText(c.front).replaceAll('￼', '…')}</span>
            {c.exists ? (
              <span className="shrink-0 text-[11px] text-muted-foreground">đã có thẻ</span>
            ) : c.covers ? (
              <span className="shrink-0 text-[11px] text-muted-foreground">trùng thẻ bên dưới</span>
            ) : (
              <span className="shrink-0 text-[11px] text-muted-foreground">{SOURCE_LABEL[c.source]}</span>
            )}
          </span>
          <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">{c.backText || '—'}</span>
        </span>
      </label>
    </li>
  )
}
