import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Highlighter,
  Hourglass,
  ImagePlus,
  Lasso,
  Link2,
  Minus,
  PenLine,
  Plus,
  Redo2,
  Ruler,
  ScanSearch,
  Settings2,
  Shapes,
  Square,
  Star,
  Sticker,
  Triangle,
  Type,
  Undo2,
  RectangleHorizontal,
} from 'lucide-react'
import type { InkSettings, ToolId } from './InkSurface'
import type { PenKind } from './model'
import { TAPE_COLORS } from './model'
import type { ShapeKind } from './shapes'
import { readLocal, toast, writeLocal } from '@/lib/app'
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

export type PenStyle = 'fountain' | PenKind

export interface Favorite {
  id: string
  tool: 'pen' | 'highlighter'
  color: string
  size: number
  kind?: PenStyle
}

export interface ToolState {
  tool: ToolId
  /** công cụ dùng ngay trước — để chạm đúp đổi qua lại (thay cho chạm đúp thân bút) */
  prevTool: ToolId
  pen: { color: string; size: number; kind: PenStyle }
  highlighter: { color: string; size: number; straight: boolean }
  laser: { color: string; size: number }
  shape: { kind: ShapeKind; color: string; size: number }
  tapeColor: string
  eraserSize: number
  /** stroke: xoá cả nét chạm vào; partial: chỉ xoá phần tẩy đi qua */
  eraserMode: 'stroke' | 'partial'
  /** tẩy chỉ ăn bút dạ quang, chữ viết giữ nguyên */
  eraseHLOnly: boolean
  /** nhấc tẩy lên thì tự quay lại công cụ trước */
  eraserReturn: boolean
  text: { color: string; size: number }
  favorites: Favorite[]
  penOnly: boolean
  /** gạch đi gạch lại lên nét để xoá */
  scribbleErase: boolean
  /** giữ yên bút cuối nét để nắn thành hình */
  holdToShape: boolean
  /** chạm đúp một ngón lên trang để đổi qua lại công cụ (khi chỉ bút mới viết) */
  fingerSwap: boolean
  /** viết gần cuối trang cuối → tự thêm trang mới */
  autoPage: boolean
}

const DEFAULTS: ToolState = {
  tool: 'pen',
  prevTool: 'eraser',
  pen: { color: PEN_COLORS[0], size: PEN_SIZES[1], kind: 'fountain' },
  highlighter: { color: HIGHLIGHT_COLORS[0], size: HIGHLIGHT_SIZES[1], straight: false },
  laser: { color: PEN_COLORS[3], size: PEN_SIZES[2] },
  shape: { kind: 'rect', color: PEN_COLORS[0], size: PEN_SIZES[1] },
  tapeColor: TAPE_COLORS[0],
  eraserSize: ERASER_SIZES[1],
  eraserMode: 'stroke',
  eraseHLOnly: false,
  eraserReturn: false,
  text: { color: PEN_COLORS[0], size: TEXT_SIZES[1] },
  favorites: [],
  penOnly: false,
  scribbleErase: true,
  holdToShape: true,
  fingerSwap: true,
  autoPage: true,
}

/** Đổi công cụ, nhớ công cụ trước đó */
export const withTool = (s: ToolState, tool: ToolId): ToolState =>
  s.tool === tool ? s : { ...s, tool, prevTool: s.tool }

function load(key: string): ToolState {
  // gộp với mặc định: bản lưu cũ có thể thiếu các trường mới
  const saved = readLocal<Partial<ToolState>>(key, DEFAULTS)
  return {
    ...DEFAULTS,
    ...saved,
    pen: { ...DEFAULTS.pen, ...saved.pen },
    highlighter: { ...DEFAULTS.highlighter, ...saved.highlighter },
    shape: { ...DEFAULTS.shape, ...saved.shape },
    favorites: saved.favorites ?? [],
  }
}

