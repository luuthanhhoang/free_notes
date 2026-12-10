import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { katexReady, loadKatex } from './katex'
import {
  ArrowDownToLine,
  ArrowRightToLine,
  Baseline,
  Columns3,
  FilePlus2,
  PanelTop,
  Rows3,
  Trash2,
} from 'lucide-react'
import type { PageMeta } from '@/db'
import { normalize, pageTitle } from '@/lib/app'
import { cn } from '@/lib/utils'
import { PageIcon } from '@/components/shell'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TEXT_COLORS, bgColor, textColor } from './extensions'

/* ---------- Menu “@” nhắc tới trang ---------- */

export type MentionState = { query: string; from: number; to: number; x: number; y: number; index: number }

export type MentionOption = { kind: 'page'; page: PageMeta } | { kind: 'create'; title: string }

export function mentionOptions(pages: PageMeta[] | undefined, query: string, selfId: string): MentionOption[] {
  const q = normalize(query.trim())
  const list = (pages ?? [])
    .filter((p) => !p.trashed && !p.deleted && p.id !== selfId)
    .filter((p) => !q || normalize(pageTitle(p)).includes(q))
    .sort((a, b) => {
      // Khớp từ đầu tên được ưu tiên, sau đó trang sửa gần đây
      const sa = q && normalize(pageTitle(a)).startsWith(q) ? 1 : 0
      const sb = q && normalize(pageTitle(b)).startsWith(q) ? 1 : 0
      return sb - sa || b.updatedAt - a.updatedAt
    })
    .slice(0, 7)
    .map((page) => ({ kind: 'page' as const, page }))
  const opts: MentionOption[] = list
  if (query.trim()) opts.push({ kind: 'create', title: query.trim() })
  return opts
}

export function computeMention(editor: Editor, dismissedAt: number | null): Omit<MentionState, 'index'> | null {
  const { selection } = editor.state
  if (!selection.empty || !editor.isFocused) return null
  const $from = selection.$from
  if ($from.parent.type.name === 'codeBlock') return null
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
  // @ đứng đầu dòng hoặc sau khoảng trắng; cho phép tên có dấu cách nhưng không quá 32 ký tự
  const m = /(?:^|\s)@([\p{L}\p{N}][\p{L}\p{N} ]{0,31})?$/u.exec(text)
  if (!m) return null
  const query = m[1] ?? ''
  if (/\s{2}$/.test(query)) return null
  const from = $from.pos - query.length - 1
  if (dismissedAt === from) return null
  const c = editor.view.coordsAtPos($from.pos)
  return { query, from, to: $from.pos, x: c.left, y: c.bottom }
}

