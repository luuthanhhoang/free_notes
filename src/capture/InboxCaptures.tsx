import { useEffect, useMemo, useState } from 'react'
import { SpaceIcon } from '@/components/concepts'
import { AudioLines, CheckSquare, Copy, FileText, Image as ImageIcon, Layers, Link2, Loader2, Play, StickyNote, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type PageMeta } from '@/db'
import { openPage, pageTitle, relativeTime, toast, usePages } from '@/lib/app'
import { removeItem } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { PageIcon } from '@/components/shell'
import { useSubjects } from '@/subjects/store'
import type { Subject } from '@/subjects/model'
import { capturedLabel, captureText, captureTitle, cardDraft, hostOf, type Capture } from './logic'
import {
  captureBlob,
  captureToCard,
  captureToTaskItem,
  dropCapture,
  insertIntoPage,
  insertIntoSubject,
  patchCapture,
  restoreCapture,
  retryPendingOcr,
  runOcr,
  useCaptures,
} from './store'

/* Hộp thư chung — phần "Ghi nhanh": mọi thứ chụp/gõ/chia sẻ/ghi âm nằm đây chờ xử lý.
 * Hiện ở đầu khung Hộp thư của Việc cần làm (src/planner/TasksPage.tsx), trên các việc chưa xếp. */

export function useCaptureCount() {
  return useLiveQuery(async () => (await db.items.where('kind').equals('capture').toArray()).filter((r) => !r.deleted).length, []) ?? 0
}

