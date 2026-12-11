import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, BarChart3, ChevronRight, Download, FileUp, FolderInput, Layers, Link2, ListFilter, MoreHorizontal, Pencil, Play, Repeat2, Settings2, Share2, Star, Tag, Trash2, Unlink } from 'lucide-react'
import { ItemDialogs, menuKeys, toggleFavorite, trashWithUndo, type ItemDialog } from '@/components/ItemActions'
import { LINK_VS_MOVE, SpaceIcon } from '@/components/concepts'
import type { PageMeta } from '@/db'
import { navigate, openPage, pageTitle, toast } from '@/lib/app'
import { canGoBack, goBack, type Route } from '@/lib/router'
import { cn } from '@/lib/utils'
import { goSubject, useSubjects } from '@/subjects/store'
import type { DeckGraph } from '@/links/model'
import { unlinkDeck, useDeckGraph } from '@/links/store'
import { openLinkPicker } from '@/links/open'
import { SidebarToggle } from '@/components/Topbar'
import { PageIcon } from '@/components/shell'
import { canShare } from '@/components/SharePopover'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DEFAULT_LIMITS, ALL, CRAM_LABEL, buildQueue, countsOf, cramPick, inDeck as inDeckOf, type Counts as C, type CramFilter, type Item } from './model'
import { addBonus, limitsFor, parentMap, setSettings, useSettings } from './store'
import { Session, type CramOpts } from './Session'
import { Counts, useDeckName, useReviewData } from './ui'
import Stats, { Heatmap, useLogs, streakOf } from './Stats'
import { ImportDeckDialog } from './ImportDeck'
import { deckFromPage, deckToCsv } from './deckImport'

const Browse = lazy(() => import('./Browse'))

/* Trang Ôn tập: /review (bộ thẻ), /review/browse, /review/stats, /review/<bộ> (phiên ôn toàn màn hình) */

type ReviewRoute = Extract<Route, { name: 'review' }>

const exitSession = () => (canGoBack() ? goBack() : navigate('/review', { replace: true }))
export const studyDeck = (deck: string, cram?: CramOpts) =>
  navigate(`/review/${encodeURIComponent(deck)}${cram ? `?cram=${cram.filter}&n=${cram.limit}${cram.resched ? '&r=1' : ''}` : ''}`)

export default function ReviewPage({ route }: { route: ReviewRoute }) {
  if (route.deck) return <SessionScreen deck={route.deck} />
  const view = route.view ?? 'decks'
  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex shrink-0 items-center gap-2 text-sm font-medium whitespace-nowrap">
          <Layers className="size-4 text-ink" /> <span className="max-[420px]:sr-only">Ôn tập</span>
        </h1>
        <nav className="ml-auto inline-flex shrink-0 rounded-full bg-muted p-1 text-[13px]" aria-label="Mục Ôn tập">
          {(
            [
              ['decks', 'Bộ thẻ', '/review', Layers],
              ['browse', 'Duyệt thẻ', '/review/browse', ListFilter],
              ['stats', 'Thống kê', '/review/stats', BarChart3],
            ] as const
          ).map(([id, label, path, Icon]) => (
            <button
              key={id}
              onClick={() => navigate(path, { replace: true })}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium whitespace-nowrap text-muted-foreground sm:px-3 transition-colors hover:text-foreground',
                view === id && 'bg-background text-foreground shadow-card',
              )}
              aria-current={view === id ? 'page' : undefined}
            >
              <Icon className="size-3.5 max-sm:hidden" />
              {label}
            </button>
          ))}
        </nav>
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto focus-visible:outline-none" tabIndex={0} role="region" aria-label="Nội dung ôn tập">
        <Suspense fallback={null}>{view === 'browse' ? <Browse /> : view === 'stats' ? <Stats /> : <Overview />}</Suspense>
      </div>
    </div>
  )
}

function SessionScreen({ deck }: { deck: string }) {
  const q = new URLSearchParams(location.search)
  const cf = q.get('cram') as CramFilter | null
  const cram: CramOpts | undefined = cf && cf in CRAM_LABEL ? { filter: cf, limit: Math.min(500, Number(q.get('n')) || 50), resched: q.get('r') === '1' } : undefined
  const [round, setRound] = useState(0)
  return (
    <div className="fixed inset-0 z-50 bg-background">
      <Session
        key={round + (cram ? `${cram.filter}${cram.limit}` : '')}
        deck={deck}
        cram={cram}
        onExit={exitSession}
        onMore={(what) => {
          if (what === 'new') {
            addBonus(deck, 10)
            setRound((r) => r + 1)
          } else navigate(`/review/${encodeURIComponent(deck)}?cram=lapses&n=50`, { replace: true })
        }}
      />
    </div>
  )
}

