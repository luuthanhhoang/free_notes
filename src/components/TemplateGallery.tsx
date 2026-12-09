import { useMemo, useState } from 'react'
import { FileText, FolderClosed, Loader2, NotebookPen } from 'lucide-react'
import type { Paper } from '@/db'
import { openPage, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { TEMPLATES, TEMPLATE_CATEGORIES, type Template, type TemplateCategory } from '@/lib/templates'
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
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl border bg-paper shadow-sm transition-[transform,box-shadow] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <TemplatePreview t={t} />
                  {busy === t.id && (
                    <div className="absolute inset-0 grid place-items-center bg-background/60">
                      <Loader2 className="size-5 animate-spin text-ink" />
                    </div>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                  <KindIcon kind={t.kind} />
                  <span className="truncate">{t.title}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">{t.desc}</p>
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
  if (!Array.isArray(t.preview)) return <PaperPreview paper={t.preview.paper} />
  if (t.kind === 'folder') {
    return (
      <div className="flex h-full flex-col justify-center gap-1.5 bg-muted/40 p-3">
        {t.preview.map((line) => (
          <div key={line} className="truncate rounded-md border bg-card px-2 py-1.5 text-[11px] text-zinc-700 shadow-xs">
            {line}
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className="h-full p-3 text-zinc-800">
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="text-base leading-none">{t.icon}</span>
        <span className="truncate font-heading text-[13px] font-semibold">{t.title}</span>
      </div>
      <div className="space-y-1.5">
        {t.preview.map((line, i) => (
          <div key={i}>
            <div className="truncate text-[10px] font-semibold text-zinc-600">{line}</div>
            <div className="mt-0.5 h-1 w-full rounded-full bg-zinc-900/10" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Xem trước mẫu giấy: vẽ phần đầu trang A4 bằng SVG */
function PaperPreview({ paper }: { paper: Paper }) {
  const W = 794
  const H = 1123
  const items = paper === 'blank' ? [] : paperGeometry(paper, W, H)
  return (
    <svg viewBox={`0 0 ${W} ${W * 0.75}`} className="size-full" aria-hidden>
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