export function useInkTools(key = 'fn:tools') {
  const [st, setSt] = useState<ToolState>(() => load(key))
  const update = useCallback(
    (fn: (s: ToolState) => ToolState) =>
      setSt((s) => {
        let n = fn(s)
        if (n.tool !== s.tool && n.prevTool === s.prevTool) n = { ...n, prevTool: s.tool }
        writeLocal(key, n)
        return n
      }),
    [key],
  )
  /** quay về công cụ trước (chạm đúp) */
  const swap = useCallback(() => update((s) => ({ ...s, tool: s.prevTool, prevTool: s.tool })), [update])
  const settings: InkSettings = useMemo(() => {
    const cur =
      st.tool === 'highlighter'
        ? st.highlighter
        : st.tool === 'text'
          ? st.text
          : st.tool === 'laser'
            ? st.laser
            : st.tool === 'shape'
              ? st.shape
              : st.pen
    return {
      tool: st.tool,
      color: st.tool === 'tape' ? st.tapeColor : cur.color,
      size: cur.size,
      eraserSize: st.eraserSize,
      penOnly: st.penOnly,
      scribbleErase: st.scribbleErase,
      holdToShape: st.holdToShape,
      penKind: st.pen.kind === 'fountain' ? undefined : st.pen.kind,
      eraserMode: st.eraserMode,
      eraseHLOnly: st.eraseHLOnly,
      hlStraight: st.highlighter.straight,
      shapeKind: st.shape.kind,
    }
  }, [st])
  return { st, settings, update, swap }
}

export type InkTools = ReturnType<typeof useInkTools>

type Meta = { id: ToolId; label: string; key: string; Icon: typeof PenLine }
const MAIN_TOOLS: Meta[] = [
  { id: 'pen', label: 'Bút', key: 'P', Icon: PenLine },
  { id: 'highlighter', label: 'Bút dạ quang', key: 'H', Icon: Highlighter },
  { id: 'eraser', label: 'Tẩy', key: 'E', Icon: Eraser },
  { id: 'lasso', label: 'Chọn vùng (lasso)', key: 'L', Icon: Lasso },
  { id: 'shape', label: 'Hình', key: 'S', Icon: Shapes },
  { id: 'text', label: 'Hộp chữ', key: 'T', Icon: Type },
]
const MORE_TOOLS: Meta[] = [
  { id: 'laser', label: 'Bút tạm — nét tự phai', key: 'K', Icon: Hourglass },
  { id: 'tape', label: 'Băng che chữ', key: 'B', Icon: RectangleHorizontal },
  { id: 'link', label: 'Vùng liên kết', key: '', Icon: Link2 },
]
export const TOOL_LABEL: Record<ToolId, string> = Object.fromEntries(
  [...MAIN_TOOLS, ...MORE_TOOLS].map((t) => [t.id, t.label.toLowerCase()]),
) as Record<ToolId, string>

const SHAPES: { id: ShapeKind; label: string; Icon: typeof PenLine }[] = [
  { id: 'line', label: 'Đường thẳng', Icon: Minus },
  { id: 'arrow', label: 'Mũi tên', Icon: ArrowUpRight },
  { id: 'rect', label: 'Chữ nhật', Icon: Square },
  { id: 'ellipse', label: 'Tròn / elip', Icon: Circle },
  { id: 'triangle', label: 'Tam giác', Icon: Triangle },
]
const PEN_STYLES: { id: PenStyle; label: string }[] = [
  { id: 'fountain', label: 'Mực' },
  { id: 'ball', label: 'Bi' },
  { id: 'pencil', label: 'Chì' },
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

/** Nhóm nút chọn một (dạng viên thuốc) */
function Segmented<T extends string>({ value, options, onChange, compact }: { value: T; options: { id: T; label: string; Icon?: typeof PenLine }[]; onChange: (v: T) => void; compact?: boolean }) {
  return (
    <div className="flex shrink-0 items-center rounded-lg bg-muted p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          aria-label={o.label}
          title={o.label}
          onClick={() => onChange(o.id)}
          className={cn(
            'grid place-items-center rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors',
            compact ? 'h-6' : 'h-7',
            value === o.id && 'bg-card text-foreground shadow-sm',
          )}
        >
          {o.Icon ? <o.Icon size={15} strokeWidth={1.75} /> : o.label}
        </button>
      ))}
    </div>
  )
}