/* ---------- Tổng quan bộ thẻ ---------- */

interface DeckNode {
  id: string
  meta: PageMeta
  children: DeckNode[]
  /** số thẻ (lượt ôn) trong bộ và các bộ con */
  total: number
  counts: C
  /** hiện ở đây nhờ liên kết từ nút cha (`via`) — trang thật nằm chỗ khác */
  via?: string
  /** những nơi liên kết tới bộ này ("Dùng trong") */
  usedIn: string[]
}

function useDeckTree(items: Item[] | null, pages: PageMeta[] | undefined, graph: DeckGraph | undefined, limits: ReturnType<typeof limitsFor>, now: number) {
  return useMemo(() => {
    if (!items || !pages || !graph) return null
    const byId = new Map(pages.map((p) => [p.id, p]))
    const parentOf = parentMap(pages)
    const live = (id: string) => {
      const p = byId.get(id)
      return !!p && !p.trashed && !p.deleted
    }
    const valid = items.filter((it) => live(it.pageId))
    // tổng theo đồ thị (cây + liên kết): mỗi thẻ cộng một lần vào mỗi nơi chứa nó — kể cả thư mục chỉ có bộ liên kết
    const ups = new Map<string, string[]>()
    const ancestors = (pageId: string) => {
      const hit = ups.get(pageId)
      if (hit) return hit
      const seen = new Set<string>([pageId])
      const queue = [pageId]
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i]
        const p = parentOf(cur)
        for (const u of p ? [p, ...graph.usedIn(cur)] : graph.usedIn(cur)) if (!seen.has(u) && byId.has(u)) seen.add(u), queue.push(u)
      }
      ups.set(pageId, queue)
      return queue
    }
    const totals = new Map<string, number>()
    for (const it of valid) for (const id of ancestors(it.pageId)) totals.set(id, (totals.get(id) ?? 0) + 1)
    const make = (id: string, trail: Set<string>, via?: string): DeckNode => {
      const next = new Set(trail).add(id)
      const own = pages.filter((p) => p.parentId === id && totals.has(p.id) && live(p.id)).sort((a, b) => a.order - b.order)
      // bộ liên kết vào đây: hiện như bộ con (có dấu liên kết), không mở tiếp để khỏi lặp vô hạn
      const linked = via ? [] : graph.linked(id).filter((to) => totals.has(to) && !next.has(to) && byId.get(to)?.parentId !== id)
      const children = [...own.map((p) => make(p.id, next)), ...linked.map((to) => make(to, next, id))]
      return { id, meta: byId.get(id)!, children: via ? [] : children, total: totals.get(id) ?? 0, counts: countsOf(buildQueue(valid, { now, deck: id, parentOf, graph, limits })), via, usedIn: graph.usedIn(id) }
    }
    const roots = pages
      .filter((p) => (!p.parentId || !byId.has(p.parentId)) && totals.has(p.id))
      .sort((a, b) => a.order - b.order)
      .map((p) => make(p.id, new Set()))
    const all = countsOf(buildQueue(valid, { now, deck: ALL, parentOf, limits }))
    const tagCount = new Map<string, number>()
    for (const it of valid) for (const t of it.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1)
    const tags = [...tagCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([t, n]) => ({ tag: t, total: n, counts: countsOf(buildQueue(valid, { now, deck: '#' + t, parentOf, limits })) }))
    return { roots, all, tags, valid }
  }, [items, pages, graph, limits, now])
}