export function MentionMenu({
  state,
  options,
  onPick,
  onHover,
}: {
  state: MentionState
  options: MentionOption[]
  onPick: (o: MentionOption) => void
  onHover: (i: number) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const H = 320
  const below = state.y + H + 12 < window.innerHeight
  const left = Math.max(8, Math.min(state.x - 8, window.innerWidth - 300))
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [state.index])

  return createPortal(
    <div
      role="listbox"
      aria-label="Nhắc tới trang"
      className="fixed z-50 w-72 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-pop animate-in fade-in zoom-in-95 duration-100"
      style={below ? { left, top: state.y + 6 } : { left, bottom: window.innerHeight - state.y + 28 }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">Nhắc tới trang</div>
      <div ref={listRef} className="thin-scroll overflow-y-auto p-1 pt-0" style={{ maxHeight: H }}>
        {options.length === 0 && <p className="px-3 py-5 text-center text-sm text-muted-foreground">Gõ tên trang để tìm.</p>}
        {options.map((o, i) => {
          const active = i === state.index
          return (
            <button
              key={o.kind === 'page' ? o.page.id : 'create'}
              role="option"
              aria-selected={active}
              data-active={active}
              onMouseMove={() => !active && onHover(i)}
              onClick={() => onPick(o)}
              className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm', active && 'bg-accent')}
            >
              {o.kind === 'page' ? (
                <>
                  <PageIcon meta={o.page} size={16} />
                  <span className="min-w-0 flex-1 truncate">{pageTitle(o.page)}</span>
                  {o.page.kind === 'notebook' && <span className="text-xs text-muted-foreground">sổ</span>}
                </>
              ) : (
                <>
                  <FilePlus2 className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    Tạo trang “<span className="font-medium">{o.title}</span>”
                  </span>
                </>
              )}
            </button>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}

/* ---------- Hộp sửa công thức (LaTeX) ---------- */

export type MathDraft = { kind: 'inline' | 'block'; pos: number; latex: string; isNew: boolean; x: number; y: number }

const MATH_EXAMPLES = ['\\frac{a}{b}', 'x^{2}', '\\sqrt{x}', '\\sum_{i=1}^{n}', '\\int_{a}^{b}', '\\alpha', '\\le', '\\to']

export function MathEditor({ draft, onSave, onRemove, onClose }: {
  draft: MathDraft
  onSave: (latex: string) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [latex, setLatex] = useState(draft.latex)
  const ref = useRef<HTMLTextAreaElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: draft.x, top: draft.y + 8 })

  const [katex, setKatex] = useState(katexReady)
  useEffect(() => {
    if (!katex) loadKatex().then(setKatex, () => {})
  }, [katex])
  const html = useMemo(() => {
    if (!latex.trim() || !katex) return ''
    return katex.renderToString(latex, { throwOnError: false, displayMode: draft.kind === 'block' })
  }, [latex, draft.kind, katex])
  const error = html.includes('katex-error')

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    // offsetWidth/Height: kích thước thật, không bị hiệu ứng phóng to lúc hiện làm sai
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.max(8, Math.min(draft.x - 16, window.innerWidth - w - 8))
    const top = draft.y + 8 + h > window.innerHeight - 8 ? Math.max(8, draft.y - h - 36) : draft.y + 8
    setPos({ left, top })
  }, [draft.x, draft.y])

  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [onClose])

  const insert = (snippet: string) => {
    const el = ref.current
    if (!el) return
    const a = el.selectionStart
    const b = el.selectionEnd
    const next = latex.slice(0, a) + snippet + latex.slice(b)
    setLatex(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + snippet.length, a + snippet.length)
    })
  }

  return createPortal(
    <div
      ref={boxRef}
      role="dialog"
      aria-label={draft.kind === 'block' ? 'Sửa công thức khối' : 'Sửa công thức trong dòng'}
      className="fixed z-50 w-[min(26rem,calc(100vw-16px))] rounded-xl border bg-popover p-2 text-popover-foreground shadow-pop animate-in fade-in zoom-in-95 duration-100"
      style={pos}
    >
      <textarea aria-label="Công thức LaTeX"
        ref={ref}
        value={latex}
        onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || draft.kind === 'inline') && !e.shiftKey) {
            e.preventDefault()
            onSave(latex)
          }
        }}
        rows={draft.kind === 'block' ? 3 : 1}
        spellCheck={false}
        placeholder="Nhập LaTeX, vd: E = mc^2"
        className="w-full resize-none rounded-lg border bg-background px-2.5 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <div className="mt-1.5 flex flex-wrap gap-1">
        {MATH_EXAMPLES.map((s) => (
          <button
            key={s}
            onClick={() => insert(s)}
            className="h-7 rounded-md border px-1.5 text-xs hover:bg-accent"
            title={s}
            {...(katex ? { dangerouslySetInnerHTML: { __html: katex.renderToString(s, { throwOnError: false }) } } : { children: s })}
          />
        ))}
      </div>
      <div
        className={cn(
          'thin-scroll mt-2 min-h-12 overflow-x-auto rounded-lg bg-muted/50 px-3 py-2 text-center',
          error && 'text-destructive',
        )}
        aria-live="polite"
      >
        {html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <span className="text-sm text-muted-foreground">Xem trước công thức</span>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        {!draft.isNew && (
          <button onClick={onRemove} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-destructive">
            <Trash2 className="size-4" /> Xoá
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{draft.kind === 'block' ? '⌘↵' : '↵'} để lưu</span>
        <button onClick={onClose} className="h-8 rounded-md px-3 text-sm hover:bg-accent">
          Huỷ
        </button>
        <button
          onClick={() => onSave(latex)}
          disabled={!latex.trim()}
          className="h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          Lưu
        </button>
      </div>
    </div>,
    document.body,
  )
}

/* ---------- Thanh công cụ bảng (hiện khi con trỏ nằm trong bảng) ---------- */

export function TableToolbar({ editor }: { editor: Editor }) {
  const [rect, setRect] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    const update = () => {
      if (!editor.isEditable || !editor.isActive('table')) return setRect(null)
      const { $from } = editor.state.selection
      let depth = $from.depth
      while (depth > 0 && $from.node(depth).type.name !== 'table') depth--
      if (depth <= 0) return setRect(null)
      const dom = editor.view.nodeDOM($from.before(depth)) as HTMLElement | null
      const el = dom?.closest?.('.tableWrapper') ?? dom
      if (!el) return setRect(null)
      const r = el.getBoundingClientRect()
      setRect({ left: r.left, top: r.top })
    }
    editor.on('selectionUpdate', update)
    editor.on('transaction', update)
    editor.on('focus', update)
    const scroller = document.getElementById('doc-scroll')
    scroller?.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      editor.off('selectionUpdate', update)
      editor.off('transaction', update)
      editor.off('focus', update)
      scroller?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [editor])

  if (!rect) return null
  const c = () => editor.chain().focus()
  const item = (label: string, Icon: typeof Rows3, run: () => void, danger = false) => (
    <button
      key={label}
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn(
        'flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-foreground/80 transition-colors hover:bg-accent',
        danger && 'hover:text-destructive',
      )}
    >
      <Icon className="size-3.5" strokeWidth={2} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
  return createPortal(
    <div
      role="toolbar"
      aria-label="Thao tác bảng"
      className="fixed z-40 flex -translate-y-full items-center gap-0.5 rounded-lg border bg-popover p-0.5 text-popover-foreground shadow-pop animate-in fade-in duration-100"
      style={{ left: Math.max(8, rect.left), top: Math.max(56, rect.top - 6) }}
    >
      {item('Thêm hàng', ArrowDownToLine, () => c().addRowAfter().run())}
      {item('Thêm cột', ArrowRightToLine, () => c().addColumnAfter().run())}
      <span className="mx-0.5 h-4 w-px bg-border" />
      {item('Xoá hàng', Rows3, () => c().deleteRow().run(), true)}
      {item('Xoá cột', Columns3, () => c().deleteColumn().run(), true)}
      <span className="mx-0.5 h-4 w-px bg-border" />
      {item('Hàng tiêu đề', PanelTop, () => c().toggleHeaderRow().run())}
      {item('Xoá bảng', Trash2, () => c().deleteTable().run(), true)}
    </div>,
    document.body,
  )
}

