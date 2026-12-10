import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { CardState } from '@/lib/flashcards'
import { cardStatus } from '@/review/fromNotes'

/* Trang trí khối thẻ ghi nhớ trong trang (chỉ hiển thị, không đổi nội dung):
 *  - data-st trên khối: chấm trạng thái mới / đang học / đến hạn / đang nhớ / đã thuộc (xem index.css)
 *  - tô cú pháp {{c1::đáp án::gợi ý}} ở mặt trước: dấu ngoặc mờ đi, đáp án nổi lên */

const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g

function decorate(doc: PMNode, withStatus: boolean): DecorationSet {
  const out: Decoration[] = []
  const now = Date.now()
  doc.descendants((node, pos) => {
    if (node.type.name !== 'details' || !node.attrs.card) return true
    if (withStatus) out.push(Decoration.node(pos, pos + node.nodeSize, { 'data-st': cardStatus(node.attrs.card as CardState, now) }))
    const summary = node.firstChild
    if (summary?.type.name === 'detailsSummary' && summary.textContent.includes('{{c')) {
      const base = pos + 2
      const text = summary.textBetween(0, summary.content.size, undefined, '￼')
      for (const m of text.matchAll(CLOZE)) {
        const a = m.index
        const open = a + m[0].indexOf('::') + 2
        const ansEnd = open + m[2].length
        const end = a + m[0].length
        out.push(Decoration.inline(base + a, base + open, { class: 'cloze-tok', 'data-n': m[1] }))
        if (m[2]) out.push(Decoration.inline(base + open, base + ansEnd, { class: 'cloze-ans' }))
        out.push(Decoration.inline(base + ansEnd, base + end, { class: 'cloze-tok' }))
      }
    }
    return true
  })
  return DecorationSet.create(doc, out)
}

export const CardMarks = Extension.create<{ status: boolean }>({
  name: 'cardMarks',
  addOptions() {
    return { status: true }
  },
  addProseMirrorPlugins() {
    const status = this.options.status
    const key = new PluginKey<DecorationSet>('cardMarks')
    return [
      new Plugin({
        key,
        state: {
          init: (_, s) => decorate(s.doc, status),
          apply: (tr, old) => (tr.docChanged ? decorate(tr.doc, status) : old),
        },
        props: { decorations: (s) => key.getState(s) },
      }),
    ]
  },
})

