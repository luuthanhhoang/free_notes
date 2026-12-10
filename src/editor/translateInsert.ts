import type { Editor } from '@tiptap/react'
import { Mapping } from '@tiptap/pm/transform'
import type { ResolvedPos } from '@tiptap/pm/model'
import { toast } from '@/lib/app'
import { googleTranslateUrl, translate } from '@/lookup/translate'
import { textColor } from './extensions'

/* “Dịch khối này” / “Dịch đoạn đã chọn”: dịch rồi chèn bản dịch (chữ xám) ngay bên dưới. */

const SKIP_INTO = new Set(['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem'])

/** Vị trí ngay sau khối chứa `$pos`: sau khối cấp cao nhất, riêng danh sách thì sau đoạn trong mục danh sách */
export function insertPosAfter($pos: ResolvedPos): number {
  for (let d = 1; d <= $pos.depth; d++) {
    if (SKIP_INTO.has($pos.node(d).type.name)) continue
    return $pos.after(d)
  }
  return $pos.depth >= 1 ? $pos.after(1) : $pos.pos
}

export async function translateRangeBelow(editor: Editor, from: number, to: number) {
  const { state } = editor
  const text = state.doc.textBetween(from, to, '\n', ' ').trim()
  if (!text) return
  const at = insertPosAfter(state.doc.resolve(to))
  // vị trí chèn đi theo mọi thay đổi xảy ra trong lúc chờ mạng (gõ tiếp, đồng bộ)
  const mapping = new Mapping()
  const track = ({ transaction }: { transaction: { docChanged: boolean; mapping: Mapping } }) => transaction.docChanged && mapping.appendMapping(transaction.mapping)
  editor.on('transaction', track)
  const pending = setTimeout(() => toast('Đang dịch…'), 600)
  try {
    const r = await translate(text)
    if (editor.isDestroyed) return
    if (!r) {
      toast('Chưa dịch được lúc này.', { label: 'Mở Google Dịch', run: () => window.open(googleTranslateUrl(text), '_blank', 'noopener') })
      return
    }
    const color = { type: 'textStyle', attrs: { color: textColor('gray') } }
    const paras = r.text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => ({ type: 'paragraph', content: [{ type: 'text', text: l, marks: [color] }] }))
    const pos = mapping.map(at, 1)
    editor.chain().insertContentAt(Math.min(pos, editor.state.doc.content.size), paras).run()
  } finally {
    clearTimeout(pending)
    editor.off('transaction', track)
  }
}
