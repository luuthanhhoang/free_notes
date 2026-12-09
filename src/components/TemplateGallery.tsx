import { useMemo, useState } from 'react'
import { FileText, FolderClosed, Loader2, NotebookPen } from 'lucide-react'
import type { Paper } from '@/db'
import { openPage, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { TEMPLATES, TEMPLATE_CATEGORIES, type PreviewBlock, type Template, type TemplateCategory } from '@/lib/templates'
import { PAPER_COLORS, paperGeometry } from '@/ink/paper'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/** Thư viện mẫu: chọn một mẫu → tạo trang/sổ/thư mục mới (trong thư mục đang mở nếu có) */
export default function TemplateGallery({
  open,
  parentId,
  onOpenChange,
}: {
  open: boolean
  parentId: string | null
  onOpenChange: (o: boolean) => void
}) {
  const [cat, setCat] = useState<TemplateCategory | 'all'>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const list = useMemo(() => TEMPLATES.filter((t) => cat === 'all' || t.category === cat), [cat])

  const use = async (t: Template) => {
    if (busy) return
    setBusy(t.id)
    try {
      const id = await t.create(parentId)
      onOpenChange(false)
      openPage(id)
    } catch (err) {
      console.error(err)
      toast('Không tạo được từ mẫu này. Thử lại nhé.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(44rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <div className="border-b px-5 pt-5 pb-3">
          <DialogTitle className="font-heading text-xl">Mẫu ghi chú</DialogTitle>
          <DialogDescription className="mt-1">
            Bắt đầu nhanh từ bố cục dựng sẵn{parentId ? ' — sẽ tạo trong thư mục đang mở' : ''}. Tạo xong vẫn sửa thoải mái.
          </DialogDescription>
          <div role="tablist" aria-label="Loại mẫu" className="thin-scroll -mx-1 mt-3 flex gap-1 overflow-x-auto px-1">
            {TEMPLATE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={cat === c.id}
                onClick={() => setCat(c.id)}
                className={cn(
                  'h-8 shrink-0 rounded-full px-3 text-sm transition-colors',
                  cat === c.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
            {list.map((t) => (
              <button
                key={t.id}
                onClick={() => use(t)}
                disabled={!!busy}
                className="group text-left outline-none disabled:cursor-wait"
              >
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl border bg-muted/60 transition-[border-color,box-shadow] duration-200 group-hover:border-foreground/15 group-hover:shadow-pop group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <div className="absolute inset-x-[9%] top-[11%] -bottom-2 overflow-hidden rounded-t-[7px] bg-paper shadow-[0_1px_3px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.05)] transition-transform duration-300 ease-out group-hover:-translate-y-1">
                    <TemplatePreview t={t} />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-paper to-transparent" />
                  </div>
                  {busy === t.id && (
                    <div className="absolute inset-0 grid place-items-center bg-background/60">
                      <Loader2 className="size-5 animate-spin text-ink" />
                    </div>
                  )}
                </div>
                <div className="mt-2.5 flex items-center gap-1.5 px-0.5 text-sm font-medium">
                  <KindIcon kind={t.kind} />
                  <span className="truncate">{t.title}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 px-0.5 text-xs leading-snug text-muted-foreground">{t.desc}</p>
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function KindIcon({ kind }: { kind: Template['kind'] }) {
  const Icon = kind === 'notebook' ? NotebookPen : kind === 'folder' ? FolderClosed : FileText
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
}

function TemplatePreview({ t }: { t: Template }) {
  const pv = t.preview
  if ('paper' in pv) return <PaperPreview paper={pv.paper} />
  if ('items' in pv) {
    return (
      <div className="flex h-full flex-col gap-1.5 p-3 text-zinc-700 *:shrink-0">
        <div className="mb-0.5 flex items-center gap-1.5">
          <span className="text-[15px] leading-none">{t.icon}</span>
          <span className="truncate font-heading text-[11px] font-semibold text-zinc-800">{t.title}</span>
        </div>
        {pv.items.map((line) => (
          <div key={line} className="flex items-center gap-1.5 rounded-[5px] border border-zinc-200 px-1.5 py-1 text-[9.5px] leading-tight">
            <span className="truncate">{line}</span>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col gap-[5px] px-3 pt-3 text-zinc-700 *:shrink-0">
      <span className="text-[17px] leading-none">{t.icon}</span>
      <div className="truncate font-heading text-[11.5px] leading-tight font-semibold text-zinc-900">{t.title}</div>
      {pv.blocks.map((b, i) => (
        <MiniBlock key={i} b={b} />
      ))}
    </div>
  )
}

const Bar = ({ w = '100%' }: { w?: string }) => <div className="h-[3px] shrink-0 rounded-full bg-zinc-200" style={{ width: w }} />

/** Một khối nội dung vẽ thu nhỏ: đủ để nhận ra bố cục, không cần đọc được */
function MiniBlock({ b }: { b: PreviewBlock }) {
  switch (b.t) {
    case 'h':
      return <div className="mt-1 truncate text-[8.5px] leading-tight font-semibold text-zinc-800">{b.text}</div>
    case 'p':
      return (
        <div className="space-y-[3px]">
          <Bar />
          <Bar w="62%" />
        </div>
      )
    case 'callout':
      return (
        <div className="flex items-center gap-1 rounded-[4px] bg-zinc-100 px-1.5 py-1">
          <span className="text-[8px] leading-none">{b.emoji}</span>
          <Bar w="70%" />
        </div>
      )
    case 'table':
      return (
        <div className="grid overflow-hidden rounded-[3px] border border-zinc-200" style={{ gridTemplateColumns: `repeat(${b.cols}, 1fr)` }}>
          {Array.from({ length: b.cols * b.rows }, (_, i) => (
            <div key={i} className={cn('h-[7px] border-zinc-200', i < b.cols && 'bg-zinc-100', i % b.cols && 'border-l', i >= b.cols && 'border-t')} />
          ))}
        </div>
      )
    case 'todo':
      return (
        <div className="space-y-[4px]">
          {Array.from({ length: b.n }, (_, i) => (
            <div key={i} className="flex items-center gap-1">
              <span className="size-[6px] shrink-0 rounded-[1.5px] border border-zinc-400" />
              <Bar w={i % 2 ? '48%' : '66%'} />
            </div>
          ))}
        </div>
      )
    case 'list':
      return (
        <div className="space-y-[4px]">
          {Array.from({ length: b.n }, (_, i) => (
            <div key={i} className="flex items-center gap-1">
              <span className="size-[3px] shrink-0 rounded-full bg-zinc-400" />
              <Bar w={i % 2 ? '52%' : '72%'} />
            </div>
          ))}
        </div>
      )
    case 'toggle':
      return (
        <div className="flex items-center gap-1 text-[8px] leading-tight text-zinc-600">
          <span className="text-[6px] text-zinc-400">▶</span>
          <span className="truncate">{b.text}</span>
        </div>
      )
    case 'quote':
      return (
        <div className="border-l-2 border-zinc-300 py-px pl-1.5">
          <Bar w="80%" />
        </div>
      )
    case 'math':
      return <div className="py-0.5 text-center font-serif text-[8.5px] text-zinc-600 italic">f′(x) = lim (f(x+h) − f(x)) / h</div>
  }
}

/** Xem trước mẫu giấy: vẽ phần đầu trang A4 bằng SVG */
function PaperPreview({ paper }: { paper: Paper }) {
  const W = 794
  const H = 1123
  const items = paper === 'blank' ? [] : paperGeometry(paper, W, H)
  return (
    <svg viewBox={`0 0 ${W} ${W * 0.8}`} preserveAspectRatio="xMidYMin slice" className="size-full" aria-hidden>
      {items.map((it, i) =>
        it.t === 'line' ? (
          <line key={i} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={PAPER_COLORS[it.tone]} strokeWidth={it.w * 1.6} />
        ) : it.t === 'rect' ? (
          <rect key={i} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill="none" stroke={PAPER_COLORS.strong} strokeWidth={2} />
        ) : it.t === 'dot' ? (
          <circle key={i} cx={it.x} cy={it.y} r={2.6} fill={PAPER_COLORS.dot} />
        ) : (
          <text key={i} x={it.x} y={it.y} fontSize={it.size * 1.2} fontWeight={it.bold ? 600 : 400} fill={PAPER_COLORS.label} style={{ fontFamily: 'var(--font-sans)' }}>
            {it.text}
          </text>
        ),
      )}
      {paper === 'blank' && (
        <path d="M200 320c60-120 140-140 160-60s-80 120-40 40 100-100 140-40 20 80 80 20" fill="none" stroke="var(--ink)" strokeWidth={10} strokeLinecap="round" opacity={0.7} />
      )}
    </svg>
  )
}