function Overview() {
  const { items, pages } = useReviewData()
  // bộ thẻ là thư mục môn → chấm màu môn
  const subjects = useSubjects()
  const colors = useMemo(() => new Map((subjects ?? []).map((s) => [s.folderId, s.color])), [subjects])
  const settings = useSettings()
  const now = useMemo(() => Date.now(), [items]) // eslint-disable-line react-hooks/exhaustive-deps
  const limits = useMemo(() => limitsFor(settings, now), [settings, now])
  const graph = useDeckGraph(pages)
  const tree = useDeckTree(items, pages, graph, limits, now)
  const [options, setOptions] = useState<string | null>(null)
  const [cramFor, setCramFor] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const { logs } = useLogs(1)
  const importDialog = importing && <ImportDeckDialog onClose={() => setImporting(false)} />

  if (!tree) return <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-8"><div className="h-48 animate-pulse rounded-2xl bg-muted/60" /></div>
  if (!tree.valid.length)
    return (
      <>
        <EmptyDecks onImport={() => setImporting(true)} />
        {importDialog}
      </>
    )

  const due = tree.all.fresh + tree.all.learning + tree.all.review
  const today = logs.filter((l) => l.t >= startOfToday())
  const streak = streakOf(logs)

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 pb-24 sm:px-8">
      <section className="focus-rise grid gap-6 rounded-2xl border bg-card p-6 shadow-card sm:grid-cols-[1fr_auto] sm:p-8">
        <div className="min-w-0">
          <div className="eyebrow">Hôm nay</div>
          <h2 className="mt-2 font-heading text-3xl leading-tight font-semibold sm:text-4xl">{due ? `${due} thẻ đang chờ bạn` : today.length ? 'Đã ôn xong hôm nay' : 'Chưa có thẻ cần ôn'}</h2>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <Legend n={tree.all.fresh} label="mới" cls="text-ink" />
            <Legend n={tree.all.learning} label="đang học" cls="text-amber-700 dark:text-amber-400" />
            <Legend n={tree.all.review} label="đến hạn" cls="text-emerald-700 dark:text-emerald-400" />
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button size="lg" className="h-11 rounded-xl px-5" onClick={() => studyDeck(ALL)} disabled={!due}>
              <Play className="fill-current" /> {due ? 'Bắt đầu ôn' : 'Không còn thẻ'}
            </Button>
            <Button size="lg" variant="outline" className="h-11 rounded-xl" onClick={() => setCramFor(ALL)}>
              <Repeat2 /> Ôn ngoài lịch
            </Button>
            <Button size="lg" variant="ghost" className="h-11 rounded-xl" onClick={() => setOptions(ALL)}>
              <Settings2 /> Tuỳ chọn
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 border-t pt-5 sm:w-64 sm:grid-cols-1 sm:gap-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
          <Mini n={today.length} label="lượt ôn hôm nay" />
          <Mini n={streak} label={streak === 1 ? 'ngày liên tiếp' : 'ngày liên tiếp'} />
          <Mini n={tree.valid.length} label="thẻ trong ghi chú" />
        </div>
      </section>

      <section className="mt-8">
        <div className="mb-2 flex items-end justify-between gap-3 px-1">
          <div>
            <h3 className="font-heading text-lg font-semibold">Bộ thẻ</h3>
            <p className="text-xs text-muted-foreground">Mỗi trang có thẻ là một bộ; trang con là bộ con. Bộ <Link2 className="inline size-3 align-[-1px]" /> liên kết được tính ở nhiều nơi nhưng chỉ ôn một lần.</p>
          </div>
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" onClick={() => setImporting(true)}>
              <FileUp /> Nhập bộ thẻ
            </Button>
            <div className="hidden items-center gap-3 pr-11 text-[11px] font-medium text-muted-foreground sm:flex">
              <span className="w-6 text-right">Mới</span>
              <span className="w-6 text-right">Học</span>
              <span className="w-6 text-right">Ôn</span>
            </div>
          </div>
        </div>
        <div className="overflow-hidden rounded-2xl border bg-card shadow-card">
          {tree.roots.map((n, i) => (
            <DeckRow key={n.id} node={n} depth={0} first={i === 0} onOptions={setOptions} onCram={setCramFor} colors={colors} pages={pages} />
          ))}
        </div>
      </section>

      {tree.tags.length > 0 && (
        <section className="mt-8">
          <div className="mb-2 px-1">
            <h3 className="font-heading text-lg font-semibold">Theo nhãn</h3>
            <p className="text-xs text-muted-foreground">Nhãn gán trong Sửa thẻ, #hashtag trong nội dung, loại từ của Sổ từ vựng.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {tree.tags.map((t) => {
              const n = t.counts.fresh + t.counts.learning + t.counts.review
              return (
                <div key={t.tag} className="group inline-flex items-center rounded-full border bg-card shadow-card">
                  <button onClick={() => studyDeck('#' + t.tag)} className="inline-flex h-8 items-center gap-1.5 rounded-l-full pr-2 pl-3 text-sm transition-colors hover:bg-accent">
                    <Tag className="size-3.5 text-muted-foreground" /> {t.tag}
                    <span className={cn('tabular-nums', n ? 'font-medium text-ink' : 'text-muted-foreground')}>{n || t.total}</span>
                  </button>
                  <button onClick={() => setCramFor('#' + t.tag)} className="grid h-8 w-8 place-items-center rounded-r-full border-l text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" aria-label={`Ôn ngoài lịch nhãn ${t.tag}`} title="Ôn ngoài lịch">
                    <Repeat2 className="size-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="mt-8 rounded-2xl border bg-card p-5 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium">Số lượt ôn mỗi ngày · 4 tháng gần đây</h3>
          <button onClick={() => navigate('/review/stats', { replace: true })} className="text-xs text-muted-foreground hover:text-foreground">
            Xem thống kê →
          </button>
        </div>
        <Heatmap logs={logs} weeks={18} />
      </section>

      <p className="mt-6 text-center text-xs text-muted-foreground max-sm:hidden">
        Mẹo: trong lúc ôn nhấn <Kbd>Space</Kbd> để lật, <Kbd>1</Kbd>–<Kbd>4</Kbd> để chấm, <Kbd>?</Kbd> để xem mọi phím tắt.
      </p>

      {options && <DeckOptions deck={options} onClose={() => setOptions(null)} />}
      {cramFor && <CramDialog deck={cramFor} items={tree.valid} pages={pages} onClose={() => setCramFor(null)} />}
      {importDialog}
    </div>
  )
}

const startOfToday = () => {
  const d = new Date()
  if (d.getHours() < 4) d.setDate(d.getDate() - 1)
  d.setHours(4, 0, 0, 0)
  return d.getTime()
}

function Legend({ n, label, cls }: { n: number; label: string; cls: string }) {
  return (
    <span>
      <b className={cn('font-semibold tabular-nums', n ? cls : 'text-muted-foreground')}>{n}</b> {label}
    </span>
  )
}
function Mini({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <div className="font-heading text-2xl font-semibold tabular-nums">{n}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

function DeckRow({ node, depth, first, onOptions, onCram, colors, pages }: { node: DeckNode; depth: number; first: boolean; onOptions: (id: string) => void; onCram: (id: string) => void; colors?: Map<string, string>; pages?: PageMeta[] }) {
  const color = colors?.get(node.id)
  const title = (id: string) => pageTitle(pages?.find((p) => p.id === id))
  const [open, setOpen] = useState(() => depth < 1)
  const [dialog, setDialog] = useState<ItemDialog>(null)
  const has = node.children.length > 0
  return (
    <>
      <div
        className={cn('group flex h-12 items-center gap-1 pr-2 transition-colors hover:bg-accent/60', !first && 'border-t')}
        style={{ paddingLeft: 8 + depth * 18 }}
        // chuột phải / Shift+F10 / phím Menu trên dòng → menu "…" của bộ thẻ
        onContextMenu={menuKeys.onContextMenu}
        onKeyDown={menuKeys.onKeyDown}
      >
        <button
          onClick={() => setOpen((o) => !o)}
          className={cn('grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent', !has && 'invisible')}
          aria-label={open ? 'Thu gọn' : 'Mở rộng'}
        >
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        </button>
        <button onClick={() => studyDeck(node.id)} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
          <PageIcon meta={node.meta} size={15} />
          <span className="truncate text-sm font-medium">{pageTitle(node.meta)}</span>
          {node.via && <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-label="liên kết" />}
          {color && <span className="size-2 shrink-0 rounded-full" style={{ background: color }} title="Không gian" />}
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{node.total}</span>
        </button>
        {!node.via && node.usedIn.length > 0 && (
          <span className="mr-2 hidden min-w-0 shrink items-center gap-1 truncate text-xs text-muted-foreground md:inline-flex" title="Bộ này được liên kết vào các nơi này">
            <Link2 className="size-3 shrink-0" /> Dùng trong:
            {node.usedIn.map((id, i) => (
              <span key={id} className="truncate">
                {i > 0 && <span aria-hidden> · </span>}
                <button onClick={() => (colors?.has(id) ? goSubject(id) : openPage(id))} className="hover:text-foreground hover:underline">
                  {title(id)}
                </button>
              </span>
            ))}
          </span>
        )}
        <Counts {...node.counts} className="shrink-0 max-sm:gap-2 max-sm:text-xs" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button data-row-menu className="ml-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" aria-label={`Thao tác với bộ thẻ ${pageTitle(node.meta)}`}>
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => studyDeck(node.id)}>
              <Play /> Ôn bộ này
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openPage(node.id)}>
              <ArrowUpRight /> Mở trang
            </DropdownMenuItem>
            {color && (
              <DropdownMenuItem onSelect={() => goSubject(node.id)}>
                <SpaceIcon /> Mở trang không gian
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => setDialog('rename')}>
              <Pencil /> Đổi tên…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toggleFavorite(node.meta)}>
              <Star /> {node.meta.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
            </DropdownMenuItem>
            {canShare && (
              <DropdownMenuItem onSelect={() => setDialog('share')}>
                <Share2 /> Chia sẻ…
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onCram(node.id)}>
              <Repeat2 /> Ôn ngoài lịch
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/review/browse?deck=${node.id}`, { replace: true })}>
              <ListFilter /> Duyệt thẻ
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onOptions(node.id)}>
              <Settings2 /> Giới hạn mỗi ngày
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportCsv(node.id, pageTitle(node.meta))}>
              <Download /> Xuất CSV
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setDialog('move')}>
              <FolderInput /> Chuyển đến…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void openLinkPicker('place', node.id)} title={LINK_VS_MOVE} className="items-start">
              <Link2 className="mt-0.5" />
              <span className="grid">
                Liên kết vào…
                <span className="text-xs text-muted-foreground">Vẫn ở chỗ cũ, ôn thêm ở nơi khác</span>
              </span>
            </DropdownMenuItem>
            {node.via && (
              <DropdownMenuItem onSelect={() => void unlinkDeck(node.via!, node.id)}>
                <Unlink /> Bỏ liên kết khỏi “{title(node.via)}”
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void trashWithUndo(node.meta)}>
              <Trash2 /> {node.via ? 'Chuyển bộ gốc vào thùng rác' : 'Chuyển vào thùng rác'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ItemDialogs meta={node.meta} open={dialog} onClose={() => setDialog(null)} />
      </div>
      {open && node.children.map((c) => <DeckRow key={(c.via ?? '') + c.id} node={c} depth={depth + 1} first={false} onOptions={onOptions} onCram={onCram} colors={colors} pages={pages} />)}
    </>
  )
}

async function exportCsv(pageId: string, title: string) {
  const cards = await deckFromPage(pageId)
  if (!cards.length) return toast('Trang này không có thẻ nào nằm trực tiếp trong trang (thẻ ở trang con xuất riêng).')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + deckToCsv(cards)], { type: 'text/csv;charset=utf-8' }))
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'bo-the'}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function EmptyDecks({ onImport }: { onImport: () => void }) {
  return (
    <div className="mx-auto max-w-lg px-6 py-20 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-2xl border bg-card shadow-card">
        <Layers className="size-5 text-ink" />
      </div>
      <h2 className="mt-4 font-heading text-2xl font-semibold">Chưa có thẻ ghi nhớ nào</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Trong một trang, gõ <Kbd>/</Kbd> rồi chọn <b className="font-medium text-foreground">Thẻ ghi nhớ</b>: dòng tiêu đề là câu hỏi, phần bên trong là câu trả lời. Viết{' '}
        <code className="rounded bg-muted px-1 text-[13px]">{'{{c1::đáp án}}'}</code> ở mặt trước để có thẻ điền chỗ trống.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <Button variant="outline" onClick={onImport}>
          <FileUp /> Nhập bộ thẻ
        </Button>
      </div>
    </div>
  )
}

/* ---------- Tuỳ chọn ---------- */

function NumberField({ label, hint, value, onChange }: { label: string; hint: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <input
        type="number"
        min={0}
        max={9999}
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.min(9999, Math.round(Number(e.target.value) || 0))))}
        className="h-9 w-24 rounded-lg border bg-background px-3 text-right text-sm tabular-nums outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
      />
    </label>
  )
}

function DeckOptions({ deck, onClose }: { deck: string; onClose: () => void }) {
  const s = useSettings()
  const { pages } = useReviewData()
  const name = useDeckName(pages)(deck)
  const cur = { ...DEFAULT_LIMITS, ...s.decks[deck] }
  const [newPerDay, setNew] = useState(cur.newPerDay)
  const [reviewPerDay, setRev] = useState(cur.reviewPerDay)
  const [retention, setRetention] = useState(s.retention)
  const [order, setOrder] = useState(s.newOrder)
  const save = () => {
    setSettings({ decks: { ...s.decks, [deck]: { newPerDay, reviewPerDay } }, retention, newOrder: order })
    onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tuỳ chọn ôn tập</DialogTitle>
          <DialogDescription>Giới hạn mỗi ngày cho “{name}”. Khi ôn một bộ cha, giới hạn của từng bộ con vẫn được giữ.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <NumberField label="Thẻ mới mỗi ngày" hint="Số thẻ chưa học được đưa ra mỗi ngày" value={newPerDay} onChange={setNew} />
          <NumberField label="Thẻ ôn tối đa mỗi ngày" hint="Phần còn lại dồn sang hôm sau" value={reviewPerDay} onChange={setRev} />
          <div className="border-t pt-4">
            <div className="mb-1 flex items-baseline justify-between">
              <span className="text-sm font-medium">Tỷ lệ nhớ mong muốn</span>
              <span className="text-sm font-semibold text-ink tabular-nums">{Math.round(retention * 100)}%</span>
            </div>
            <input aria-label="Tỷ lệ nhớ mong muốn" type="range" min={0.8} max={0.97} step={0.01} value={retention} onChange={(e) => setRetention(Number(e.target.value))} className="w-full accent-[var(--ink)]" />
            <p className="text-xs text-muted-foreground">Áp dụng cho mọi bộ. Cao hơn → nhớ chắc hơn nhưng ôn nhiều hơn. Anki khuyên 85–95%.</p>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Thẻ mới xuất hiện</span>
            <div className="inline-flex rounded-full bg-muted p-1 text-[13px]">
              {(
                [
                  ['mix', 'Xen giữa thẻ ôn'],
                  ['before', 'Trước'],
                  ['after', 'Sau'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} onClick={() => setOrder(id)} className={cn('h-7 rounded-full px-3 font-medium text-muted-foreground', order === id && 'bg-background text-foreground shadow-card')}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">Lịch ôn dùng thuật toán FSRS (như Anki mới). Tuỳ chọn này chỉ lưu trên máy này.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save}>Lưu</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CramDialog({ deck: initial, items, pages, onClose }: { deck: string; items: Item[]; pages: PageMeta[] | undefined; onClose: () => void }) {
  const [deck] = useState(initial)
  const [filter, setFilter] = useState<CramFilter>('lapses')
  const [limit, setLimit] = useState(50)
  const [resched, setResched] = useState(false)
  const name = useDeckName(pages)(deck)
  const parentOf = useMemo(() => parentMap(pages), [pages])
  const graph = useDeckGraph(pages)
  const inDeck = useMemo(() => items.filter((it) => inDeckOf(it, deck, parentOf, graph)), [items, deck, parentOf, graph])
  const avail = useMemo(() => Object.fromEntries((Object.keys(CRAM_LABEL) as CramFilter[]).map((f) => [f, cramPick(inDeck, f, Date.now(), 9999).length])), [inDeck])
  useEffect(() => {
    if (!avail.lapses) setFilter('all')
  }, [avail.lapses])
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ôn ngoài lịch</DialogTitle>
          <DialogDescription>Ôn thêm “{name}” trước kỳ thi hay khi muốn luyện lại — không cần chờ thẻ đến hạn.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          {(Object.keys(CRAM_LABEL) as CramFilter[]).map((f) => (
            <button
              key={f}
              disabled={!avail[f]}
              onClick={() => setFilter(f)}
              className={cn(
                'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent',
                filter === f && 'border-ink/50 bg-ink-soft hover:bg-ink-soft',
              )}
            >
              {CRAM_LABEL[f]}
              <span className="text-xs text-muted-foreground tabular-nums">{avail[f]} thẻ</span>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Số thẻ tối đa</span>
          <div className="inline-flex rounded-full bg-muted p-1 text-[13px]">
            {[20, 50, 100].map((n) => (
              <button key={n} onClick={() => setLimit(n)} className={cn('h-7 rounded-full px-3 font-medium text-muted-foreground tabular-nums', limit === n && 'bg-background text-foreground shadow-card')}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm">Cập nhật lịch ôn</span>
            <span className="block text-xs text-muted-foreground">Tắt: luyện thoải mái, lịch ôn giữ nguyên.</span>
          </span>
          <Switch checked={resched} onCheckedChange={setResched} />
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button
            disabled={!avail[filter]}
            onClick={() => {
              onClose()
              studyDeck(deck, { filter, limit, resched })
            }}
          >
            <Play className="fill-current" /> Bắt đầu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
