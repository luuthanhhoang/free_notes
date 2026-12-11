import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownAZ,
  Clock,
  Copy,
  FilePlus2,
  FileUp,
  FolderClosed,
  FolderInput,
  FolderPlus,
  ArrowUpRight,
  Pencil,
  Share2,
  LayoutTemplate,
  MoreHorizontal,
  NotebookPen,
  Star,
  Trash2,
} from 'lucide-react'
import { db, duplicatePage, type PageMeta } from '@/db'
import { openPage, pageTitle, readLocal, relativeTime, toast, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { SheetThumb } from '@/ink/PagesPanel'
import { useLiveQuery } from 'dexie-react-hooks'
import { subjectIdFor } from '@/subjects/model'
import { goSubject, useSubjects } from '@/subjects/store'
import { useMakeSpace } from '@/subjects/MakeSpace'
import { ItemDialogs, menuKeys, toggleFavorite, trashWithUndo, type ItemDialog } from './ItemActions'
import { SpaceIcon, SPACE_IS_LABEL } from './concepts'
import { canShare } from './SharePopover'
import { PAGE_MIME } from '@/subjects/move'
import { LinkMenuItems } from '@/links/LinkMenu'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmojiPicker } from './EmojiPicker'
import { PageIcon, useShell } from './shell'
import { newPage, newPdf } from './Sidebar'
import { Topbar } from './Topbar'

const DeckPanel = lazy(() => import('@/links/DeckPanel'))

type Sort = 'updated' | 'title' | 'manual'
const CARD_W = 168