/* ---------- Chọn màu chữ / màu nền trong thanh định dạng ---------- */

export function ColorButton({ editor }: { editor: Editor }) {
  const cur = editor.getAttributes('textStyle').color as string | undefined
  const curBg = editor.getAttributes('highlight').color as string | undefined
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label="Màu chữ và màu nền"
          title="Màu chữ / màu nền"
          onMouseDown={(e) => e.preventDefault()}
          className="grid size-8 place-items-center rounded-md transition-colors hover:bg-accent"
        >
          <Baseline className="size-4" strokeWidth={2} style={{ color: cur }} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        className="w-64 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="px-1 pb-1.5 text-xs font-medium text-muted-foreground">Màu chữ</div>
        <div className="grid grid-cols-10 gap-1">
          <Swatch label="Mặc định" active={!cur} onClick={() => editor.chain().focus().unsetColor().run()}>
            <span className="text-sm font-semibold">A</span>
          </Swatch>
          {TEXT_COLORS.map((t) => (
            <Swatch key={t.id} label={t.label} active={cur === textColor(t.id)} onClick={() => editor.chain().focus().setColor(textColor(t.id)).run()}>
              <span className="text-sm font-semibold" style={{ color: textColor(t.id) }}>
                A
              </span>
            </Swatch>
          ))}
        </div>
        <div className="px-1 pt-2.5 pb-1.5 text-xs font-medium text-muted-foreground">Màu nền</div>
        <div className="grid grid-cols-10 gap-1">
          <Swatch label="Không tô" active={!editor.isActive('highlight')} onClick={() => editor.chain().focus().unsetHighlight().run()}>
            <span className="size-4 rounded-sm border border-dashed border-foreground/30" />
          </Swatch>
          {TEXT_COLORS.map((t) => (
            <Swatch
              key={t.id}
              label={`Nền ${t.label.toLowerCase()}`}
              active={curBg === bgColor(t.id)}
              onClick={() => editor.chain().focus().setHighlight({ color: bgColor(t.id) }).run()}
            >
              <span className="size-4 rounded-sm" style={{ background: bgColor(t.id) }} />
            </Swatch>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Swatch({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn('grid size-[22px] place-items-center rounded-md transition-colors hover:bg-accent', active && 'bg-accent ring-1 ring-foreground/30')}
    >
      {children}
    </button>
  )
}
