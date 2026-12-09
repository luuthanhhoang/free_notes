import { useEffect, useMemo, useState } from 'react'
import { History, Loader2, RotateCcw, Save } from 'lucide-react'
import type { JSONContent } from '@tiptap/react'
import { db, type NotebookData, type PageMeta, type PageVersion } from '@/db'
import { listVersions, restoreVersion, snapshot } from '@/lib/versions'
import { pageTitle, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ReadOnlyDoc } from '@/editor/DocView'
import { SheetThumb } from '@/ink/PagesPanel'

const REASON: Record<PageVersion['reason'], string> = {
  auto: 'Tự lưu khi đang sửa',
  manual: 'Bạn lưu thủ công',
  remote: 'Trước khi đồng bộ từ thiết bị khác',
  restore: 'Trước khi khôi phục bản cũ',
}

type Entry = PageVersion & { current?: boolean }

const dayLabel = (ts: number) => {
  const d = new Date(ts)
  const today = new Date()
  const y = new Date(today)
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Hôm nay'
  if (d.toDateString() === y.toDateString()) return 'Hôm qua'
  return d.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' })
}
const time = (ts: number) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })

function textOf(n?: JSONContent): string {
  if (!n) return ''
  if (n.text) return n.text
  return (n.content ?? []).map(textOf).join(' ')
}
function summary(v: Pick<PageVersion, 'doc' | 'notebook'>) {
  if (v.notebook) {
    const strokes = v.notebook.sheets.reduce((a, s) => a + s.strokes.length, 0)
    return `${v.notebook.sheets.length} trang · ${strokes} nét`
  }
  const words = textOf(v.doc).split(/\s+/).filter(Boolean).length
  return `${words} chữ`
}

export default function VersionHistory({ meta, open, onOpenChange }: { meta: PageMeta; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [list, setList] = useState<Entry[] | null>(null)
  const [sel, setSel] = useState(0)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const [versions, cur] = await Promise.all([listVersions(meta.id), db.contents.get(meta.id)])
    setList([{ pageId: meta.id, at: meta.updatedAt, reason: 'manual', doc: cur?.doc, notebook: cur?.notebook, current: true }, ...versions])
  }
  useEffect(() => {
    if (!open) return
    setList(null)
    setSel(0)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meta.id])

  const groups = useMemo(() => {
    const out: { day: string; items: { e: Entry; i: number }[] }[] = []
    list?.forEach((e, i) => {
      const day = dayLabel(e.at)
      if (out.at(-1)?.day !== day) out.push({ day, items: [] })
      out.at(-1)!.items.push({ e, i })
    })
    return out
  }, [list])

  const picked = list?.[sel]

  const saveNow = async () => {
    await snapshot(meta.id, 'manual')
    await load()
    toast('Đã lưu một phiên bản.')
  }
  const restore = async () => {
    if (!picked || picked.current) return
    setBusy(true)
    try {
      await restoreVersion(picked)
      toast(`Đã khôi phục bản lúc ${time(picked.at)}, ${dayLabel(picked.at).toLowerCase()}. Bản trước đó vẫn còn trong lịch sử.`)
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(46rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <div className="flex items-start gap-3 border-b px-5 py-4 pr-12">
          <div className="min-w-0 flex-1">
            <DialogTitle className="font-heading text-xl">Lịch sử phiên bản</DialogTitle>
            <DialogDescription className="mt-0.5 truncate">
              {pageTitle(meta)} · lưu trên thiết bị này, giữ tối đa 30 ngày
            </DialogDescription>
          </div>
          <Button variant="outline" size="sm" onClick={saveNow}>
            <Save /> Lưu bản hiện tại
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav aria-label="Các phiên bản" className="thin-scroll max-h-48 shrink-0 overflow-y-auto border-b p-2 sm:max-h-none sm:w-64 sm:border-r sm:border-b-0">
            {!list && <Loader2 className="mx-auto mt-6 size-5 animate-spin text-muted-foreground" />}
            {list?.length === 1 && (
              <p className="px-2 pt-3 text-xs leading-relaxed text-muted-foreground">
                Chưa có bản cũ nào. Mực tự lưu một bản mỗi 10 phút khi bạn sửa trang, và trước khi bản từ thiết bị khác ghi đè.
              </p>
            )}
            {groups.map((g) => (
              <div key={g.day} className="mb-2">
                <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground first-letter:uppercase">{g.day}</div>
                {g.items.map(({ e, i }) => (
                  <button
                    key={e.id ?? 'current'}
                    onClick={() => setSel(i)}
                    className={cn(
                      'flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors',
                      sel === i ? 'bg-ink-soft' : 'hover:bg-accent',
                    )}
                  >
                    <span className={cn('flex w-full items-center gap-2 text-sm font-medium', sel === i && 'text-ink')}>
                      {e.current ? 'Bản hiện tại' : time(e.at)}
                      <span className="ml-auto text-[11px] font-normal text-muted-foreground">{summary(e)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{e.current ? `Sửa lúc ${time(e.at)}` : REASON[e.reason]}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto bg-muted/30">
            {picked && (
              <div key={picked.id ?? 'current'} className="mx-auto max-w-[44rem] px-6 py-8 sm:px-10">
                {picked.doc ? <ReadOnlyDoc content={picked.doc} /> : picked.notebook ? <NotebookPreview nb={picked.notebook} /> : null}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 border-t px-5 py-3">
          <History className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {picked?.current ? 'Đây là nội dung đang có. Chọn một bản cũ bên trái để xem và khôi phục.' : 'Khôi phục sẽ thay nội dung hiện tại — bản hiện tại được giữ lại trong lịch sử.'}
          </p>
          <Button onClick={restore} disabled={!picked || picked.current || busy}>
            {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />} Khôi phục bản này
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function NotebookPreview({ nb }: { nb: NotebookData }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
      {nb.sheets.map((s, i) => (
        <figure key={s.id} className="space-y-1.5">
          <div className="overflow-hidden rounded-md shadow-sm ring-1 ring-black/5">
            <SheetThumb sheet={s} paper={s.paper ?? nb.paper} pdfId={nb.pdfId} width={180} />
          </div>
          <figcaption className="text-center text-xs text-muted-foreground">Trang {i + 1}</figcaption>
        </figure>
      ))}
    </div>
  )
}