function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      title={title}
      className={cn(
        'h-7 shrink-0 rounded-lg px-2 text-xs font-medium transition-colors',
        on ? 'bg-ink-soft text-ink' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

interface PaletteProps {
  tools: InkTools
  compact?: boolean
  colors: string[]
  sizes: number[]
  curColor: string
  curSize: number
  setColor: (c: string) => void
  setSize: (n: number) => void
}

function Palette({ tools, compact, colors, sizes, curColor, curSize, setColor, setSize }: PaletteProps) {
  const { st, update } = tools
  const t = st.tool
  const isEraser = t === 'eraser'
  const isHL = t === 'highlighter'
  const isText = t === 'text'
  const isTape = t === 'tape'
  const showSizes = !isTape && t !== 'link'
  const showColors = !isEraser && t !== 'link'
  const canFav = t === 'pen' || t === 'highlighter'
  const faved =
    canFav &&
    st.favorites.some((f) => f.tool === t && f.color === curColor && f.size === curSize && (t !== 'pen' || (f.kind ?? 'fountain') === st.pen.kind))

  return (
    <>
      {t === 'pen' && (
        <>
          <Sep />
          <Segmented compact={compact} value={st.pen.kind} options={PEN_STYLES} onChange={(kind) => update((s) => ({ ...s, pen: { ...s.pen, kind } }))} />
        </>
      )}
      {t === 'shape' && (
        <>
          <Sep />
          <Segmented compact={compact} value={st.shape.kind} options={SHAPES} onChange={(kind) => update((s) => ({ ...s, shape: { ...s.shape, kind } }))} />
        </>
      )}
      {isEraser && (
        <>
          <Sep />
          <Segmented
            compact={compact}
            value={st.eraserMode}
            options={[
              { id: 'stroke', label: 'Cả nét' },
              { id: 'partial', label: 'Một phần' },
            ]}
            onChange={(eraserMode) => update((s) => ({ ...s, eraserMode }))}
          />
          <Chip on={st.eraseHLOnly} onClick={() => update((s) => ({ ...s, eraseHLOnly: !s.eraseHLOnly }))} title="Chỉ xoá bút dạ quang, giữ nguyên chữ viết">
            Chỉ dạ quang
          </Chip>
        </>
      )}
      {isHL && (
        <Chip on={st.highlighter.straight} onClick={() => update((s) => ({ ...s, highlighter: { ...s.highlighter, straight: !s.highlighter.straight } }))} title="Nét dạ quang tự kẻ thẳng theo dòng">
          Kẻ thẳng
        </Chip>
      )}
      {showColors && (
        <>
          <Sep />
          {(isTape ? TAPE_COLORS : colors).map((c) => (
            <button
              key={c}
              onClick={() => (isTape ? update((s) => ({ ...s, tapeColor: c })) : setColor(c))}
              aria-label={`Màu ${c}`}
              aria-pressed={(isTape ? st.tapeColor : curColor) === c}
              className={cn('grid shrink-0 place-items-center rounded-full', compact ? 'size-7' : 'size-8')}
            >
              <span
                className={cn(
                  'block rounded-full ring-offset-2 ring-offset-card transition-all duration-150',
                  compact ? 'size-4' : 'size-[18px]',
                  (isTape ? st.tapeColor : curColor) === c ? 'scale-110 ring-2 ring-foreground/70' : 'ring-1 ring-foreground/20 hover:scale-110',
                  isTape && 'rounded-[4px]',
                )}
                style={{ background: c }}
              />
            </button>
          ))}
          {!isTape && (
            <Tip label="Chọn màu khác">
              <label className={cn('relative grid shrink-0 cursor-pointer place-items-center rounded-full', compact ? 'size-7' : 'size-8')}>
                <span
                  className={cn('block rounded-full ring-1 ring-foreground/20', compact ? 'size-4' : 'size-[18px]')}
                  style={{
                    background: colors.includes(curColor) ? 'conic-gradient(#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)' : curColor,
                  }}
                />
                <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={curColor} onChange={(e) => setColor(e.target.value)} />
              </label>
            </Tip>
          )}
        </>
      )}

      {showSizes && <Sep />}
      {showSizes &&
        sizes.map((sz, i) => {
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
      {canFav && (
        <Tip label={faved ? 'Đã có trong bút yêu thích' : 'Lưu bút này vào yêu thích'}>
          <button
            aria-label="Lưu vào bút yêu thích"
            disabled={faved}
            onClick={() =>
              update((s) => ({
                ...s,
                favorites: [
                  ...s.favorites,
                  { id: Math.random().toString(36).slice(2, 9), tool: t as 'pen' | 'highlighter', color: curColor, size: curSize, kind: t === 'pen' ? s.pen.kind : undefined },
                ].slice(-6),
              }))
            }
            className={cn('grid shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:text-ink', compact ? 'size-7' : 'size-9')}
          >
            <Star size={16} strokeWidth={1.75} className={cn(faved && 'fill-current')} />
          </button>
        </Tip>
      )}
    </>
  )
}

const Sep = ({ className }: { className?: string }) => <span aria-hidden className={cn('mx-1 h-6 w-px shrink-0 bg-border', className)} />

/** Bút yêu thích: chạm để dùng, nhấn giữ để bỏ */
function Favorites({ tools, btn }: { tools: InkTools; btn: string }) {
  const { st, update } = tools
  const press = useRef(0)
  if (!st.favorites.length) return null
  const remove = (f: Favorite) => {
    update((s) => ({ ...s, favorites: s.favorites.filter((x) => x.id !== f.id) }))
    toast('Đã bỏ khỏi bút yêu thích.', { label: 'Hoàn tác', run: () => update((s) => ({ ...s, favorites: [...s.favorites, f] })) })
  }
  return (
    <>
      <Sep />
      {st.favorites.map((f) => {
        const active =
          st.tool === f.tool &&
          (f.tool === 'pen' ? st.pen.color === f.color && st.pen.size === f.size && st.pen.kind === (f.kind ?? 'fountain') : st.highlighter.color === f.color && st.highlighter.size === f.size)
        return (
          <Tip key={f.id} label={`${f.tool === 'pen' ? PEN_STYLES.find((p) => p.id === (f.kind ?? 'fountain'))?.label ?? 'Bút' : 'Dạ quang'} · giữ để bỏ`}>
            <button
              aria-label="Bút yêu thích"
              aria-pressed={active}
              onPointerDown={(e) => {
                const id = window.setTimeout(() => {
                  press.current = -1
                  remove(f)
                }, 550)
                press.current = id
                e.currentTarget.addEventListener('pointerup', () => clearTimeout(id), { once: true })
                e.currentTarget.addEventListener('pointerleave', () => clearTimeout(id), { once: true })
              }}
              onClick={() => {
                if (press.current === -1) {
                  press.current = 0
                  return
                }
                update((s) =>
                  withTool(
                    f.tool === 'pen'
                      ? { ...s, pen: { color: f.color, size: f.size, kind: f.kind ?? 'fountain' } }
                      : { ...s, highlighter: { ...s.highlighter, color: f.color, size: f.size } },
                    f.tool,
                  ),
                )
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                remove(f)
              }}
              className={cn('grid shrink-0 place-items-center rounded-xl transition-colors hover:bg-accent', btn, active && 'bg-accent')}
            >
              <span
                className={cn('block rounded-full', f.tool === 'highlighter' && 'rounded-[3px] opacity-80')}
                style={{
                  background: f.color,
                  width: f.tool === 'highlighter' ? 16 : 6 + f.size * 1.4,
                  height: f.tool === 'highlighter' ? 8 : 6 + f.size * 1.4,
                  boxShadow: f.kind === 'pencil' ? 'inset 0 0 0 2px rgb(255 255 255 / .35)' : undefined,
                }}
              />
            </button>
          </Tip>
        )
      })}
    </>
  )
}

export interface DockExtras {
  ruler?: { on: boolean; toggle: () => void }
  zoomWindow?: { on: boolean; toggle: () => void }
  stickers?: ReactNode
}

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
  more,
}: {
  /** vùng viết hẹp (vd: thanh bên + danh sách trang đang mở) → gộp bảng màu vào một nút */
  narrow?: boolean
  tools: InkTools
  /** sổ tay có hộp chữ, băng che, liên kết; khung vẽ trong trang văn bản thì không */
  allowText?: boolean
  onInsertImage?: () => void
  onUndo?: () => void
  onRedo?: () => void
  canUndo?: boolean
  canRedo?: boolean
  compact?: boolean
  extra?: ReactNode
  more?: DockExtras
}) {
  const { st, update } = tools
  const t = st.tool
  const isHL = t === 'highlighter'
  const isEraser = t === 'eraser'
  const isText = t === 'text'
  const colors = isHL ? HIGHLIGHT_COLORS : PEN_COLORS
  const sizes = isEraser ? ERASER_SIZES : isHL ? HIGHLIGHT_SIZES : isText ? TEXT_SIZES : PEN_SIZES
  const slot = (s: ToolState) =>
    s.tool === 'highlighter' ? 'highlighter' : s.tool === 'text' ? 'text' : s.tool === 'laser' ? 'laser' : s.tool === 'shape' ? 'shape' : 'pen'
  const cur = st[slot(st)]
  const curColor = cur.color
  const curSize = isEraser ? st.eraserSize : cur.size

  const setColor = (color: string) =>
    update((s) => {
      const k = slot(s)
      const next = { ...s, [k]: { ...s[k], color } } as ToolState
      // đang cầm tẩy/lasso mà chọn màu → quay về bút
      return k === 'pen' && s.tool !== 'pen' ? withTool(next, 'pen') : next
    })
  const setSize = (size: number) =>
    update((s) => {
      if (s.tool === 'eraser') return { ...s, eraserSize: size }
      const k = slot(s)
      return { ...s, [k]: { ...s[k], size } } as ToolState
    })

  const hidePalette = t === 'lasso' || t === 'link'
  const paletteProps = { tools, compact, colors, sizes, curColor, curSize, setColor, setSize }
  const btn = compact ? 'size-8' : 'size-10'
  const icon = compact ? 16 : 19
  const moreTools = allowText ? MORE_TOOLS : MORE_TOOLS.filter((m) => m.id === 'laser')
  const activeMore = moreTools.find((m) => m.id === t)

  const toolButton = ({ id, label, key, Icon }: Meta) => {
    const active = t === id
    const swatch = id === 'pen' ? st.pen.color : id === 'text' ? st.text.color : id === 'laser' ? st.laser.color : id === 'highlighter' ? st.highlighter.color : id === 'shape' ? st.shape.color : null
    return (
      <Tip key={id} label={label} kbd={compact || !key ? undefined : key}>
        <button
          onClick={() => update((s) => withTool(s, id))}
          aria-pressed={active}
          aria-label={label}
          className={cn(
            'relative grid shrink-0 place-items-center rounded-xl text-muted-foreground transition-[background,color,transform] duration-150 hover:bg-accent hover:text-foreground active:scale-95',
            btn,
            active && 'bg-ink-soft text-ink hover:bg-ink-soft hover:text-ink',
          )}
        >
          <Icon size={icon} strokeWidth={1.75} />
          {swatch && (
            <span className={cn('absolute bottom-1 h-[3px] rounded-full transition-all', active ? 'w-4' : 'w-2.5 opacity-70')} style={{ background: swatch }} />
          )}
        </button>
      </Tip>
    )
  }

  return (
    <div
      role="toolbar"
      aria-label="Công cụ vẽ"
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        // màn cảm ứng không đủ chỗ (điện thoại dọc, iPad dọc có thanh bên): xuống hàng thay vì cuộn ngang — Hoàn tác / Làm lại
        // không bị giấu ngoài mép. Máy tính (chuột) giữ như cũ: một hàng, cuộn ngang khi hẹp.
        'flex max-w-full items-center gap-0.5 overflow-x-auto thin-scroll pointer-coarse:flex-wrap pointer-coarse:justify-center',
        compact
          ? 'rounded-lg border bg-card/90 p-1 backdrop-blur'
          : 'rounded-2xl border border-border/70 bg-card/85 p-1.5 shadow-dock backdrop-blur-xl supports-[backdrop-filter]:bg-card/70',
      )}
    >
      {MAIN_TOOLS.filter((m) => (m.id !== 'text' && m.id !== 'shape') || allowText || m.id === 'shape').map(toolButton)}

      {/* Công cụ phụ: bút tạm, băng che, liên kết, thước, khung phóng to, nhãn dán, ảnh */}
      <Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                aria-label="Thêm công cụ"
                aria-pressed={!!activeMore}
                className={cn(
                  'relative grid shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground active:scale-95',
                  btn,
                  activeMore && 'bg-ink-soft text-ink hover:bg-ink-soft hover:text-ink',
                )}
              >
                {activeMore ? <activeMore.Icon size={icon} strokeWidth={1.75} /> : <Plus size={icon} strokeWidth={1.75} />}
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="top">Thêm công cụ</TooltipContent>
        </Tooltip>
        <PopoverContent side={compact ? 'bottom' : 'top'} align="center" className="w-64 p-1.5" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="grid gap-0.5">
            {moreTools.map((m) => (
              <MenuRow key={m.id} Icon={m.Icon} label={m.label} kbd={m.key} on={t === m.id} onClick={() => update((s) => withTool(s, m.id))} />
            ))}
            {(more?.ruler || more?.zoomWindow || onInsertImage) && <div className="mx-2 my-1 h-px bg-border" />}
            {more?.ruler && <MenuRow Icon={Ruler} label="Thước kẻ" kbd="R" on={more.ruler.on} onClick={more.ruler.toggle} />}
            {more?.zoomWindow && <MenuRow Icon={ScanSearch} label="Khung phóng to để viết" kbd="Z" on={more.zoomWindow.on} onClick={more.zoomWindow.toggle} />}
            {onInsertImage && <MenuRow Icon={ImagePlus} label="Chèn ảnh" kbd="⌘V" on={false} onClick={onInsertImage} />}
          </div>
          {more?.stickers && (
            <>
              <div className="mx-2 my-1 h-px bg-border" />
              <div className="flex items-center gap-1.5 px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">
                <Sticker size={13} /> Nhãn dán của bạn
              </div>
              {more.stickers}
            </>
          )}
        </PopoverContent>
      </Popover>

      {!compact && <Favorites tools={tools} btn={btn} />}

      {/* Màn hình rộng: hiện thẳng bảng màu và cỡ nét */}
      <div className={cn('items-center gap-0.5', compact || narrow || hidePalette ? 'hidden' : 'hidden sm:flex')}>
        <Palette {...paletteProps} />
      </div>
      {/* Màn hình hẹp / khung vẽ nhúng: gộp vào một nút */}
      <div className={cn('items-center', hidePalette ? 'hidden' : compact || narrow ? 'flex' : 'flex sm:hidden')}>
        {/* điện thoại dọc: thanh xuống hàng ngay đây → vạch ngăn đứng đầu hàng thì thừa */}
        <Sep className="max-sm:pointer-coarse:hidden" />
        <Popover>
          <PopoverTrigger asChild>
            <button aria-label="Màu và cỡ nét" className={cn('flex shrink-0 items-center gap-1.5 rounded-xl px-2 hover:bg-accent', compact ? 'h-8' : 'h-10')}>
              <span
                className="block rounded-full ring-1 ring-foreground/20"
                style={{
                  width: isEraser ? 14 : 18,
                  height: isEraser ? 14 : 18,
                  background: isEraser ? 'transparent' : t === 'tape' ? st.tapeColor : curColor,
                  border: isEraser ? '1.5px solid currentColor' : undefined,
                }}
              />
              {t !== 'tape' && <span className="text-xs tabular-nums text-muted-foreground">{sizes.indexOf(curSize) + 1}</span>}
            </button>
          </PopoverTrigger>
          <PopoverContent side={compact ? 'bottom' : 'top'} align="center" className="w-auto p-2" onOpenAutoFocus={(e) => e.preventDefault()}>
            <div className="flex w-[17rem] flex-wrap items-center gap-x-0.5 gap-y-1.5 [&>[aria-hidden]]:hidden">
              <Palette {...paletteProps} />
            </div>
          </PopoverContent>
        </Popover>
      </div>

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
      {!compact && (
        <>
          <Sep />
          <PencilSettings tools={tools} btn={btn} icon={icon} />
        </>
      )}
    </div>
  )
}

function MenuRow({ Icon, label, kbd, on, onClick }: { Icon: typeof PenLine; label: string; kbd?: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn('flex h-9 items-center gap-2.5 rounded-lg px-2 text-left text-sm transition-colors hover:bg-accent', on && 'bg-ink-soft text-ink hover:bg-ink-soft')}
    >
      <Icon size={17} strokeWidth={1.75} />
      <span className="flex-1">{label}</span>
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  )
}

