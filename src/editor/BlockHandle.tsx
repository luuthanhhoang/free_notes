import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import {
  CheckSquare,
  Code2,
  Copy,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Languages,
  Layers,
  Lightbulb,
  List,
  ListOrdered,
  Palette,
  Plus,
  Quote,
  Repeat2,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { isMac, modKey } from '@/lib/app'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TEXT_COLORS, bgColor, textColor } from './extensions'
import { blockAtSelection } from './blockKeys'
import { newCard, notifyCardsChanged } from '@/lib/flashcards'
import { translateRangeBelow } from './translateInsert'

/* Tay nắm khối kiểu Notion: rê chuột vào một khối → hiện “+” và “⋮⋮” ở lề trái.
 * Kéo “⋮⋮” để đổi chỗ khối (từng mục danh sách cũng kéo riêng được), bấm để mở menu. */

const LISTS = new Set(['bulletList', 'orderedList', 'taskList'])
const ITEMS = new Set(['listItem', 'taskItem'])
const HANDLE_W = 46
const key = (k: string) => (isMac ? `${modKey}${k}` : `${modKey}+${k}`)
const shiftArrows = isMac ? '⌘⇧↑ / ↓' : 'Ctrl+Shift+↑ / ↓'

type TurnInto = 'p' | 'h1' | 'h2' | 'h3' | 'ul' | 'ol' | 'todo' | 'quote' | 'callout' | 'code'
const TURN_INTO: { id: TurnInto; label: string; Icon: LucideIcon }[] = [
  { id: 'p', label: 'Văn bản', Icon: Type },
  { id: 'h1', label: 'Tiêu đề lớn', Icon: Heading1 },
  { id: 'h2', label: 'Tiêu đề vừa', Icon: Heading2 },
  { id: 'h3', label: 'Tiêu đề nhỏ', Icon: Heading3 },
  { id: 'ul', label: 'Danh sách', Icon: List },
  { id: 'ol', label: 'Danh sách đánh số', Icon: ListOrdered },
  { id: 'todo', label: 'Việc cần làm', Icon: CheckSquare },
  { id: 'quote', label: 'Trích dẫn', Icon: Quote },
  { id: 'callout', label: 'Khung ghi chú', Icon: Lightbulb },
  { id: 'code', label: 'Đoạn mã', Icon: Code2 },
]

