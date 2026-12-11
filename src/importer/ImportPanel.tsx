import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, FileArchive, FolderOpen, Layers, Loader2, NotebookText, Upload } from 'lucide-react'
import { openPage, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { ImportPlan, ImportSource, PlanPage } from './model'
import { importErrorText } from './errors'

/* Nhập từ app khác: chọn nguồn → đọc tệp (có tiến độ, huỷ được) → xem trước → ghi (có tiến độ, huỷ được) */

type Step =
  | { name: 'pick' }
  | { name: 'reading'; label: string; done: number; total: number }
  | { name: 'preview'; plan: ImportPlan }
  | { name: 'writing'; plan: ImportPlan; done: number; total: number }
  | { name: 'done'; plan: ImportPlan; rootIds: string[]; created: number; repaired: number; repairedPages: number }

const SOURCES: { id: ImportSource; title: string; desc: string; Icon: typeof Layers }[] = [
  { id: 'anki', title: 'Anki', desc: 'Tệp .apkg hoặc .colpkg. Giữ deck con, kiểu thẻ (cơ bản, hai chiều, điền chỗ trống), lịch ôn, ảnh và âm thanh.', Icon: Layers },
  { id: 'notion', title: 'Notion', desc: 'Tệp .zip xuất dạng “Markdown & CSV”. Giữ cây trang, ảnh, liên kết; database thành bảng.', Icon: FileArchive },
  { id: 'markdown', title: 'Markdown / Obsidian', desc: 'Cả thư mục (kho Obsidian), nhiều tệp .md hoặc một .zip. Giữ thư mục; [[liên kết]] thành nhắc trang.', Icon: NotebookText },
]

function pickFiles(accept: string, opts: { multiple?: boolean; dir?: boolean } = {}): Promise<File[]> {
  return new Promise((res) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (accept) input.accept = accept
    input.multiple = !!opts.multiple
    if (opts.dir) input.setAttribute('webkitdirectory', '')
    input.onchange = () => res([...(input.files ?? [])])
    input.oncancel = () => res([])
    input.click()
  })
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
const nf = (n: number) => n.toLocaleString('vi-VN')

export interface ImportTarget {
  /** nơi đích (thư mục / môn): trang gốc của bản nhập nằm trong đây thay vì ở gốc */
  parentId?: string | null
  /** chỉ hiện một nguồn (vd 'anki' khi nhập bộ thẻ vào thư mục) */
  only?: ImportSource
  /** tệp đã chọn sẵn → đọc ngay */
  files?: File[]
}

export default function ImportPanel({ onFinish, parentId = null, only, files: initial }: { onFinish?: () => void } & ImportTarget) {
  const [step, setStep] = useState<Step>({ name: 'pick' })
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const ctl = useRef<AbortController | null>(null)
  useEffect(() => () => ctl.current?.abort(), [])
  useEffect(() => {
    if (initial?.length) void read(initial.some((f) => /\.(apkg|colpkg)$/i.test(f.name)) ? 'anki' : (only ?? 'markdown'), initial)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const read = async (source: ImportSource, files: File[]) => {
    if (!files.length) return
    setError(null)
    const ac = (ctl.current = new AbortController())
    setStep({ name: 'reading', label: 'Đang đọc tệp', done: 0, total: 0 })
    try {
      const { planFiles } = await import('./load')
      const plan = await planFiles(source, files, {
        signal: ac.signal,
        onProgress: (done, total, label) => !ac.signal.aborted && setStep({ name: 'reading', label, done, total }),
      })
      if (ac.signal.aborted) return
      if (!plan.pages.length) throw new Error('Không tìm thấy nội dung nào để nhập.')
      setStep({ name: 'preview', plan })
    } catch (e) {
      if (isAbort(e)) return
      setError(importErrorText(e, files.length === 1 ? files[0].name : undefined))
      setStep({ name: 'pick' })
    }
  }

  const write = async (plan: ImportPlan) => {
    const ac = (ctl.current = new AbortController())
    setStep({ name: 'writing', plan, done: 0, total: plan.pages.length })
    try {
      const { writePlan } = await import('./write')
      const r = await writePlan(plan, { parentId, signal: ac.signal, onProgress: (done, total) => setStep({ name: 'writing', plan, done, total }) })
      if (r.cancelled) {
        toast(`Đã huỷ. ${nf(r.created)} trang đã tạo được chuyển vào thùng rác.`)
        setStep({ name: 'preview', plan })
        return
      }
      setStep({ name: 'done', plan, rootIds: r.rootIds, created: r.created, repaired: r.repaired, repairedPages: r.repairedPages })
    } catch (e) {
      setError(`Nhập không thành công: ${importErrorText(e)}`)
      setStep({ name: 'preview', plan })
    }
  }

  const cancel = () => {
    ctl.current?.abort()
    if (step.name === 'reading') setStep({ name: 'pick' })
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDrag(false)
    const files = [...e.dataTransfer.files]
    if (!files.length) return
    const anki = files.some((f) => /\.(apkg|colpkg)$/i.test(f.name))
    void read(anki ? 'anki' : 'markdown', files)
  }

  if (step.name === 'reading' || step.name === 'writing') {
    const label = step.name === 'reading' ? step.label : 'Đang tạo trang'
    const pct = step.total ? Math.round((step.done / step.total) * 100) : null
    return (
      <div className="flex flex-col gap-4 py-6" aria-live="polite">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Loader2 className="size-4 animate-spin text-muted-foreground" /> {label}
          {step.total > 0 && (
            <span className="font-normal text-muted-foreground tabular-nums">
              {nf(step.done)} / {nf(step.total)}
            </span>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
          <div
            className={cn('h-full rounded-full bg-primary transition-[width] duration-200', pct === null && 'w-1/3 animate-pulse')}
            style={pct === null ? undefined : { width: `${Math.max(2, pct)}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {step.name === 'writing' ? 'Huỷ giữa chừng: các trang đã tạo được chuyển vào thùng rác, khôi phục được.' : 'Bạn vẫn dùng Mực bình thường trong lúc chờ.'}
        </p>
        <div>
          <Button variant="outline" onClick={cancel}>
            Huỷ
          </Button>
        </div>
      </div>
    )
  }

  if (step.name === 'preview') return <Preview plan={step.plan} error={error} onBack={() => setStep({ name: 'pick' })} onImport={() => write(step.plan)} />

  if (step.name === 'done') {
    const { plan, rootIds, created, repaired, repairedPages } = step
    return (
      <div className="flex flex-col gap-3 py-6">
        <p className="text-sm font-medium">Đã nhập {nf(created)} trang từ {sourceName(plan.source)}.</p>
        {plan.source === 'anki' && <p className="text-sm text-muted-foreground">Thẻ đã vào Ôn tập, lịch ôn được giữ nguyên.</p>}
        {repaired > 0 && (
          <p className="text-sm text-muted-foreground">
            Đã sửa {nf(repaired)} khối không hợp lệ ở {nf(repairedPages)} trang để không mất chữ (chi tiết trong Đồng bộ &amp; dữ liệu → Nhật ký lỗi).
          </p>
        )}
        <div className="flex gap-2">
          {rootIds[0] && (
            <Button
              onClick={() => {
                openPage(rootIds[0])
                onFinish?.()
              }}
            >
              Mở {rootIds.length > 1 ? 'trang đầu tiên' : 'trang vừa nhập'}
            </Button>
          )}
          <Button variant="outline" onClick={() => setStep({ name: 'pick' })}>
            Nhập thêm
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
      className={cn('flex flex-col gap-3 rounded-xl transition-colors', drag && 'bg-accent/60 ring-2 ring-ring/40')}
    >
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}
      {SOURCES.filter((s) => !only || s.id === only).map(({ id, title, desc, Icon }) => (
        <div key={id} className="flex items-start gap-3 rounded-xl border bg-card p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-foreground/75">
            <Icon className="size-[18px]" strokeWidth={1.7} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {id === 'anki' && (
                <Button variant="outline" size="sm" onClick={async () => read('anki', await pickFiles('.apkg,.colpkg'))}>
                  <Upload /> Chọn tệp Anki
                </Button>
              )}
              {id === 'notion' && (
                <Button variant="outline" size="sm" onClick={async () => read('notion', await pickFiles('.zip,application/zip', { multiple: true }))}>
                  <Upload /> Chọn tệp .zip
                </Button>
              )}
              {id === 'markdown' && (
                <>
                  <Button variant="outline" size="sm" onClick={async () => read('markdown', await pickFiles('', { dir: true }))}>
                    <FolderOpen /> Chọn thư mục
                  </Button>
                  <Button variant="outline" size="sm" onClick={async () => read('markdown', await pickFiles('.md,.markdown,.zip,text/markdown', { multiple: true }))}>
                    <Upload /> Chọn tệp
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}
      <p className="px-1 text-xs text-muted-foreground">Hoặc kéo thả tệp vào đây. Mọi thứ được đọc ngay trên máy bạn, không tải lên đâu cả.</p>
    </div>
  )
}

const sourceName = (s: ImportSource) => (s === 'anki' ? 'Anki' : s === 'notion' ? 'Notion' : 'Markdown')

function Preview({ plan, error, onBack, onImport }: { plan: ImportPlan; error: string | null; onBack: () => void; onImport: () => void }) {
  const s = plan.stats
  const facts: [string, number | undefined][] = [
    ['trang', s.pages],
    ['thẻ (ghi chú)', s.notes],
    ['lượt ôn', s.cards],
    ['đã có lịch ôn', s.scheduled],
    ['ảnh', s.images],
    ['âm thanh', s.audio],
    ['bảng', s.tables],
    ['liên kết giữa trang', s.links],
  ]
  // cây xem trước: tối đa 14 dòng
  const kids = new Map<string | null, PlanPage[]>()
  const ids = new Set(plan.pages.map((p) => p.id))
  for (const p of plan.pages) {
    const k = p.parentId && ids.has(p.parentId) ? p.parentId : null
    kids.set(k, [...(kids.get(k) ?? []), p])
  }
  const rows: { p: PlanPage; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const p of kids.get(parent) ?? []) {
      if (rows.length >= 14) return
      rows.push({ p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk(null, 0)
  const more = plan.pages.length - rows.length

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm font-medium">
          {sourceName(plan.source)} · {plan.title}
        </p>
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex items-baseline gap-1.5">
                <dd className="order-first font-medium tabular-nums">{nf(v!)}</dd>
                <dt className="text-muted-foreground">{k}</dt>
              </div>
            ))}
        </dl>
      </div>
      <ul className="rounded-xl border bg-card py-1.5 text-sm" aria-label="Các trang sẽ tạo">
        {rows.map(({ p, depth }) => (
          <li key={p.id} className="flex items-center gap-2 py-1 pr-3" style={{ paddingLeft: 12 + depth * 16 }}>
            <span className="min-w-0 flex-1 truncate">{p.title || 'Không tên'}</span>
            {p.kind === 'folder' && <span className="text-xs text-muted-foreground">thư mục</span>}
            {!!p.cards && <span className="text-xs text-muted-foreground tabular-nums">{nf(p.cards)} thẻ</span>}
          </li>
        ))}
        {more > 0 && <li className="px-3 py-1 text-xs text-muted-foreground">và {nf(more)} trang nữa</li>}
      </ul>
      {[...plan.warnings, ...(error ? [error] : [])].map((w) => (
        <p key={w} className="flex items-start gap-2 text-sm text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {w}
        </p>
      ))}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack}>
          Chọn tệp khác
        </Button>
        <Button onClick={onImport}>Nhập {nf(plan.pages.length)} trang</Button>
      </div>
    </div>
  )
}
