import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Eraser, Highlighter, ImagePlus, Lasso, PenLine, Redo2, Type, Undo2 } from 'lucide-react'
import type { InkSettings, ToolId } from './InkSurface'
import { readLocal, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export const PEN_COLORS = ['#1d1d22', '#2b4fd8', '#5b3fc4', '#d1323f', '#1f8a4c', '#e27a12']
export const HIGHLIGHT_COLORS = ['#ffd43b', '#8ce99a', '#74c0fc', '#ffa8c5', '#c3aeff']
export const PEN_SIZES = [2.2, 3.4, 5, 8]
export const HIGHLIGHT_SIZES = [12, 18, 26]
export const ERASER_SIZES = [6, 14, 28]
export const TEXT_SIZES = [15, 20, 28, 40]

interface ToolState {
  tool: ToolId
  pen: { color: string; size: number }
  highlighter: { color: string; size: number }
  eraserSize: number
  text: { color: string; size: number }
  penOnly: boolean
}

const DEFAULTS: ToolState = {
  tool: 'pen',
  pen: { color: PEN_COLORS[0], size: PEN_SIZES[1] },
  highlighter: { color: HIGHLIGHT_COLORS[0], size: HIGHLIGHT_SIZES[1] },
  eraserSize: ERASER_SIZES[1],
  text: { color: PEN_COLORS[0], size: TEXT_SIZES[1] },
  penOnly: false,
}

export function useInkTools(key = 'fn:tools') {
  const [st, setSt] = useState<ToolState>(() => readLocal(key, DEFAULTS))
  const update = useCallback(
    (fn: (s: ToolState) => ToolState) =>
      setSt((s) => {
        const n = fn(s)
        writeLocal(key, n)
        return n
      }),
    [key],
  )
  const settings: InkSettings = useMemo(
    () => ({
      tool: st.tool,
      color: st.tool === 'highlighter' ? st.highlighter.color : st.tool === 'text' ? st.text.color : st.pen.color,
      size: st.tool === 'highlighter' ? st.highlighter.size : st.tool === 'text' ? st.text.size : st.pen.size,
      eraserSize: st.eraserSize,
      penOnly: st.penOnly,
    }),
    [st],
  )
  return { st, settings, update }
}

export type InkTools = ReturnType<typeof useInkTools>

const TOOL_META: { id: ToolId; label: string; key: string; Icon: typeof PenLine }[] = [
  { id: 'pen', label: 'Bút mực', key: 'P', Icon: PenLine },
  { id: 'highlighter', label: 'Bút dạ quang', key: 'H', Icon: Highlighter },
  { id: 'eraser', label: 'Tẩy', key: 'E', Icon: Eraser },
  { id: 'lasso', label: 'Chọn vùng (lasso)', key: 'L', Icon: Lasso },
  { id: 'text', label: 'Hộp chữ', key: 'T', Icon: Type },
]

function Tip({ label, kbd, children }: { label: string; kbd?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" className="flex items-center gap-2">
        {label}
        {kbd && <Kbd>{kbd}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}


interface PaletteProps {
  isText?: boolean
  isEraser: boolean
  isHL: boolean
  colors: string[]
  sizes: number[]
  curColor: string
  curSize: number
  compact?: boolean
  setColor: (c: string) => void
  setSize: (n: number) => void
}

function Palette({ isText, isEraser, isHL, colors, sizes, curColor, curSize, compact, setColor, setSize }: PaletteProps) {
  return (
    <>
      {!isEraser && (
        <>
          <Sep />
          {colors.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              aria-label={`Màu ${c}`}
              aria-pressed={curColor === c}
              className={cn('grid shrink-0 place-items-center rounded-full', compact ? 'size-7' : 'size-8')}
            >
              <span
                className={cn(
                  'block rounded-full ring-offset-2 ring-offset-card transition-all duration-150',
                  compact ? 'size-4' : 'size-[18px]',
                  curColor === c ? 'scale-110 ring-2 ring-foreground/70' : 'ring-1 ring-foreground/20 hover:scale-110',
                )}
                style={{ background: c }}
              />
            </button>
          ))}
          <Tip label="Chọn màu khác">
            <label
              className={cn('relative grid shrink-0 cursor-pointer place-items-center rounded-full', compact ? 'size-7' : 'size-8')}
            >
              <span
                className={cn('block rounded-full ring-1 ring-foreground/20', compact ? 'size-4' : 'size-[18px]')}
                style={{
                  background: colors.includes(curColor)
                    ? 'conic-gradient(#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)'
                    : curColor,
                }}
              />
              <input
                type="color"
                className="absolute inset-0 cursor-pointer opacity-0"
                value={curColor}
                onChange={(e) => setColor(e.target.value)}
              />
            </label>
          </Tip>
        </>
      )}

      <Sep />
      {sizes.map((sz, i) => {
        const d = 4 + i * (isEraser ? 5 : 3.5)
        return (
          <button
            key={sz}
            onClick={() => setSize(sz)}
            aria-label={isText ? `Cỡ chữ ${sz}` : `Cỡ ${i + 1}`}
            aria-pressed={curSize === sz}
            className={cn(
              'grid shrink-0 place-items-center rounded-xl text-foreground/70 transition-colors hover:bg-accent',
              compact ? 'size-7' : 'size-9',
              curSize === sz && 'bg-accent text-foreground',
            )}
          >
            {isText ? (
              <span className="font-semibold leading-none" style={{ fontSize: 10 + i * 2.5 }}>
                A
              </span>
            ) : (
            <span
              className="block rounded-full"
              style={{
                width: d,
                height: d,
                background: isEraser ? 'transparent' : isHL ? curColor : 'currentColor',
                border: isEraser ? '1.5px solid currentColor' : undefined,
                opacity: isHL ? 0.8 : 1,
              }}
            />
            )}
          </button>
        )
      })}

    </>
  )
}

const Sep = () => <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-border" />

/** Hộp bút: thanh công cụ nổi dùng chung cho sổ tay và khối vẽ trong trang */
export function ToolDock({
  tools,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  compact,
  extra,
  allowText,
  onInsertImage,
  narrow,
}: {
  /** vùng viết hẹp (vd: thanh bên + danh sách trang đang mở) → gộp bảng màu vào một nút */
  narrow?: boolean
  tools: InkTools
  /** sổ tay có hộp chữ; khung vẽ trong trang văn bản thì không */
  allowText?: boolean
  onInsertImage?: () => void
  onUndo?: () => void
  onRedo?: () => void
  canUndo?: boolean
  canRedo?: boolean
  compact?: boolean
  extra?: ReactNode
}) {
  const { st, update } = tools
  const isHL = st.tool === 'highlighter'
  const isEraser = st.tool === 'eraser'
  const isText = st.tool === 'text'
  const colors = isHL ? HIGHLIGHT_COLORS : PEN_COLORS
  const sizes = isEraser ? ERASER_SIZES : isHL ? HIGHLIGHT_SIZES : isText ? TEXT_SIZES : PEN_SIZES
  const curColor = isHL ? st.highlighter.color : isText ? st.text.color : st.pen.color
  const curSize = isEraser ? st.eraserSize : isHL ? st.highlighter.size : isText ? st.text.size : st.pen.size

  const setColor = (color: string) =>
    update((s) =>
      s.tool === 'highlighter'
        ? { ...s, highlighter: { ...s.highlighter, color } }
        : s.tool === 'text'
          ? { ...s, text: { ...s.text, color } }
          : { ...s, tool: 'pen', pen: { ...s.pen, color } },
    )
  const setSize = (size: number) =>
    update((s) =>
      s.tool === 'eraser'
        ? { ...s, eraserSize: size }
        : s.tool === 'highlighter'
          ? { ...s, highlighter: { ...s.highlighter, size } }
          : s.tool === 'text'
            ? { ...s, text: { ...s.text, size } }
            : { ...s, pen: { ...s.pen, size } },
    )

  const isLasso = st.tool === 'lasso'
  const paletteProps = { isText, isEraser, isHL, colors, sizes, curColor, curSize, compact, setColor, setSize }
  const btn = compact ? 'size-8' : 'size-10'
  const icon = compact ? 16 : 19

  return (
    <div
      role="toolbar"
      aria-label="Công cụ vẽ"
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        'flex max-w-full items-center gap-0.5 overflow-x-auto thin-scroll',
        compact
          ? 'rounded-lg border bg-card/90 p-1 backdrop-blur'
          : 'rounded-2xl border border-border/70 bg-card/85 p-1.5 shadow-dock backdrop-blur-xl supports-[backdrop-filter]:bg-card/70',
      )}
    >
      {TOOL_META.filter((t) => t.id !== 'text' || allowText).map(({ id, label, key, Icon }) => {
        const active = st.tool === id
        return (
          <Tip key={id} label={label} kbd={compact ? undefined : key}>
            <button
              onClick={() => update((s) => ({ ...s, tool: id }))}
              aria-pressed={active}
              aria-label={label}
              className={cn(
                'relative grid shrink-0 place-items-center rounded-xl text-muted-foreground transition-[background,color,transform] duration-150 hover:bg-accent hover:text-foreground active:scale-95',
                btn,
                active && 'bg-ink-soft text-ink hover:bg-ink-soft hover:text-ink',
              )}
            >
              <Icon size={icon} strokeWidth={1.75} />
              {(id === 'pen' || id === 'highlighter' || id === 'text') && (
                <span
                  className={cn('absolute bottom-1 h-[3px] rounded-full transition-all', active ? 'w-4' : 'w-2.5 opacity-70')}
                  style={{ background: id === 'pen' ? st.pen.color : id === 'text' ? st.text.color : st.highlighter.color }}
                />
              )}
            </button>
          </Tip>
        )
      })}

      {/* Màn hình rộng: hiện thẳng bảng màu và cỡ nét */}
      <div className={cn('items-center gap-0.5', compact || narrow || isLasso ? 'hidden' : 'hidden sm:flex')}>
        <Palette {...paletteProps} />
      </div>
      {/* Màn hình hẹp / khung vẽ nhúng: gộp vào một nút */}
      <div className={cn('items-center', isLasso ? 'hidden' : compact || narrow ? 'flex' : 'flex sm:hidden')}>
        <Sep />
        <Popover>
          <PopoverTrigger asChild>
            <button
              aria-label="Màu và cỡ nét"
              className={cn('flex shrink-0 items-center gap-1.5 rounded-xl px-2 hover:bg-accent', compact ? 'h-8' : 'h-10')}
            >
              <span
                className="block rounded-full ring-1 ring-foreground/20"
                style={{
                  width: isEraser ? 14 : 18,
                  height: isEraser ? 14 : 18,
                  background: isEraser ? 'transparent' : curColor,
                  border: isEraser ? '1.5px solid currentColor' : undefined,
                }}
              />
              <span className="text-xs tabular-nums text-muted-foreground">{sizes.indexOf(curSize) + 1}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent side={compact ? 'bottom' : 'top'} align="center" className="w-auto p-2" onOpenAutoFocus={(e) => e.preventDefault()}>
            <div className="flex w-[15.5rem] flex-wrap items-center gap-x-0.5 gap-y-1.5 [&>[aria-hidden]]:hidden">
              <Palette {...paletteProps} />
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {onInsertImage && (
        <>
        <Sep />
        <Tip label="Chèn ảnh" kbd={compact ? undefined : '⌘V'}>
          <button
            onClick={onInsertImage}
            aria-label="Chèn ảnh"
            className={cn('grid shrink-0 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:scale-95', btn)}
          >
            <ImagePlus size={icon} strokeWidth={1.75} />
          </button>
        </Tip>
        </>
      )}
      {(onUndo || onRedo) && (
        <>
          <Sep />
          <Tip label="Hoàn tác" kbd={compact ? undefined : '⌘Z'}>
            <button
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Hoàn tác"
              className={cn('grid shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35', btn)}
            >
              <Undo2 size={icon - 1} strokeWidth={1.75} />
            </button>
          </Tip>
          <Tip label="Làm lại" kbd={compact ? undefined : '⇧⌘Z'}>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Làm lại"
              className={cn('grid shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35', btn)}
            >
              <Redo2 size={icon - 1} strokeWidth={1.75} />
            </button>
          </Tip>
        </>
      )}
      {extra}
    </div>
  )
}
