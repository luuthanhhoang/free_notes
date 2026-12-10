import { useState } from 'react'
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react'
import { Brackets, Loader2 } from 'lucide-react'
import { buildExtensions } from '@/editor/DocView'
import { cardsInDoc, type CardKind } from '@/lib/flashcards'
import { db } from '@/db'
import { toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { clozeNums, expand, plain, type Item } from './model'
import { flush, queueNote, saveCardContent } from './store'

/* Sửa nhanh thẻ đang ôn / đang xem: mặt trước, mặt sau, kiểu thẻ, nhãn.
 * Dùng đúng bộ khối của trình soạn nên không làm mất định dạng (ảnh, công thức, bảng…). */

export const KINDS: { id: CardKind; label: string; hint: string }[] = [
  { id: 'basic', label: 'Cơ bản', hint: 'Hỏi → đáp' },
  { id: 'reverse', label: 'Hai chiều', hint: 'Thêm thẻ đáp → hỏi' },
  { id: 'type', label: 'Gõ đáp án', hint: 'Gõ rồi so đáp án' },
  { id: 'cloze', label: 'Điền chỗ trống', hint: '{{c1::…}} ở mặt trước' },
]

/** Mặt trước là một dòng chữ (khối tiêu đề chỉ nhận chữ) */
function frontFrom(ed: Editor): JSONContent[] {
  const out: JSONContent[] = []
  ed.getJSON().content?.forEach((block, i) => {
    if (i > 0 && out.length) out.push({ type: 'text', text: ' ' })
    const walk = (n: JSONContent) => {
      if (n.type === 'text' && n.text) out.push(n.marks?.length ? { type: 'text', text: n.text, marks: n.marks.filter((m) => m.type !== 'link') } : { type: 'text', text: n.text })
      else n.content?.forEach(walk)
    }
    walk(block)
  })
  return out
}

export default function EditCard({ item, onClose, onSaved }: { item: Item; onClose: () => void; onSaved?: (it: Item) => void }) {
  const [kind, setKind] = useState<CardKind>(item.kind)
  const [tags, setTags] = useState(item.tags.join(', '))
  const [busy, setBusy] = useState(false)
  const props = { attributes: { class: 'doc-prose outline-none min-h-[2.5rem] px-3.5 py-2.5' } }
  const front = useEditor({ extensions: buildExtensions(true), content: { type: 'doc', content: [{ type: 'paragraph', content: item.front }] }, editorProps: props, immediatelyRender: true })
  const back = useEditor({
    extensions: buildExtensions(true),
    content: { type: 'doc', content: item.back.length ? item.back : [{ type: 'paragraph' }] },
    editorProps: { attributes: { class: 'doc-prose outline-none min-h-[6rem] px-3.5 py-2.5' } },
    immediatelyRender: true,
  })

  /** Bọc chữ đang chọn thành chỗ trống mới {{cN::…}} */
  const addCloze = () => {
    if (!front) return
    const n = Math.max(0, ...clozeNums(frontFrom(front))) + 1
    const { from, to, empty } = front.state.selection
    const text = empty ? 'đáp án' : front.state.doc.textBetween(from, to)
    front.chain().focus().insertContentAt({ from, to }, `{{c${n}::${text}}}`).run()
    setKind('cloze')
  }

  const save = async () => {
    if (!front || !back) return
    setBusy(true)
    try {
      const f = frontFrom(front)
      const b = back.getJSON().content ?? []
      if (kind === 'cloze' && !clozeNums(f).length) {
        toast('Thẻ điền chỗ trống cần ít nhất một {{c1::…}} ở mặt trước. Chọn chữ rồi bấm “Tạo chỗ trống”.')
        setBusy(false)
        return
      }
      const ok = await saveCardContent(item.pageId, item.cardId, f, b)
      if (!ok) {
        toast('Không tìm thấy thẻ này trong trang — có thể nó vừa bị xoá.')
        return onClose()
      }
      const nextTags = tags
        .split(/[,;]/)
        .map((t) => t.trim().replace(/^#/, '').toLowerCase())
        .filter(Boolean)
      queueNote(item.pageId, item.cardId, { kind, tags: nextTags })
      await flush()
      const c = await db.contents.get(item.pageId)
      const card = c?.doc && cardsInDoc(item.pageId, c.doc).find((x) => x.card.id === item.cardId)
      const updated = card && expand(card).find((x) => x.key === item.key)
      if (updated) onSaved?.(updated)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col gap-4 overflow-hidden sm:max-w-xl" onKeyDown={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Sửa thẻ</DialogTitle>
          <DialogDescription>Thay đổi được lưu thẳng vào trang chứa thẻ.</DialogDescription>
        </DialogHeader>
        <div className="thin-scroll -mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">Mặt trước</label>
              <button onClick={addCloze} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                <Brackets className="size-3.5" /> Tạo chỗ trống
              </button>
            </div>
            <div className="rounded-xl border bg-background focus-within:border-ink/40 focus-within:ring-4 focus-within:ring-ink-soft">
              <EditorContent editor={front} />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Mặt sau</label>
            <div className="rounded-xl border bg-background focus-within:border-ink/40 focus-within:ring-4 focus-within:ring-ink-soft">
              <EditorContent editor={back} />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Kiểu thẻ</label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  onClick={() => setKind(k.id)}
                  className={cn(
                    'rounded-lg border px-2.5 py-2 text-left transition-colors hover:bg-accent',
                    kind === k.id && 'border-ink/50 bg-ink-soft hover:bg-ink-soft',
                  )}
                >
                  <div className="text-sm font-medium">{k.label}</div>
                  <div className="text-[11px] leading-tight text-muted-foreground">{k.hint}</div>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="card-tags">
              Nhãn <span className="font-normal">(ngăn bởi dấu phẩy)</span>
            </label>
            <input
              id="card-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="ielts, chương 3"
              className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
            />
            {!!plain(item.front).match(/#[\p{L}\d_-]{2,}/u) && <p className="mt-1 text-[11px] text-muted-foreground">Các #hashtag trong nội dung cũng được tính là nhãn.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Lưu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