export default function InboxCaptures({ hasTasks }: { hasTasks: boolean }) {
  const captures = useCaptures()
  const subjects = useSubjects()
  const pages = usePages()
  const [picker, setPicker] = useState<Capture | null>(null)
  const [carding, setCarding] = useState<Capture | null>(null)
  const folderTitle = useMemo(() => new Map((pages ?? []).map((p) => [p.id, pageTitle(p)])), [pages])

  // Ảnh chưa đọc xong chữ (đóng app giữa chừng, mất mạng) → thử lại khi mở Hộp thư
  useEffect(() => {
    void retryPendingOcr()
  }, [])

  if (!captures?.length) return null

  return (
    <section className="planner-in mb-6" aria-label="Ghi nhanh chờ xử lý">
      {hasTasks && (
        <h3 className="mb-1 flex min-h-7 items-center gap-2 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Ghi nhanh <span className="font-normal">{captures.length}</span>
        </h3>
      )}
      <ul className="-mx-1 space-y-1">
        {captures.map((c) => (
          <CaptureRow
            key={c.id}
            c={c}
            subjects={subjects ?? []}
            folderTitle={folderTitle}
            onPickPage={() => setPicker(c)}
            onCard={() => setCarding(c)}
          />
        ))}
      </ul>
      {hasTasks && <h3 className="mt-5 mb-1 flex min-h-7 items-center px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Việc chưa xếp</h3>}
      <PagePicker c={picker} pages={pages ?? []} onClose={() => setPicker(null)} />
      {carding && <CardDialog c={carding} subjects={subjects ?? []} folderTitle={folderTitle} onClose={() => setCarding(null)} />}
    </section>
  )
}

const ICONS = { note: StickyNote, link: Link2, image: ImageIcon, audio: AudioLines } as const

function useBlobUrl(fileId?: string) {
  const blob = useLiveQuery(async () => (fileId ? ((await db.files.get(fileId))?.blob ?? null) : null), [fileId])
  const [url, setUrl] = useState<string | null>(null)
  // Mục đồng bộ từ máy khác: tải ảnh về (lưu vào bảng files → liveQuery tự cập nhật)
  useEffect(() => {
    if (fileId && blob === null) void captureBlob(fileId)
  }, [fileId, blob])
  useEffect(() => {
    if (!blob) return setUrl(null)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

function CaptureRow({
  c,
  subjects,
  folderTitle,
  onPickPage,
  onCard,
}: {
  c: Capture
  subjects: Subject[]
  folderTitle: Map<string, string>
  onPickPage: () => void
  onCard: () => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const thumb = useBlobUrl(c.type === 'image' ? c.fileId : undefined)
  const Icon = ICONS[c.type]
  const title = captureTitle(c)
  const sub =
    c.type === 'link' && c.url
      ? hostOf(c.url)
      : c.type === 'image'
        ? c.ocrState === 'pending'
          ? 'Đang đọc chữ trong ảnh…'
          : c.ocr
            ? c.ocr.replace(/\s+/g, ' ').slice(0, 120)
            : c.ocrState === 'failed'
              ? 'Không đọc được chữ'
              : 'Ảnh'
        : c.type === 'audio'
          ? ''
          : c.text.split('\n').slice(1).join(' ').trim()

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      console.error(e)
      toast(e instanceof Error && e.message ? e.message : 'Chưa xử lý được mục này.')
    } finally {
      setBusy(false)
    }
  }

  const toTask = () =>
    run(async () => {
      const id = await captureToTaskItem(c)
      toast(`“${title}” → việc trong Hộp thư.`, {
        label: 'Hoàn tác',
        run: () => void removeItem(id).then(() => restoreCapture(c)),
      })
    })
  const toSubject = (s: Subject) =>
    run(async () => {
      const pageId = await insertIntoSubject(c, s.folderId)
      toast(`Đã chèn vào trang Ghi nhanh của ${folderTitle.get(s.folderId) ?? 'không gian'}.`, { label: 'Mở trang', run: () => openPage(pageId) })
    })
  const remove = () =>
    run(async () => {
      await dropCapture(c.id)
      toast('Đã xoá khỏi Hộp thư.', { label: 'Hoàn tác', run: () => void restoreCapture(c) })
    })
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(captureText(c))
      toast('Đã chép chữ.')
    })

  const chip =
    'inline-flex h-7 shrink-0 items-center gap-1 rounded-full border bg-background px-2.5 text-xs text-muted-foreground transition-colors hover:border-ink/40 hover:bg-ink-soft hover:text-ink disabled:opacity-50 [&_svg]:size-3'

  return (
    <li className={cn('group rounded-xl px-1 transition-colors', open && 'bg-muted/40')} data-capture={c.id}>
      <div className="flex min-h-11 items-start gap-3 px-2 pt-2">
        {thumb ? (
          <button onClick={() => setOpen((o) => !o)} className="size-11 shrink-0 overflow-hidden rounded-lg border bg-muted" aria-label="Xem ảnh">
            <img src={thumb} alt="" className="size-full object-cover" />
          </button>
        ) : c.type === 'audio' && c.memoId ? (
          <button
            onClick={() => void import('@/audio/player').then((m) => m.playMemo(c.memoId!))}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-soft text-ink"
            aria-label="Nghe bản ghi"
          >
            <Play className="size-3.5" />
          </button>
        ) : (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <Icon className="size-4" />
          </span>
        )}
        <button onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className="block truncate text-[15px] leading-6">{title}</span>
          {sub && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {c.type === 'image' && c.ocrState === 'pending' && <Loader2 className="size-3 animate-spin" />}
              <span className="truncate">{sub}</span>
            </span>
          )}
        </button>
        <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums" title={new Date(c.createdAt).toLocaleString('vi-VN')}>
          {capturedLabel(c.createdAt)}
        </span>
      </div>

      {open && <Detail c={c} thumb={thumb} />}

      <div className="thin-scroll mt-1 flex gap-1.5 overflow-x-auto pr-2 pb-2 pl-13">
        <button className={chip} disabled={busy} onClick={toTask}>
          <CheckSquare /> Thành việc
        </button>
        <button className={chip} disabled={busy} onClick={onPickPage}>
          <FileText /> Chèn vào trang…
        </button>
        {subjects.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className={chip} disabled={busy}>
                <SpaceIcon /> Vào không gian…
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              {subjects.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => toSubject(s)}>
                  <span className="size-2 rounded-full" style={{ background: s.color }} /> {folderTitle.get(s.folderId) || 'Không gian'}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {c.type !== 'audio' && (
          <button className={chip} disabled={busy || c.ocrState === 'pending'} onClick={onCard}>
            <Layers /> Tạo thẻ
          </button>
        )}
        {(c.ocr || c.type === 'link') && (
          <button className={chip} disabled={busy} onClick={copy}>
            <Copy /> Chép chữ
          </button>
        )}
        <button className={cn(chip, 'hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive')} disabled={busy} onClick={remove} aria-label="Xoá">
          <Trash2 /> Xoá
        </button>
      </div>
    </li>
  )
}

/** Mở rộng: sửa chữ / chữ nhận dạng trước khi chèn */
function Detail({ c, thumb }: { c: Capture; thumb: string | null }) {
  const [text, setText] = useState(c.text)
  const [ocr, setOcr] = useState(c.ocr ?? '')
  useEffect(() => setOcr(c.ocr ?? ''), [c.ocr])
  const field = 'field-sizing-content block max-h-60 min-h-9 w-full min-w-0 resize-none break-words rounded-lg border bg-background px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/30'
  return (
    <div className="min-w-0 space-y-2 px-2 pt-2 pl-13">
      {thumb && <img src={thumb} alt="" className="max-h-72 w-auto max-w-full rounded-lg border object-contain" />}
      {c.url && (
        <a href={c.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-ink underline-offset-4 hover:underline">
          {c.url}
        </a>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== c.text && void patchCapture(c.id, { text })}
        placeholder={c.type === 'image' ? 'Chú thích ảnh' : 'Nội dung'}
        aria-label="Nội dung"
        className={field}
      />
      {c.type === 'image' && (
        <>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            Chữ trong ảnh
            {c.ocrState !== 'pending' && (
              <button
                onClick={() => void patchCapture(c.id, { ocrState: 'pending' }).then(() => runOcr(c.id))}
                className="rounded px-1.5 py-0.5 hover:bg-accent hover:text-foreground"
              >
                Đọc lại
              </button>
            )}
          </div>
          <textarea
            value={ocr}
            onChange={(e) => setOcr(e.target.value)}
            onBlur={() => ocr !== (c.ocr ?? '') && void patchCapture(c.id, { ocr, ocrState: 'done' })}
            placeholder={c.ocrState === 'pending' ? 'Đang đọc chữ…' : 'Không có chữ'}
            aria-label="Chữ trong ảnh"
            className={cn(field, 'font-mono text-[13px]')}
          />
        </>
      )}
    </div>
  )
}

/** Chọn trang văn bản để chèn vào */
function PagePicker({ c, pages, onClose }: { c: Capture | null; pages: PageMeta[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const docs = useMemo(() => {
    const n = q.trim().toLowerCase()
    return pages
      .filter((p) => p.kind === 'doc' && !p.trashed && !p.deleted && (!n || pageTitle(p).toLowerCase().includes(n)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 40)
  }, [pages, q])
  const pick = async (p: PageMeta) => {
    if (!c) return
    onClose()
    try {
      await insertIntoPage(c, p.id)
      toast(`Đã chèn vào “${pageTitle(p)}”.`, { label: 'Mở trang', run: () => openPage(p.id) })
    } catch (e) {
      console.error(e)
      toast('Chưa chèn được, thử lại nhé.')
    }
  }
  return (
    <Dialog open={!!c} onOpenChange={(o) => !o && (onClose(), setQ(''))}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="sr-only">
          <DialogTitle>Chèn vào trang</DialogTitle>
          <DialogDescription>Chọn trang văn bản để thêm mục này vào cuối trang</DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="Chèn vào trang nào?" />
          <CommandList className="thin-scroll max-h-[min(55vh,24rem)]">
            <CommandEmpty>Không có trang văn bản nào khớp.</CommandEmpty>
            {docs.map((p) => (
              <CommandItem key={p.id} value={p.id} onSelect={() => void pick(p)} className="py-2">
                <PageIcon meta={p} size={16} />
                <span className="min-w-0 flex-1 truncate">{pageTitle(p)}</span>
                <CommandShortcut className="tracking-normal">{relativeTime(p.updatedAt)}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CardDialog({ c, subjects, folderTitle, onClose }: { c: Capture; subjects: Subject[]; folderTitle: Map<string, string>; onClose: () => void }) {
  const init = useMemo(() => cardDraft(c), [c])
  const [front, setFront] = useState(init.front)
  const [back, setBack] = useState(init.back)
  const [folder, setFolder] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!front.trim()) return
    setBusy(true)
    try {
      const pageId = await captureToCard(c, { front, back }, folder)
      onClose()
      toast('Đã tạo thẻ — sẽ có trong Ôn tập.', { label: 'Mở trang', run: () => openPage(pageId) })
    } catch (e) {
      console.error(e)
      toast('Chưa tạo được thẻ.')
      setBusy(false)
    }
  }
  const field = 'field-sizing-content block max-h-48 min-h-10 w-full min-w-0 resize-none break-words rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/30'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="min-w-0 sm:max-w-md [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Tạo thẻ ghi nhớ</DialogTitle>
          <DialogDescription>Thẻ vào lịch Ôn tập ngay. Gõ {'{{c1::…}}'} ở mặt trước để làm thẻ điền chỗ trống.</DialogDescription>
        </DialogHeader>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground">
          Mặt trước
          <textarea autoFocus value={front} onChange={(e) => setFront(e.target.value)} className={field} />
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground">
          Mặt sau
          <textarea value={back} onChange={(e) => setBack(e.target.value)} className={field} />
        </label>
        {subjects.length > 0 && (
          <div className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground">
            Lưu vào
            <div className="flex flex-wrap gap-1.5">
              {[{ id: null as string | null, name: 'Thẻ ghi nhanh', color: '' }, ...subjects.map((s) => ({ id: s.folderId, name: folderTitle.get(s.folderId) || 'Không gian', color: s.color }))].map((o) => (
                <button
                  key={o.id ?? 'root'}
                  onClick={() => setFolder(o.id)}
                  className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-normal', folder === o.id ? 'border-ink bg-ink-soft text-ink' : 'text-foreground hover:bg-accent')}
                >
                  {o.color && <span className="size-2 rounded-full" style={{ background: o.color }} />}
                  {o.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={() => void save()} disabled={busy || !front.trim()}>
            Tạo thẻ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
