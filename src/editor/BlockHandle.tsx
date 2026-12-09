import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import { Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/* Tay nắm khối kiểu Notion: rê chuột vào một khối → hiện “+” và “⋮⋮” ở lề trái.
 * Kéo “⋮⋮” để đổi chỗ khối (từng mục danh sách cũng kéo riêng được), bấm để mở menu. */

const LISTS = new Set(['bulletList', 'orderedList', 'taskList'])
const ITEMS = new Set(['listItem', 'taskItem'])
const HANDLE_W = 46

interface Block {
  pos: number
  node: PMNode
  dom: HTMLElement
}

/** Tìm khối nằm ở toạ độ y: khối cấp cao nhất, hoặc từng mục bên trong danh sách */
function findBlock(editor: Editor, y: number): Block | null {
  const { view } = editor
  const pick = (parent: PMNode, start: number): Block | null => {
    let found: Block | null = null
    let nearest: { b: Block; d: number } | null = null
    parent.forEach((node, offset) => {
      if (found) return
      const pos = start + offset
      const dom = view.nodeDOM(pos)
      if (!(dom instanceof HTMLElement)) return
      const r = dom.getBoundingClientRect()
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
      if (d > 0) {
        if (!nearest || d < nearest.d) nearest = { b: { pos, node, dom }, d }
        return
      }
      if (LISTS.has(node.type.name)) {
        found = pick(node, pos + 1) ?? { pos, node, dom }
        return
      }
      if (ITEMS.has(node.type.name)) {
        // Mục có danh sách lồng bên trong → ưu tiên mục con dưới con trỏ
        let inner: Block | null = null
        node.forEach((child, o) => {
          if (inner || !LISTS.has(child.type.name)) return
          const cdom = view.nodeDOM(pos + 1 + o)
          if (cdom instanceof HTMLElement) {
            const cr = cdom.getBoundingClientRect()
            if (y >= cr.top && y <= cr.bottom) inner = pick(child, pos + 1 + o + 1)
          }
        })
        found = inner ?? { pos, node, dom }
        return
      }
      found = { pos, node, dom }
    })
    // Khoảng trống giữa hai khối (lề) → lấy khối gần nhất, chỉ ở cấp ngoài cùng
    return found ?? (start === 0 && nearest ? (nearest as { b: Block }).b : null)
  }
  return pick(view.state.doc, 0)
}

export function BlockHandle({ editor, container }: { editor: Editor; container: RefObject<HTMLDivElement | null> }) {
  const [block, setBlock] = useState<Block | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const frozen = useRef(false)
  frozen.current = menuOpen || dragging

  useEffect(() => {
    let raf = 0
    const onMove = (e: MouseEvent) => {
      if (frozen.current) return
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const box = container.current?.getBoundingClientRect()
        if (!box || !editor.isEditable || editor.isDestroyed) return setBlock(null)
        const inside = e.clientX >= box.left - HANDLE_W - 24 && e.clientX <= box.right + 24 && e.clientY >= box.top && e.clientY <= box.bottom
        if (!inside) return setBlock(null)
        const b = findBlock(editor, e.clientY)
        setBlock((prev) => (prev && b && prev.pos === b.pos && prev.dom === b.dom ? prev : b))
      })
    }
    // Đang gõ thì ẩn đi cho gọn, như Notion
    const onKey = (e: KeyboardEvent) => {
      if (!frozen.current && !e.metaKey && !e.ctrlKey && editor.view.hasFocus()) setBlock(null)
    }
    const onChange = () => !frozen.current && setBlock(null)
    document.addEventListener('mousemove', onMove, { passive: true })
    document.addEventListener('keydown', onKey)
    editor.on('update', onChange)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('keydown', onKey)
      editor.off('update', onChange)
    }
  }, [editor, container])

  const box = container.current?.getBoundingClientRect()
  if (!block || !box || !block.dom.isConnected) return null

  // Căn giữa theo dòng đầu tiên của khối
  const r = block.dom.getBoundingClientRect()
  const cs = getComputedStyle(block.dom)
  const lh = parseFloat(cs.lineHeight)
  const firstLine = block.node.isTextblock || ITEMS.has(block.node.type.name) ? (Number.isFinite(lh) ? lh : 24) : 28
  const top = r.top - box.top + parseFloat(cs.paddingTop || '0') + Math.max(0, (firstLine - 24) / 2)
  const bullet = block.node.type.name === 'listItem' ? 18 : 0
  const left = r.left - box.left - HANDLE_W - 6 - bullet

  const { view } = editor

  const onDragStart = (e: React.DragEvent) => {
    const sel = NodeSelection.create(view.state.doc, block.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const slice = sel.content()
    const { dom, text } = view.serializeForClipboard(slice)
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', dom.innerHTML)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setDragImage(block.dom, 0, 0)
    // ProseMirror tự xử lý phần thả: chèn ở vạch thả và xoá khối cũ
    ;(view as unknown as { dragging: unknown }).dragging = { slice, move: true, node: sel }
    setDragging(true)
  }
  const onDragEnd = () => {
    ;(view as unknown as { dragging: unknown }).dragging = null
    setDragging(false)
    setBlock(null)
  }

  /** “+”: thêm khối trống bên dưới và mở menu “/” */
  const addBelow = () => {
    const { node, pos } = block
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      editor.chain().focus().setTextSelection(pos + 1).insertContent('/').run()
      return
    }
    const after = pos + node.nodeSize
    const fresh = ITEMS.has(node.type.name) ? node.type.createAndFill() : editor.schema.nodes.paragraph.create()
    if (!fresh) return
    const tr = view.state.tr.insert(after, fresh)
    view.dispatch(tr)
    editor.chain().focus().setTextSelection(after + (ITEMS.has(node.type.name) ? 2 : 1)).insertContent('/').run()
  }

  const duplicate = () => {
    view.dispatch(view.state.tr.insert(block.pos + block.node.nodeSize, block.node))
    editor.commands.focus()
  }
  const remove = () => {
    view.dispatch(view.state.tr.deleteRange(block.pos, block.pos + block.node.nodeSize))
    editor.commands.focus()
    setBlock(null)
  }

  const btn =
    'grid h-6 w-5 place-items-center rounded-[5px] text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground'

  return (
    <div
      className={cn('absolute z-20 hidden items-center gap-px sm:flex [@media(hover:none)]:!hidden', dragging && 'opacity-0')}
      style={{ top, left, width: HANDLE_W }}
      contentEditable={false}
    >
      <button className={btn} onClick={addBelow} aria-label="Thêm khối bên dưới" title="Thêm khối bên dưới">
        <Plus className="size-4" />
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <div className="relative">
          {/* Điểm neo vô hình cho menu: tự mở bằng click để không tranh với thao tác kéo */}
          <DropdownMenuTrigger asChild>
            <span aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
          </DropdownMenuTrigger>
          <button
            className={cn(btn, 'cursor-grab active:cursor-grabbing', menuOpen && 'bg-accent text-foreground')}
            draggable
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onClick={() => setMenuOpen(true)}
            aria-label="Kéo để di chuyển, bấm để mở menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Kéo để di chuyển · Bấm để mở menu"
          >
            <GripVertical className="size-4" />
          </button>
        </div>
        <DropdownMenuContent side="left" align="start" className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem onSelect={duplicate}>
            <Copy /> Nhân bản
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={remove}>
            <Trash2 /> Xoá khối
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
