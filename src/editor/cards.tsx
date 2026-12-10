import { useEffect, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { AudioLines, Layers, WandSparkles } from 'lucide-react'
import { notifyCardsChanged, type CardState } from '@/lib/flashcards'
import { navigate, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { cardBlock, cardFromSelection, clozeInline, mergeText, nextClozeNum, pageCardStats, type CardStatus } from '@/review/fromNotes'

/* Ghi chú → thẻ ôn ngay trong trình soạn:
 *  - bôi đen → "Tạo thẻ" / "Tạo thẻ điền chỗ trống" (mọi thay đổi qua lệnh trình soạn → vào thẳng Y.Doc)
 *  - hàng thông tin dưới tiêu đề: số thẻ, mức thuộc, ôn ngay; tạo thẻ từ cả trang; khung ghi âm */

/* ---------- Bôi đen → thẻ ---------- */

/** Mặt trước của thẻ chỉ có một dòng: xuống dòng mềm thành dấu cách */
const oneLine = (nodes: JSONContent[]) => mergeText(nodes.map((n) => (n.type === 'hardBreak' ? { type: 'text', text: ' ' } : n)))

/** Vị trí ngay sau khối cấp cao nhất chứa `pos` */
const afterTop = (ed: Editor, pos: number) => {
  const $p = ed.state.doc.resolve(pos)
  return $p.depth >= 1 ? $p.after(1) : ed.state.doc.content.size
}

export function canMakeCard(ed: Editor) {
  const { $from, $to, empty } = ed.state.selection
  if (empty || $from.parent.type.name === 'codeBlock') return false
  return !!ed.state.doc.textBetween($from.pos, $to.pos, ' ').trim()
}

/** Tạo thẻ từ đoạn đang bôi đen; cloze = biến đoạn đó thành chỗ trống */
export function makeCardFromSelection(ed: Editor, cloze: boolean): boolean {
  const { state } = ed
  const { from, to, $from, $to } = state.selection
  if (!canMakeCard(ed)) return false
  const same = $from.sameParent($to) && $from.parent.isTextblock

  if (cloze) {
    if (!same) {
      toast('Chọn chữ trong cùng một đoạn để tạo chỗ trống.')
      return false
    }
    const parent = $from.parent
    // Đang ở mặt trước của một thẻ → thêm chỗ trống vào chính thẻ đó
    if (parent.type.name === 'detailsSummary') {
      const n = nextClozeNum(parent.textContent)
      const detailsPos = $from.before($from.depth - 1)
      const details = state.doc.nodeAt(detailsPos)
      ed.chain()
        .focus()
        .command(({ tr }) => {
          tr.insertText('}}', to)
          tr.insertText(`{{c${n}::`, from)
          const card = details?.attrs.card as CardState | null
          // thẻ đã đặt kiểu khác (hỏi–đáp, gõ đáp án) → về thẻ điền chỗ trống
          if (details && card?.kind && card.kind !== 'cloze') {
            const { kind: _k, ...rest } = card
            tr.setNodeMarkup(detailsPos, undefined, { ...details.attrs, card: rest })
          }
          return true
        })
        .run()
      notifyCardsChanged()
      toast(`Đã thêm chỗ trống số ${n} vào thẻ.`)
      return true
    }
    const inline = (parent.content.toJSON() as JSONContent[] | undefined) ?? []
    const front = oneLine(clozeInline(inline, $from.parentOffset, $to.parentOffset, nextClozeNum(parent.textContent)))
    const block = cardBlock(front, [])
    // Đoạn văn cấp cao nhất → biến luôn thành thẻ (giữ chữ, chỉ thêm chỗ trống); còn lại chèn thẻ ngay bên dưới
    if ($from.depth === 1 && parent.type.name === 'paragraph') ed.chain().focus().insertContentAt({ from: $from.before(1), to: $from.after(1) }, block).run()
    else ed.chain().focus().insertContentAt(afterTop(ed, to), block).run()
    notifyCardsChanged()
    toast('Đã tạo thẻ điền chỗ trống. Bôi đen chữ khác trong thẻ để thêm chỗ trống.')
    return true
  }

  let front: JSONContent[]
  let back: JSONContent[]
  let needsBack = false
  if (same && $from.parent.type.name !== 'detailsSummary') {
    const r = cardFromSelection(($from.parent.content.toJSON() as JSONContent[] | undefined) ?? [], $from.parentOffset, $to.parentOffset)
    front = oneLine(r.front)
    back = r.back
    needsBack = r.needsBack
  } else {
    // Nhiều khối: khối đầu là mặt trước, phần còn lại là mặt sau
    const blocks = (state.doc.slice(from, to).content.toJSON() as JSONContent[] | undefined) ?? []
    const first = blocks.shift()
    const firstInline = first?.content?.some((c) => c.type === 'text') ? first.content : [{ type: 'text', text: state.doc.textBetween(from, to, ' ').slice(0, 200) }]
    front = oneLine(firstInline ?? [])
    back = blocks
    needsBack = !back.length
  }
  const at = afterTop(ed, to)
  ed.chain().focus().insertContentAt(at, cardBlock(front, back, { open: needsBack })).run()
  if (needsBack) {
    // con trỏ vào mặt sau để gõ câu trả lời
    const node = ed.state.doc.nodeAt(at)
    const summary = node?.firstChild
    if (node?.type.name === 'details' && summary) ed.commands.setTextSelection(at + 1 + summary.nodeSize + 2)
  }
  notifyCardsChanged()
  toast(needsBack ? 'Đã tạo thẻ — gõ câu trả lời ở mặt sau.' : 'Đã tạo thẻ ngay bên dưới.')
  return true
}

/* ---------- Hàng thông tin của trang ---------- */

export function cardsOf(doc: PMNode): CardState[] {
  const out: CardState[] = []
  doc.descendants((n) => {
    if (n.type.name === 'details' && n.attrs.card) out.push(n.attrs.card as CardState)
    return true
  })
  return out
}

/** Thẻ trong trình soạn, cập nhật khi nội dung đổi (kể cả khi chấm thẻ ở Ôn tập trên máy khác) */
export function useEditorCards(ed: Editor | null) {
  const [cards, setCards] = useState<CardState[]>(() => (ed ? cardsOf(ed.state.doc) : []))
  useEffect(() => {
    if (!ed) return
    let t: number | undefined
    const run = () => {
      clearTimeout(t)
      t = window.setTimeout(() => !ed.isDestroyed && setCards(cardsOf(ed.state.doc)), 250)
    }
    setCards(cardsOf(ed.state.doc))
    ed.on('update', run)
    return () => {
      clearTimeout(t)
      ed.off('update', run)
    }
  }, [ed])
  return cards
}

const DOT: Record<CardStatus, string> = {
  new: 'bg-foreground/25',
  learning: 'bg-amber-500',
  due: 'bg-ink',
  young: 'bg-sky-500/80',
  mature: 'bg-emerald-600',
  suspended: 'bg-foreground/10',
}
const ORDER: CardStatus[] = ['mature', 'young', 'learning', 'due', 'new', 'suspended']

export function PageMetaRow({
  pageId,
  cards,
  memoCount,
  audioOpen,
  onToggleAudio,
  onBulk,
}: {
  pageId: string
  cards: CardState[]
  memoCount: number
  audioOpen: boolean
  onToggleAudio: () => void
  onBulk: () => void
}) {
  const s = pageCardStats(cards, Date.now())
  const pct = Math.round(s.mastery * 100)
  const study = () =>
    navigate(s.due + s.fresh > 0 ? `/review/${encodeURIComponent(pageId)}` : `/review/${encodeURIComponent(pageId)}?cram=all&n=50`)
  const chip = 'flex h-7 items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs text-muted-foreground shadow-card transition-colors hover:border-foreground/20 hover:text-foreground'
  return (
    <div className="group/meta -mt-1 mb-4 flex min-h-7 flex-wrap items-center gap-1.5" contentEditable={false}>
      {s.total > 0 && (
        <button onClick={study} className={chip} title={`${s.total} thẻ · mức thuộc ${pct}% · bấm để ôn ngay thẻ của trang`}>
          <Layers className="size-3.5" />
          <span className="font-medium text-foreground tabular-nums">{s.total} thẻ</span>
          {/* thanh trạng thái: thuộc → mới */}
          <span className="flex h-1.5 w-12 overflow-hidden rounded-full bg-muted" aria-hidden>
            {ORDER.map((k) => (s.counts[k] ? <span key={k} className={DOT[k]} style={{ width: `${(s.counts[k] / s.total) * 100}%` }} /> : null))}
          </span>
          <span className="tabular-nums">thuộc {pct}%</span>
          <span className={cn('ml-0.5 rounded-full px-1.5 py-px text-[11px] leading-4 font-semibold tabular-nums', s.due ? 'bg-ink text-ink-foreground' : 'bg-muted text-foreground/70')}>
            {s.due ? `Ôn ${s.due}` : s.fresh ? `Học ${s.fresh}` : 'Ôn lại'}
          </span>
        </button>
      )}
      {memoCount > 0 && (
        <button onClick={onToggleAudio} className={cn(chip, audioOpen && 'border-ink/40 text-foreground')} aria-pressed={audioOpen} title="Dòng thời gian ghi âm của trang">
          <AudioLines className="size-3.5" />
          <span className="tabular-nums">{memoCount} ghi âm</span>
        </button>
      )}
      <button
        onClick={onBulk}
        className={cn(
          'flex h-7 items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground transition-[opacity,color] hover:bg-accent hover:text-foreground',
          // chưa có thẻ: chỉ hiện khi di chuột qua trang (máy cảm ứng thì luôn hiện)
          s.total === 0 && 'opacity-0 group-hover/doc:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        <WandSparkles className="size-3.5" /> Tạo thẻ từ trang
      </button>
    </div>
  )
}
