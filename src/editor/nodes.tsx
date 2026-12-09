import { useEffect, useRef, useState } from 'react'
import { Node, mergeAttributes, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowUpRight, GripVertical, Trash2 } from 'lucide-react'
import { db, type Stroke } from '@/db'
import { InkSurface } from '@/ink/InkSurface'
import { ToolDock, useInkTools } from '@/ink/tools'
import { openPage, pageTitle } from '@/lib/app'
import { cn } from '@/lib/utils'
import { PageIcon } from '@/components/shell'

const INK_W = 720

/* ---------- Khối vẽ tay ngay trong trang văn bản ---------- */

function InkBlockView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const strokes = node.attrs.strokes as Stroke[]
  const height = node.attrs.height as number
  const wrapRef = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(INK_W)
  const tools = useInkTools('fn:tools-block')
  const editable = editor.isEditable

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Kéo mép dưới để đổi chiều cao
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startH = height
    const k = INK_W / w
    const move = (ev: PointerEvent) => {
      const h = Math.max(160, Math.min(2400, Math.round(startH + (ev.clientY - startY) * k)))
      updateAttributes({ height: h })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <NodeViewWrapper className="group/ink relative my-3" data-ink-block="">
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border bg-paper transition-shadow',
          selected ? 'ring-2 ring-ring/60' : 'hover:shadow-sm',
        )}
      >
        <div ref={wrapRef} className="w-full">
          <InkSurface
            width={INK_W}
            height={height}
            displayWidth={w}
            strokes={strokes}
            onChange={(next) => updateAttributes({ strokes: next })}
            settings={tools.settings}
            onPenDetected={() => !tools.st.penOnly && tools.update((s) => ({ ...s, penOnly: true }))}
            paper="dotted"
            readOnly={!editable}
          />
        </div>
        {editable && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 opacity-0 transition-opacity duration-150 group-focus-within/ink:opacity-100 group-hover/ink:opacity-100 [@media(hover:none)]:opacity-100">
            <div className="pointer-events-auto">
              <ToolDock tools={tools} compact />
            </div>
            <div className="pointer-events-auto flex gap-1">
              <span
                data-drag-handle
                draggable
                className="grid size-8 cursor-grab place-items-center rounded-lg border bg-card/90 text-muted-foreground backdrop-blur"
                title="Kéo để di chuyển"
              >
                <GripVertical size={15} />
              </span>
              <button
                onClick={deleteNode}
                className="grid size-8 place-items-center rounded-lg border bg-card/90 text-muted-foreground backdrop-blur hover:text-destructive"
                aria-label="Xoá khối vẽ"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        )}
        {editable && (
          <div
            onPointerDown={startResize}
            className="absolute inset-x-0 bottom-0 flex h-3 cursor-ns-resize items-end justify-center pb-1 opacity-0 transition-opacity group-hover/ink:opacity-100"
            aria-label="Kéo để đổi chiều cao"
          >
            <span className="h-1 w-10 rounded-full bg-foreground/20" />
          </div>
        )}
      </div>
    </NodeViewWrapper>
  )
}

export const InkBlock = Node.create({
  name: 'inkBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      strokes: {
        default: [],
        parseHTML: (el) => {
          try {
            return JSON.parse(el.getAttribute('data-strokes') || '[]')
          } catch {
            return []
          }
        },
        renderHTML: (attrs) => ({ 'data-strokes': JSON.stringify(attrs.strokes) }),
      },
      height: {
        default: 300,
        parseHTML: (el) => Number(el.getAttribute('data-height')) || 300,
        renderHTML: (attrs) => ({ 'data-height': attrs.height }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-ink-block]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-ink-block': '' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(InkBlockView, {
      // Để canvas tự xử lý thao tác vẽ; chỉ tay nắm mới kéo khối
      stopEvent: ({ event }) => !(event.target as HTMLElement).closest?.('[data-drag-handle]'),
    })
  },
})

/* ---------- Liên kết tới trang con / sổ tay con ---------- */

function PageLinkView({ node, selected, editor }: NodeViewProps) {
  const id = node.attrs.pageId as string
  const meta = useLiveQuery(() => db.pages.get(id), [id])
  if (!editor.isEditable) {
    // Trang chia sẻ công khai: trang con vẫn là riêng tư
    return (
      <NodeViewWrapper className="my-0.5" data-page-link="">
        <span className="flex items-center gap-2 px-1.5 py-1 text-muted-foreground">
          <PageIcon meta={{ icon: '', kind: 'doc' }} size={17} /> Trang con riêng tư
        </span>
      </NodeViewWrapper>
    )
  }
  const missing = meta === undefined || meta?.trashed
  return (
    <NodeViewWrapper className="my-0.5" data-page-link="">
      <button
        contentEditable={false}
        onClick={() => !missing && openPage(id)}
        className={cn(
          'group/link flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent',
          selected && 'bg-ink-soft',
          missing && 'opacity-50',
        )}
      >
        <PageIcon meta={meta} size={17} />
        <span className="truncate font-medium underline decoration-foreground/20 underline-offset-4 group-hover/link:decoration-foreground/50">
          {meta ? pageTitle(meta) : 'Trang đã bị xoá'}
        </span>
        {meta?.kind === 'notebook' && <span className="text-xs text-muted-foreground">sổ viết tay</span>}
        <ArrowUpRight className="ml-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover/link:opacity-100" />
      </button>
    </NodeViewWrapper>
  )
}

export const PageLink = Node.create({
  name: 'pageLink',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-page-id'),
        renderHTML: (attrs) => ({ 'data-page-id': attrs.pageId }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-page-link]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-page-link': '' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(PageLinkView)
  },
})

/* ---------- Khối ghi chú nổi bật (callout) ---------- */

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  addAttributes() {
    return { emoji: { default: '💡' } }
  },
  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },
  renderHTML({ HTMLAttributes, node }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-callout': '', class: 'callout' }),
      ['span', { class: 'callout-emoji', contenteditable: 'false' }, node.attrs.emoji],
      ['div', { class: 'callout-body' }, 0],
    ]
  },
})