/** Loại hiện tại của khối, để đánh dấu trong menu “Chuyển thành” */
function currentType(editor: Editor, b: { node: PMNode; pos: number }): TurnInto | null {
  const n = b.node
  if (n.type.name === 'heading') return (`h${n.attrs.level}` as TurnInto)
  if (n.type.name === 'paragraph') return 'p'
  if (n.type.name === 'codeBlock') return 'code'
  if (n.type.name === 'taskItem') return 'todo'
  if (n.type.name === 'listItem') {
    const parent = editor.state.doc.resolve(b.pos).parent
    return parent.type.name === 'orderedList' ? 'ol' : 'ul'
  }
  return null
}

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
  // Máy cảm ứng: không có rê chuột → tay nắm theo khối đang đặt con trỏ
  const [touch, setTouch] = useState(() => window.matchMedia('(hover: none)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(hover: none)')
    const on = () => setTouch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const [drop, setDrop] = useState<{ top: number; left: number; width: number } | null>(null)
  const td = useRef<TouchDrag | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    if (!touch) return
    const sync = () => {
      if (frozen.current || td.current || editor.isDestroyed) return
      // Đang chạm vào chính tay nắm (trình soạn mất tiêu điểm) → giữ nguyên
      if (rootRef.current?.contains(document.activeElement)) return
      if (!editor.view.hasFocus()) return setBlock(null)
      const b = blockAtSelection(editor.state)
      const dom = b && editor.view.nodeDOM(b.pos)
      setBlock(b && dom instanceof HTMLElement ? { pos: b.pos, node: b.node, dom } : null)
    }
    const onBlur = () => setTimeout(sync, 300)
    editor.on('selectionUpdate', sync)
    editor.on('focus', sync)
    editor.on('blur', onBlur)
    editor.on('update', sync)
    return () => {
      editor.off('selectionUpdate', sync)
      editor.off('focus', sync)
      editor.off('blur', onBlur)
      editor.off('update', sync)
    }
  }, [editor, touch])

  useEffect(() => {
    if (touch) return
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
  }, [editor, container, touch])

  const box = container.current?.getBoundingClientRect()
  if (!block || !box || !block.dom.isConnected) return null

  // Căn giữa theo dòng đầu tiên của khối
  const r = block.dom.getBoundingClientRect()
  const cs = getComputedStyle(block.dom)
  const lh = parseFloat(cs.lineHeight)
  const firstLine = block.node.isTextblock || ITEMS.has(block.node.type.name) ? (Number.isFinite(lh) ? lh : 24) : 28
  const top = r.top - box.top + parseFloat(cs.paddingTop || '0') + Math.max(0, (firstLine - 24) / 2)
  const bullet = block.node.type.name === 'listItem' ? 18 : 0
  const width = touch ? 24 : HANDLE_W
  const left = Math.max(-box.left + 2, r.left - box.left - width - (touch ? 2 : 6) - bullet)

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

  /* ---------- Cảm ứng: nhấn giữ tay nắm rồi kéo; chạm nhẹ để mở menu ---------- */
  const onTouchDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* con trỏ đã kết thúc */
    }
    const st: TouchDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false, timer: 0, src: block }
    st.timer = window.setTimeout(() => {
      st.active = true
      navigator.vibrate?.(12)
      setDragging(true)
    }, 280)
    td.current = st
  }
  const onTouchMove = (e: React.PointerEvent) => {
    const st = td.current
    if (!st || st.id !== e.pointerId) return
    if (!st.active) {
      // Di ngón tay trước khi giữ đủ lâu → coi như cuộn, huỷ kéo
      if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) {
        clearTimeout(st.timer)
        td.current = null
      }
      return
    }
    e.preventDefault()
    const scroller = container.current?.closest<HTMLElement>('#doc-scroll')
    if (scroller) {
      const sr = scroller.getBoundingClientRect()
      if (e.clientY < sr.top + 64) scroller.scrollBy(0, -14)
      else if (e.clientY > sr.bottom - 64) scroller.scrollBy(0, 14)
    }
    const t = findBlock(editor, e.clientY)
    const cb = container.current?.getBoundingClientRect()
    if (!t || !cb) return
    const tr = t.dom.getBoundingClientRect()
    const after = e.clientY > tr.top + tr.height / 2
    st.target = { pos: t.pos, size: t.node.nodeSize, after }
    setDrop({ top: (after ? tr.bottom : tr.top) - cb.top, left: tr.left - cb.left, width: tr.width })
  }
  const onTouchUp = (e: React.PointerEvent) => {
    const st = td.current
    if (!st || st.id !== e.pointerId) return
    td.current = null
    clearTimeout(st.timer)
    if (!st.active) return // chạm nhẹ → onClick mở menu
    suppressClick.current = true
    setTimeout(() => (suppressClick.current = false), 400)
    setDragging(false)
    setDrop(null)
    if (st.target) moveBlockTo(editor, st.src, st.target)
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

  const turnInto = (to: TurnInto) => {
    const { node, pos } = block
    const item = ITEMS.has(node.type.name)
    let c = editor.chain().focus().setTextSelection(pos + (item ? 2 : 1))
    if (item) c = c.liftListItem(node.type.name)
    if (to !== 'code') c = c.setParagraph()
    if (to === 'h1' || to === 'h2' || to === 'h3') c = c.setNode('heading', { level: Number(to[1]) })
    else if (to === 'ul') c = c.toggleBulletList()
    else if (to === 'ol') c = c.toggleOrderedList()
    else if (to === 'todo') c = c.toggleTaskList()
    else if (to === 'quote') c = c.toggleBlockquote()
    else if (to === 'callout') c = c.wrapIn('callout')
    else if (to === 'code') c = c.setCodeBlock()
    c.run()
    setBlock(null)
  }

  /** Tô màu chữ hoặc màu nền cho cả khối */
  const paint = (kind: 'text' | 'bg', id: string | null) => {
    const { node, pos } = block
    const range = { from: pos + 1, to: pos + node.nodeSize - 1 }
    let c = editor.chain().focus().setTextSelection(range)
    if (kind === 'text') c = id ? c.setColor(textColor(id)) : c.unsetColor()
    else c = id ? c.setHighlight({ color: bgColor(id) }) : c.unsetHighlight()
    c.setTextSelection(range.to).run()
  }

  const isDetails = block.node.type.name === 'details'
  const toggleCard = () => {
    const card = block.node.attrs.card ? null : newCard()
    view.dispatch(view.state.tr.setNodeMarkup(block.pos, undefined, { ...block.node.attrs, card }))
    notifyCardsChanged()
    editor.commands.focus()
  }

  const canTurn = block.node.isTextblock || ITEMS.has(block.node.type.name)
  const cur = currentType(editor, block)
  const hasText = block.node.textContent.length > 0

  const translateBlock = () => {
    const { node, pos } = block
    // mục danh sách: chỉ dịch đoạn đầu, chèn bản dịch ngay trong mục
    const inner = ITEMS.has(node.type.name) && node.firstChild ? { from: pos + 2, to: pos + 1 + node.firstChild.nodeSize - 1 } : { from: pos + 1, to: pos + node.nodeSize - 1 }
    void translateRangeBelow(editor, inner.from, inner.to)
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
    <>
    {drop && <div className="pointer-events-none absolute z-20 h-0.5 rounded-full bg-ink" style={{ top: drop.top - 1, left: drop.left, width: drop.width }} />}
    <div
      ref={rootRef}
      className={cn('absolute z-20 flex items-center gap-px', !touch && 'max-sm:hidden', dragging && !touch && 'opacity-0')}
      style={{ top, left, width }}
      contentEditable={false}
    >
      {!touch && (
        <button className={btn} onClick={addBelow} aria-label="Thêm khối bên dưới" title="Thêm khối bên dưới">
          <Plus className="size-4" />
        </button>
      )}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <div className="relative">
          {/* Điểm neo vô hình cho menu: tự mở bằng click để không tranh với thao tác kéo */}
          <DropdownMenuTrigger asChild>
            <span aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
          </DropdownMenuTrigger>
          <button
            className={cn(
              btn,
              'cursor-grab active:cursor-grabbing',
              touch && 'h-7 w-6 touch-none bg-background/80 shadow-card ring-1 ring-border',
              touch && dragging && 'bg-ink text-ink-foreground',
              menuOpen && 'bg-accent text-foreground',
            )}
            draggable={!touch}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onPointerDown={onTouchDown}
            onPointerMove={onTouchMove}
            onPointerUp={onTouchUp}
            onPointerCancel={onTouchUp}
            onContextMenu={(e) => touch && e.preventDefault()}
            onClick={() => !suppressClick.current && setMenuOpen(true)}
            aria-label="Kéo để di chuyển, bấm để mở menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={`Kéo để di chuyển (hoặc ${shiftArrows}) · Bấm để mở menu`}
          >
            <GripVertical className="size-4" />
          </button>
        </div>
        <DropdownMenuContent side="left" align="start" className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
          {canTurn && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Repeat2 /> Chuyển thành
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-52">
                {TURN_INTO.map(({ id, label, Icon }) => (
                  <DropdownMenuItem key={id} onSelect={() => turnInto(id)} className={cn(cur === id && 'bg-accent/60 font-medium')}>
                    <Icon /> {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {hasText && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Palette /> Màu
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="thin-scroll max-h-[min(28rem,70vh)] w-52 overflow-y-auto">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Màu chữ</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => paint('text', null)}>
                  <ColorDot /> Mặc định
                </DropdownMenuItem>
                {TEXT_COLORS.map((t) => (
                  <DropdownMenuItem key={'t' + t.id} onSelect={() => paint('text', t.id)}>
                    <ColorDot text={textColor(t.id)} /> {t.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Màu nền</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => paint('bg', null)}>
                  <ColorDot /> Không tô
                </DropdownMenuItem>
                {TEXT_COLORS.map((t) => (
                  <DropdownMenuItem key={'b' + t.id} onSelect={() => paint('bg', t.id)}>
                    <ColorDot bg={bgColor(t.id)} /> Nền {t.label.toLowerCase()}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {isDetails && (
            <DropdownMenuItem onSelect={toggleCard}>
              <Layers /> {block.node.attrs.card ? 'Bỏ thẻ ghi nhớ' : 'Biến thành thẻ ghi nhớ'}
            </DropdownMenuItem>
          )}
          {hasText && (
            <DropdownMenuItem onSelect={translateBlock}>
              <Languages /> Dịch khối này
            </DropdownMenuItem>
          )}
          {(canTurn || hasText || isDetails) && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={duplicate}>
            <Copy /> Nhân bản
            <DropdownMenuShortcut>{key('D')}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={remove}>
            <Trash2 /> Xoá khối
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    </>
  )
}

function ColorDot({ text, bg }: { text?: string; bg?: string }) {
  return (
    <span className="grid size-5 shrink-0 place-items-center rounded border text-xs font-semibold" style={{ color: text, background: bg }}>
      A
    </span>
  )
}

interface TouchDrag {
  id: number
  x: number
  y: number
  timer: number
  active: boolean
  src: Block
  target?: { pos: number; size: number; after: boolean }
}

/** Đưa khối tới trước/sau khối đích (dùng cho kéo bằng cảm ứng) — tự bọc/tách danh sách khi cần */
function moveBlockTo(editor: Editor, src: Block, target: { pos: number; size: number; after: boolean }) {
  const insert = target.after ? target.pos + target.size : target.pos
  if (insert >= src.pos && insert <= src.pos + src.node.nodeSize) return
  const { state, dispatch } = editor.view
  const node = state.doc.nodeAt(src.pos)
  if (!node) return
  const tr = state.tr.delete(src.pos, src.pos + node.nodeSize)
  const at = tr.mapping.map(insert)
  tr.replaceRange(at, at, new Slice(Fragment.from(node), 0, 0))
  dispatch(tr.scrollIntoView())
}