/* ---------- Cài đặt bút & cử chỉ ---------- */

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-start gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-accent">
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        <span className="block text-xs leading-snug text-muted-foreground">{hint}</span>
      </span>
      <span aria-hidden className={cn('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-foreground' : 'bg-foreground/15')}>
        <span className={cn('size-4 rounded-full bg-background shadow-sm transition-transform', on && 'translate-x-4')} />
      </span>
    </button>
  )
}

const GESTURES: [string, string][] = [
  ['Chụm hai ngón', 'Phóng to, thu nhỏ trang'],
  ['Chạm hai ngón', 'Hoàn tác'],
  ['Chạm ba ngón', 'Làm lại'],
  ['Gạch đi gạch lại lên chữ', 'Xoá những nét bị gạch'],
  ['Vẽ rồi giữ yên bút', 'Nắn thành đường thẳng, tròn, tam giác, chữ nhật'],
  ['Chạm đúp một ngón', 'Đổi qua lại công cụ vừa dùng'],
  ['Chạm vào băng che chữ', 'Lật mở / đóng lại'],
  ['Thước: kéo một ngón, xoay hai ngón', 'Bút viết dọc mép thước thành đường thẳng'],
]

function PencilSettings({ tools, btn, icon }: { tools: InkTools; btn: string; icon: number }) {
  const { st, update } = tools
  const set = (patch: Partial<ToolState>) => update((s) => ({ ...s, ...patch }))
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button aria-label="Cài đặt bút và cử chỉ" className={cn('grid shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground active:scale-95', btn)}>
              <Settings2 size={icon - 1} strokeWidth={1.75} />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">Bút và cử chỉ</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" className="thin-scroll max-h-[70vh] w-80 overflow-y-auto p-1.5" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">Bút cảm ứng</div>
        <Toggle on={st.penOnly} onChange={(v) => set({ penOnly: v })} label="Chỉ bút mới viết" hint="Ngón tay dùng để cuộn, chụm, chạm cử chỉ; tay tì lên màn hình không để lại vết." />
        <Toggle on={st.scribbleErase} onChange={(v) => set({ scribbleErase: v })} label="Gạch để xoá" hint="Gạch đi gạch lại thật nhanh lên chữ để xoá chữ đó." />
        <Toggle on={st.holdToShape} onChange={(v) => set({ holdToShape: v })} label="Giữ để nắn hình" hint="Vẽ xong giữ yên bút nửa giây để nắn thành hình gọn." />
        <Toggle on={st.fingerSwap} onChange={(v) => set({ fingerSwap: v })} label="Chạm đúp ngón tay để đổi công cụ" hint="Thay cho chạm đúp thân bút (trình duyệt không nhận được cử chỉ đó)." />
        <Toggle on={st.eraserReturn} onChange={(v) => set({ eraserReturn: v })} label="Tẩy xong quay lại bút" hint="Nhấc tẩy lên là tự về công cụ vừa dùng trước đó." />
        <Toggle on={st.autoPage} onChange={(v) => set({ autoPage: v })} label="Tự thêm trang" hint="Viết gần cuối trang cuối cùng thì có sẵn trang mới bên dưới." />
        <div className="mx-2 my-1.5 h-px bg-border" />
        <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">Cử chỉ</div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-2 pb-1.5 text-xs">
          {GESTURES.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-foreground">{k}</dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  )
}