/** Thư mục: lưới thẻ có xem trước, giống thư viện sổ của GoodNotes */
export default function FolderView({ meta }: { meta: PageMeta }) {
  const pages = usePages()
  const { openTemplates } = useShell()
  const [sort, setSort] = useState<Sort>(() => readLocal('fn:folder-sort', { v: 'updated' as Sort }).v)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const dragId = useRef<string | null>(null)

  const kids = useMemo(() => {
    const list = (pages ?? []).filter((p) => p.parentId === meta.id && !p.trashed && !p.deleted)
    const byKind = (p: PageMeta) => (p.kind === 'folder' ? 0 : 1) // thư mục con luôn đứng đầu
    return list.sort((a, b) =>
      byKind(a) - byKind(b) ||
      (sort === 'title'
        ? pageTitle(a).localeCompare(pageTitle(b), 'vi')
        : sort === 'manual'
          ? a.order - b.order
          : b.updatedAt - a.updatedAt),
    )
  }, [pages, meta.id, sort])

  const subjects = useSubjects()
  const spaceColors = useMemo(() => new Map((subjects ?? []).map((x) => [x.folderId, x.color])), [subjects])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of pages ?? []) if (p.parentId && !p.trashed && !p.deleted) m.set(p.parentId, (m.get(p.parentId) ?? 0) + 1)
    return m
  }, [pages])

  const changeSort = (v: Sort) => {
    setSort(v)
    writeLocal('fn:folder-sort', { v })
  }

  // Thả một thẻ vào thẻ thư mục khác → chuyển vào thư mục đó
  // thư mục con cùng cấp: đích cho “Chuyển vào thư mục” trong menu thẻ (thay kéo thả bằng bàn phím)
  const folders = useMemo(() => kids.filter((p) => p.kind === 'folder'), [kids])
  const moveInto = async (id: string, folderId: string) => {
    if (id === folderId) return
    await db.pages.update(id, { parentId: folderId, order: Date.now() })
    const f = pages?.find((p) => p.id === folderId)
    toast(`Đã chuyển vào “${pageTitle(f)}”.`, { label: 'Hoàn tác', run: () => db.pages.update(id, { parentId: meta.id }) })
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <Topbar meta={meta} />
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-6 pt-8 pb-24 sm:px-10 lg:pt-14">
          <FolderHeader meta={meta} count={kids.length} />

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => newPage('doc', meta.id)}>
              <FilePlus2 /> Trang mới
            </Button>
            <Button size="sm" variant="outline" onClick={() => newPage('notebook', meta.id)}>
              <NotebookPen /> Sổ viết tay
            </Button>
            <Button size="sm" variant="outline" onClick={() => newPage('folder', meta.id)}>
              <FolderPlus /> Thư mục con
            </Button>
            <Button size="sm" variant="outline" onClick={() => openTemplates(meta.id)}>
              <LayoutTemplate /> Từ mẫu
            </Button>
            <Button size="sm" variant="ghost" onClick={() => newPdf(meta.id)}>
              <FileUp /> Nhập tệp
            </Button>
            <SubjectButton folderId={meta.id} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground">
                  {sort === 'title' ? <ArrowDownAZ /> : <Clock />}
                  {sort === 'title' ? 'Theo tên' : sort === 'manual' ? 'Thứ tự tự xếp' : 'Sửa gần đây'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuRadioGroup value={sort} onValueChange={(v) => changeSort(v as Sort)}>
                  <DropdownMenuRadioItem value="updated">Sửa gần đây</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="title">Theo tên</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="manual">Thứ tự tự xếp (thanh bên)</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <Suspense fallback={<div className="mt-6 h-[7.5rem] rounded-2xl border bg-card/60" />}>
            <DeckPanel place={meta} className="mt-6" />
          </Suspense>

          {pages && kids.length === 0 ? (
            <div className="mt-10 grid place-items-center rounded-2xl border-2 border-dashed px-6 py-16 text-center">
              <FolderClosed className="size-10 text-muted-foreground/50" strokeWidth={1.4} />
              <p className="mt-3 font-medium">Thư mục còn trống</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Tạo trang, sổ viết tay hoặc chọn một mẫu ở trên. Có thể kéo trang ở thanh bên thả vào thư mục này.
              </p>
            </div>
          ) : (
            <div className="mt-8 grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_W + 32}px, 1fr))` }}>
              {kids.map((p) => (
                <Card
                  key={p.id}
                  meta={p}
                  childCount={counts.get(p.id) ?? 0}
                  spaceColor={spaceColors.get(p.id)}
                  folders={folders}
                  onMoveInto={moveInto}
                  dropTarget={dropOn === p.id}
                  onDragStart={() => (dragId.current = p.id)}
                  onDragEnd={() => {
                    dragId.current = null
                    setDropOn(null)
                  }}
                  onDragOver={p.kind === 'folder' ? () => dragId.current && dragId.current !== p.id && setDropOn(p.id) : undefined}
                  onDragLeave={() => setDropOn((d) => (d === p.id ? null : d))}
                  onDrop={(link) => {
                    const id = dragId.current
                    setDropOn(null)
                    if (!id || p.kind !== 'folder') return
                    if (link) void import('@/links/store').then((m) => m.linkDeck(p.id, id))
                    else moveInto(id, p.id)
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Thư mục là không gian → vào trang không gian; chưa là → biến thành không gian (thư mục con: hỏi trước) */
function SubjectButton({ folderId }: { folderId: string }) {
  const rec = useLiveQuery(() => db.items.get(subjectIdFor(folderId)), [folderId])
  const isSubject = !!rec && !rec.deleted
  const { makeSpace, dialog } = useMakeSpace()
  return (
    <>
      <Button
        size="sm"
        variant={isSubject ? 'secondary' : 'ghost'}
        title={isSubject ? undefined : SPACE_IS_LABEL}
        onClick={() => (isSubject ? goSubject(folderId) : void makeSpace(folderId))}
      >
        {isSubject ? <span className="size-2 rounded-full" style={{ background: rec.data.color as string }} /> : <SpaceIcon />}
        {isSubject ? 'Trang không gian' : 'Biến thành không gian'}
      </Button>
      {dialog}
    </>
  )
}

/* ---------- Tên + biểu tượng thư mục ---------- */

function FolderHeader({ meta, count }: { meta: PageMeta; count: number }) {
  const [title, setTitle] = useState(meta.title)
  const timer = useRef<number | undefined>(undefined)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => setTitle(meta.title), [meta.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!meta.title && Date.now() - meta.createdAt < 3000) ref.current?.focus()
  }, [meta.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (v: string) => {
    setTitle(v)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => db.pages.update(meta.id, { title: v, updatedAt: Date.now() }), 250)
  }
  return (
    <header className="flex items-center gap-3">
      <Popover>
        <PopoverTrigger asChild>
          <button
            className="grid size-14 shrink-0 place-items-center rounded-2xl bg-muted/70 text-[2rem] leading-none transition-colors hover:bg-accent"
            aria-label="Đổi biểu tượng thư mục"
          >
            {meta.icon || <FolderClosed className="size-7 text-muted-foreground" strokeWidth={1.5} />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <EmojiPicker value={meta.icon} onChange={(icon) => db.pages.update(meta.id, { icon })} />
        </PopoverContent>
      </Popover>
      <div className="min-w-0 flex-1">
        <input
          ref={ref}
          value={title}
          onChange={(e) => save(e.target.value)}
          placeholder="Thư mục chưa đặt tên"
          aria-label="Tên thư mục"
          className="w-full bg-transparent font-heading text-3xl font-semibold tracking-tight outline-none placeholder:text-foreground/25"
        />
        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
          {count ? `${count} mục` : 'Chưa có gì'}, sửa {relativeTime(meta.updatedAt)}
        </p>
      </div>
    </header>
  )
}

/* ---------- Thẻ trong thư mục ---------- */

const Card = memo(function Card({
  meta,
  childCount,
  spaceColor,
  folders,
  onMoveInto,
  dropTarget,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  meta: PageMeta
  childCount: number
  /** thư mục này cũng là không gian (cùng một thư mục, không phải bản sao) */
  spaceColor?: string
  folders: PageMeta[]
  onMoveInto: (id: string, folderId: string) => void
  dropTarget: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDragOver?: () => void
  onDragLeave: () => void
  /** link: đang giữ ⌥/Alt → liên kết thay vì chuyển */
  onDrop: (link: boolean) => void
}) {
  const kindLabel = meta.kind === 'notebook' ? 'Sổ viết tay' : meta.kind === 'folder' ? `${childCount} mục` : 'Trang'
  return (
    <div
      className="group/card relative"
      // chuột phải / Shift+F10 / phím Menu trên thẻ → menu "…" của thẻ
      onContextMenu={menuKeys.onContextMenu}
      onKeyDown={menuKeys.onKeyDown}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'linkMove'
        e.dataTransfer.setData('text/plain', meta.id)
        e.dataTransfer.setData(PAGE_MIME, meta.id)
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        if (!onDragOver) return
        e.preventDefault()
        e.dataTransfer.dropEffect = e.altKey ? 'link' : 'move'
        onDragOver()
      }}
      onDragLeave={onDragLeave}
      onDrop={(e) => {
        e.preventDefault()
        onDrop(e.altKey)
      }}
    >
      <button
        onClick={() => openPage(meta.id)}
        className="block w-full text-left outline-none"
        aria-label={`Mở ${pageTitle(meta)}`}
      >
        {/* Khung kiểu “Mẫu ghi chú”: nền nhạt, tờ giấy nhô lên khi rê chuột, đáy mờ dần */}
        <div
          className={cn(
            'relative aspect-[4/3] overflow-hidden rounded-xl border bg-muted/60 transition-[border-color,box-shadow] duration-200 group-hover/card:border-foreground/15 group-hover/card:shadow-pop group-focus-within/card:ring-2 group-focus-within/card:ring-ring',
            dropTarget && 'ring-2 ring-ink',
          )}
        >
          {meta.kind === 'folder' ? (
            <div className="absolute inset-x-[22%] top-[10%] bottom-[6%] transition-transform duration-300 ease-out group-hover/card:-translate-y-1">
              <FolderArt meta={meta} count={childCount} />
            </div>
          ) : (
            <div className="absolute inset-x-[9%] top-[11%] -bottom-2 overflow-hidden rounded-t-[7px] bg-paper shadow-[0_1px_3px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.05)] transition-transform duration-300 ease-out group-hover/card:-translate-y-1">
              <Preview meta={meta} childCount={childCount} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-paper to-transparent" />
            </div>
          )}
        </div>
      </button>
      <div className="mt-2.5 flex items-start gap-1.5 px-0.5">
        <PageIcon meta={meta} size={15} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={pageTitle(meta)}>
            {pageTitle(meta)}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {spaceColor && (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground/70" title="Thư mục này cũng là một không gian: cùng một thư mục, không phải bản sao">
                <span className="size-2 rounded-[2px]" style={{ background: spaceColor }} /> Không gian ·
              </span>
            )}
            {meta.kind === 'folder' ? kindLabel : `${meta.kind === 'notebook' ? 'Sổ viết tay · ' : ''}Sửa ${relativeTime(meta.updatedAt)}`}
          </div>
        </div>
        <CardMenu meta={meta} isSpace={!!spaceColor} folders={folders.filter((f) => f.id !== meta.id)} onMoveInto={onMoveInto} />
      </div>
      {meta.favorite ? <Star className="absolute top-2 right-2 size-4 fill-amber-400 text-amber-400 drop-shadow" /> : null}
    </div>
  )
})

function CardMenu({ meta, isSpace, folders, onMoveInto }: { meta: PageMeta; isSpace: boolean; folders: PageMeta[]; onMoveInto: (id: string, folderId: string) => void }) {
  const [dialog, setDialog] = useState<ItemDialog>(null)
  const { makeSpace, dialog: spaceDialog } = useMakeSpace()
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          data-row-menu
          className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100 hover:bg-accent hover:text-foreground data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
          aria-label={`Thao tác với ${pageTitle(meta)}`}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={() => openPage(meta.id)}>
          <ArrowUpRight /> Mở
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setDialog('rename')}>
          <Pencil /> Đổi tên…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => toggleFavorite(meta)}>
          <Star /> {meta.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
        </DropdownMenuItem>
        {canShare && (
          <DropdownMenuItem onSelect={() => setDialog('share')}>
            <Share2 /> Chia sẻ…
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {folders.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FolderInput /> Chuyển đến
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              {folders.map((f) => (
                <DropdownMenuItem key={f.id} onSelect={() => onMoveInto(meta.id, f.id)}>
                  <PageIcon meta={f} size={15} /> <span className="truncate">{pageTitle(f)}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog('move')}>Thư mục khác…</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : (
          <DropdownMenuItem onSelect={() => setDialog('move')}>
            <FolderInput /> Chuyển đến…
          </DropdownMenuItem>
        )}
        <LinkMenuItems meta={meta} />
        {meta.kind === 'folder' &&
          (isSpace ? (
            <DropdownMenuItem onSelect={() => goSubject(meta.id)}>
              <SpaceIcon /> Mở trang không gian
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => void makeSpace(meta.id)}>
              <SpaceIcon /> Biến thành không gian…
            </DropdownMenuItem>
          ))}
        <DropdownMenuItem
          onSelect={async () => {
            const id = await duplicatePage(meta.id)
            if (id) toast('Đã tạo bản sao.', { label: 'Mở', run: () => openPage(id) })
          }}
        >
          <Copy /> Nhân bản
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void trashWithUndo(meta)}>
          <Trash2 /> Chuyển vào thùng rác
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <ItemDialogs meta={meta} open={dialog} onClose={() => setDialog(null)} />
    {spaceDialog}
    </>
  )
}

/* ---------- Xem trước: chỉ đọc nội dung khi thẻ lọt vào khung nhìn ---------- */

function useVisible<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setVisible(true)
        io.disconnect()
      }
    }, { rootMargin: '400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, visible] as const
}

export function Preview({ meta, childCount }: { meta: PageMeta; childCount: number }) {
  if (meta.kind === 'folder') return <FolderArt meta={meta} count={childCount} />
  return meta.kind === 'notebook' ? <NotebookPreview meta={meta} /> : <DocPreview meta={meta} />
}

function FolderArt({ meta, count }: { meta: PageMeta; count: number }) {
  return (
    <div className="relative size-full">
      <svg viewBox="0 0 120 160" className="absolute inset-x-0 bottom-0 w-full drop-shadow-[0_6px_10px_rgb(30_20_70/0.18)]" aria-hidden>
        {/* mặt sau bìa (có tai) */}
        <path d="M10 46a8 8 0 0 1 8-8h28c3 0 5 1 7 3l6 6h43a8 8 0 0 1 8 8v88a8 8 0 0 1-8 8H18a8 8 0 0 1-8-8z" fill="color-mix(in oklch, var(--ink) 62%, var(--paper))" />
        {/* giấy bên trong ló lên khi thư mục có nội dung */}
        {count > 1 && <rect x="24" y="36" width="74" height="60" rx="3" fill="var(--paper)" opacity=".85" transform="rotate(-5 60 66)" />}
        {count > 0 && <rect x="20" y="44" width="80" height="56" rx="3" fill="var(--paper)" />}
        {count > 0 && <path d="M30 56h44M30 64h56M30 72h36" stroke="#d6dbe7" strokeWidth="2.4" strokeLinecap="round" />}
        {/* mặt trước bìa */}
        <path d="M8 70a8 8 0 0 1 8-8h88a8 8 0 0 1 8 8v72a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="var(--ink)" />
        <path d="M16 63h88" stroke="white" strokeOpacity=".22" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {meta.icon && <span className="absolute bottom-[18%] left-1/2 -translate-x-1/2 text-3xl leading-none">{meta.icon}</span>}
    </div>
  )
}

function NotebookPreview({ meta }: { meta: PageMeta }) {
  const [ref, visible] = useVisible<HTMLDivElement>()
  const [data, setData] = useState<{ sheet: import('@/db').Sheet; paper?: import('@/db').Paper; pdfId?: string; n: number } | null>(null)
  useEffect(() => {
    if (!visible) return
    let alive = true
    db.contents.get(meta.id).then((c) => {
      const nb = c?.notebook
      if (!alive || !nb?.sheets.length) return
      const s = nb.sheets[0]
      setData({ sheet: s, paper: s.pdfPage ? undefined : (s.paper ?? nb.paper), pdfId: nb.pdfId, n: nb.sheets.length })
    })
    return () => {
      alive = false
    }
  }, [visible, meta.id, meta.updatedAt])
  return (
    <div ref={ref} className="size-full [&>div]:aspect-[794/1123] [&>div]:!h-auto [&>div]:!w-full">
      {data && <SheetThumb sheet={data.sheet} paper={data.paper} pdfId={data.pdfId} width={CARD_W} />}
      {data && data.n > 1 && (
        <span className="absolute right-2 bottom-2 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
          {data.n} trang
        </span>
      )}
    </div>
  )
}

/** Lấy tiêu đề và vài dòng chữ đầu tiên của trang văn bản */
function excerpt(node: { type?: string; text?: string; content?: unknown[] } | undefined, out: { lines: { h: boolean; text: string }[] }) {
  if (!node || out.lines.length >= 9) return
  if (node.type === 'heading' || node.type === 'paragraph' || node.type === 'taskItem' || node.type === 'listItem') {
    const text = collect(node).trim()
    if (text && node.type !== 'listItem') out.lines.push({ h: node.type === 'heading', text })
    if (node.type !== 'listItem' && node.type !== 'taskItem') return
  }
  for (const c of (node.content ?? []) as (typeof node)[]) excerpt(c, out)
}
function collect(node: { text?: string; content?: unknown[] }): string {
  return (node.text ?? '') + ((node.content ?? []) as { text?: string; content?: unknown[] }[]).map(collect).join('')
}

function DocPreview({ meta }: { meta: PageMeta }) {
  const [ref, visible] = useVisible<HTMLDivElement>()
  const [lines, setLines] = useState<{ h: boolean; text: string }[] | null>(null)
  useEffect(() => {
    if (!visible) return
    let alive = true
    db.contents.get(meta.id).then((c) => {
      const out = { lines: [] as { h: boolean; text: string }[] }
      excerpt(c?.doc as never, out)
      if (alive) setLines(out.lines)
    })
    return () => {
      alive = false
    }
  }, [visible, meta.id, meta.updatedAt])
  return (
    <div ref={ref} className="flex size-full flex-col gap-[5px] px-3 pt-3 text-zinc-700 *:shrink-0">
      {meta.icon && <span className="text-[17px] leading-none">{meta.icon}</span>}
      <div className="truncate font-heading text-[11.5px] leading-tight font-semibold text-zinc-900">{pageTitle(meta)}</div>
      <div className="space-y-[3px] text-[8.5px] leading-snug">
        {lines?.map((l, i) => (
          <p key={i} className={cn('line-clamp-2', l.h ? 'pt-0.5 font-semibold text-zinc-800' : 'text-zinc-500')}>
            {l.text}
          </p>
        ))}
        {lines && !lines.length && <p className="text-zinc-400">Trang trống</p>}
      </div>
    </div>
  )
}
