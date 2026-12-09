import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

/* Phím tắt khối kiểu Notion:
 *   ⌘/Ctrl + Shift + ↑/↓  → đưa khối lên/xuống (mục danh sách thì đổi chỗ trong danh sách)
 *   ⌘/Ctrl + D             → nhân bản khối */

export const BLOCK_ITEMS = new Set(['listItem', 'taskItem'])

/** Khối chứa con trỏ: mục danh sách gần nhất, không thì khối cấp ngoài cùng */
export function blockAtSelection(state: EditorState): { node: PMNode; pos: number; parent: PMNode; index: number } | null {
  const sel = state.selection
  if (sel instanceof NodeSelection && sel.$from.depth === 0) {
    return { node: sel.node, pos: sel.from, parent: state.doc, index: sel.$from.index(0) }
  }
  const $from = sel.$from
  let d = $from.depth
  while (d > 0 && !BLOCK_ITEMS.has($from.node(d).type.name)) d--
  if (d === 0) d = Math.min(1, $from.depth)
  if (d === 0) return null
  return { node: $from.node(d), pos: $from.before(d), parent: $from.node(d - 1), index: $from.index(d - 1) }
}

/** Giữ con trỏ ở cùng chỗ bên trong khối sau khi khối đổi vị trí */
function keepSelection(tr: Transaction, state: EditorState, oldPos: number, newPos: number) {
  const sel = state.selection
  if (sel instanceof NodeSelection) return tr.setSelection(NodeSelection.create(tr.doc, newPos))
  const shift = newPos - oldPos
  return tr.setSelection(TextSelection.create(tr.doc, sel.anchor + shift, sel.head + shift))
}

export function moveBlock(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, dir: -1 | 1) {
  const b = blockAtSelection(state)
  if (!b) return false
  const { node, pos, parent, index } = b
  const target = index + dir
  if (target < 0 || target >= parent.childCount) return true // đã ở đầu/cuối: nuốt phím để không chọn văn bản
  if (!dispatch) return true
  const neighbor = parent.child(target)
  const tr = state.tr.delete(pos, pos + node.nodeSize)
  const newPos = dir < 0 ? pos - neighbor.nodeSize : pos + neighbor.nodeSize
  tr.insert(newPos, node)
  dispatch(keepSelection(tr, state, pos, newPos).scrollIntoView())
  return true
}

export function duplicateBlock(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined) {
  const b = blockAtSelection(state)
  if (!b) return false
  if (!dispatch) return true
  const at = b.pos + b.node.nodeSize
  const tr = state.tr.insert(at, b.node)
  dispatch(keepSelection(tr, state, b.pos, at).scrollIntoView())
  return true
}

export const BlockKeys = Extension.create({
  name: 'blockKeys',
  addKeyboardShortcuts() {
    const run = (fn: (s: EditorState, d: (tr: Transaction) => void) => boolean) => () => fn(this.editor.state, this.editor.view.dispatch)
    return {
      'Mod-Shift-ArrowUp': run((s, d) => moveBlock(s, d, -1)),
      'Mod-Shift-ArrowDown': run((s, d) => moveBlock(s, d, 1)),
      'Mod-d': run(duplicateBlock),
    }
  },
})
