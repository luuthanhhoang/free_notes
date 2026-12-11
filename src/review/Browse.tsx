import { lazy, Suspense, useMemo, useState } from 'react'
import { ArrowUpRight, Check, Flag, Pause, Pencil, Play, RotateCcw, Search, X } from 'lucide-react'
import { openPage, pageTitle } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PageIcon } from '@/components/shell'
import { DAY, forget, retrievability, type Sched } from './fsrs'
import { useDeckGraph } from '@/links/store'
import { bucketOf, inDeck, isBuried, isLeechy, type Item } from './model'
import { flush, parentMap, queueSched } from './store'
import { FLAGS, Face, StateBadge, backText, dueLabel, faces, flagCls, fmtPct, summaryText, useReviewData } from './ui'
import { KINDS } from './EditCard'
import { studyDeck } from './ReviewPage'

const EditCard = lazy(() => import('./EditCard'))

/* Duyệt thẻ: tìm, lọc, sắp xếp; thao tác hàng loạt (tạm ngưng, cờ, quên); xem chi tiết & sửa */

type StateFilter = 'all' | 'due' | 'new' | 'learning' | 'review' | 'suspended' | 'buried' | 'flagged' | 'leech'
const STATES: [StateFilter, string][] = [
  ['all', 'Tất cả'],
  ['due', 'Đến hạn'],
  ['new', 'Mới'],
  ['learning', 'Đang học'],
  ['review', 'Đã thuộc'],
  ['flagged', 'Có cờ'],
  ['leech', 'Hay sai'],
  ['suspended', 'Tạm ngưng'],
  ['buried', 'Đang ẩn'],
]
type Sort = 'order' | 'due' | 'lapses' | 'difficulty' | 'interval'
const SORTS: [Sort, string][] = [
  ['order', 'Thứ tự trong trang'],
  ['due', 'Hạn ôn gần nhất'],
  ['lapses', 'Sai nhiều nhất'],
  ['difficulty', 'Khó nhất'],
  ['interval', 'Khoảng cách dài nhất'],
]

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

export default function Browse() {
  const { items, pages } = useReviewData()
  const init = new URLSearchParams(location.search)
  const [q, setQ] = useState(init.get('q') ?? '')
  const [deck, setDeck] = useState(init.get('deck') ?? 'all')
  const [state, setState] = useState<StateFilter>('all')
  const [sort, setSort] = useState<Sort>('order')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [limit, setLimit] = useState(100)
  const [open, setOpen] = useState<string | null>(null)
  const now = Date.now()

  const parentOf = useMemo(() => parentMap(pages), [pages])
  const graph = useDeckGraph(pages)
  const byPage = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages])
  const live = useMemo(() => (items ?? []).filter((it) => byPage.get(it.pageId) && !byPage.get(it.pageId)!.trashed && !byPage.get(it.pageId)!.deleted), [items, byPage])
  const deckOptions = useMemo(() => {
    const ids = new Set<string>()
    for (const it of live) {
      let cur: string | null = it.pageId
      for (let i = 0; cur && i < 30; i++, cur = parentOf(cur)) ids.add(cur)
    }
    // nơi chỉ có bộ liên kết (vd thư mục chủ đề) cũng chọn được
    for (const id of [...ids]) for (const from of graph?.usedIn(id) ?? []) for (let cur: string | null = from, i = 0; cur && i < 30; i++, cur = parentOf(cur)) ids.add(cur)
    const tags = [...new Set(live.flatMap((it) => it.tags))].sort()
    return { pages: [...ids].map((id) => byPage.get(id)!).filter(Boolean), tags }
  }, [live, parentOf, byPage, graph])

  const rows = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/).filter(Boolean)
    const out = live.filter((it) => {
      if (!inDeck(it, deck, parentOf, graph)) return false
      const s = it.sched
      const b = bucketOf(s)
      if (state === 'due' && (s.susp || !s.st || s.due > now)) return false
      if (state === 'new' && b !== 'new') return false
      if (state === 'learning' && b !== 'learning') return false
      if (state === 'review' && b !== 'young' && b !== 'mature') return false
      if (state === 'suspended' && !s.susp) return false
      if (state === 'buried' && !isBuried(s, now)) return false
      if (state === 'flagged' && !s.flag) return false
      if (state === 'leech' && !isLeechy(s)) return false
      if (words.length) {
        const hay = norm(summaryText(it) + ' ' + backText(it) + ' ' + it.tags.join(' '))
        if (!words.every((w) => hay.includes(w))) return false
      }
      return true
    })
    const dueKey = (s: Sched) => (s.susp ? Infinity : !s.st ? Infinity - 1 : s.due)
    if (sort === 'due') out.sort((a, b) => dueKey(a.sched) - dueKey(b.sched))
    else if (sort === 'lapses') out.sort((a, b) => b.sched.lapses - a.sched.lapses)
    else if (sort === 'difficulty') out.sort((a, b) => (b.sched.d ?? 0) - (a.sched.d ?? 0))
    else if (sort === 'interval') out.sort((a, b) => b.sched.ivl - a.sched.ivl)
    return out
  }, [live, q, deck, state, sort, parentOf, graph, now])

  const selected = rows.filter((r) => sel.has(r.key))
  const apply = async (list: Item[], fn: (s: Sched) => Sched) => {
    for (const it of list) queueSched(it, fn(it.sched))
    await flush()
  }
  const toggle = (key: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const current = open ? live.find((it) => it.key === open) : null

  return (
    <div className="mx-auto max-w-5xl px-4 pt-5 pb-24 sm:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex h-10 min-w-0 flex-1 basis-64 items-center gap-2 rounded-xl border bg-card px-3 shadow-card focus-within:border-ink/40 focus-within:ring-4 focus-within:ring-ink-soft">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input aria-label="Tìm thẻ" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm trong mặt trước, mặt sau, nhãn…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
          {q && (
            <button onClick={() => setQ('')} className="text-muted-foreground hover:text-foreground" aria-label="Xoá tìm kiếm">
              <X className="size-4" />
            </button>
          )}
        </div>
        <select value={deck} onChange={(e) => setDeck(e.target.value)} className="h-10 max-w-[48%] rounded-xl border bg-card px-3 text-sm shadow-card outline-none sm:max-w-56" aria-label="Bộ thẻ">
          <option value="all">Mọi bộ thẻ</option>
          {deckOptions.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {pageTitle(p)}
            </option>
          ))}
          {deckOptions.tags.length > 0 && (
            <optgroup label="Nhãn">
              {deckOptions.tags.map((t) => (
                <option key={t} value={'#' + t}>
                  #{t}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 max-w-[48%] rounded-xl border bg-card px-3 text-sm shadow-card outline-none sm:max-w-52" aria-label="Sắp xếp">
          {SORTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="thin-scroll -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {STATES.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setState(id)}
            className={cn('h-7 shrink-0 rounded-full border px-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground', state === id && 'border-foreground/20 bg-foreground text-background hover:text-background')}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex h-9 items-center gap-2 text-sm">
        <button
          onClick={() => setSel(selected.length === rows.length ? new Set() : new Set(rows.map((r) => r.key)))}
          className={cn('grid size-4 place-items-center rounded border', selected.length && 'border-ink bg-ink text-ink-foreground')}
          aria-label="Chọn tất cả"
        >
          {selected.length > 0 && <Check className="size-3" strokeWidth={3} />}
        </button>
        {selected.length ? (
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            <span className="mr-1 shrink-0 font-medium">{selected.length} đã chọn</span>
            <Button size="sm" variant="ghost" onClick={() => apply(selected, (s) => ({ ...s, susp: 1 }))}>
              <Pause /> Tạm ngưng
            </Button>
            <Button size="sm" variant="ghost" onClick={() => apply(selected, ({ susp: _s, bury: _b, ...s }) => s)}>
              <Play /> Bật lại
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost">
                  <Flag /> Cờ
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {FLAGS.map((f) => (
                  <DropdownMenuItem key={f.n} onSelect={() => apply(selected, (s) => ({ ...s, flag: f.n }))}>
                    <Flag className={f.cls} fill="currentColor" /> {f.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => apply(selected, ({ flag: _f, ...s }) => s)}>Bỏ cờ</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (confirm(`Đưa ${selected.length} thẻ về thẻ mới? Lịch ôn của chúng sẽ bắt đầu lại.`)) apply(selected, forget)
              }}
            >
              <RotateCcw /> Học lại từ đầu
            </Button>
          </div>
        ) : (
          <span className="text-muted-foreground tabular-nums">{items ? `${rows.length} thẻ` : 'Đang tải…'}</span>
        )}
      </div>

      <div className="mt-1 overflow-hidden rounded-2xl border bg-card shadow-card">
        {rows.slice(0, limit).map((it, i) => {
          const meta = byPage.get(it.pageId)
          return (
            <div key={it.key} className={cn('group flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-accent/50', i > 0 && 'border-t', sel.has(it.key) && 'bg-ink-soft/60')}>
              <button onClick={() => toggle(it.key)} className={cn('grid size-4 shrink-0 place-items-center rounded border', sel.has(it.key) && 'border-ink bg-ink text-ink-foreground')} aria-label="Chọn thẻ">
                {sel.has(it.key) && <Check className="size-3" strokeWidth={3} />}
              </button>
              <button onClick={() => setOpen(it.key)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {it.sched.flag && <Flag className={cn('size-3 shrink-0', flagCls(it.sched.flag))} fill="currentColor" />}
                    <span className={cn('truncate text-sm font-medium', it.sched.susp && 'text-muted-foreground line-through decoration-muted-foreground/40')}>{summaryText(it)}</span>
                    {it.ord === 'r' && <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">ngược</span>}
                    {it.kind === 'cloze' && <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">c{it.cloze}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{backText(it) || '—'}</span>
                </span>
                <span className="hidden w-36 shrink-0 truncate text-xs text-muted-foreground md:block">{meta && pageTitle(meta)}</span>
                <span className="w-24 shrink-0 text-right">
                  <StateBadge s={it.sched} />
                  <span className="block text-[11px] text-muted-foreground tabular-nums">{dueLabel(it.sched, now)}</span>
                </span>
              </button>
            </div>
          )
        })}
        {items && !rows.length && <p className="px-4 py-12 text-center text-sm text-muted-foreground">Không có thẻ nào khớp bộ lọc.</p>}
      </div>
      {rows.length > limit && (
        <div className="mt-3 text-center">
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + 200)}>
            Xem thêm ({rows.length - limit})
          </Button>
        </div>
      )}

      {current && <CardDetail item={current} meta={byPage.get(current.pageId)} onClose={() => setOpen(null)} apply={(fn) => apply([current], fn)} />}
    </div>
  )
}

function CardDetail({ item, meta, onClose, apply }: { item: Item; meta?: import('@/db').PageMeta; onClose: () => void; apply: (fn: (s: Sched) => Sched) => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [side, setSide] = useState<'q' | 'a'>('q')
  const s = item.sched
  const f = faces(item, side === 'a')
  const r = retrievability(s, Date.now())
  const info: [string, string][] = [
    ['Trạng thái', ''],
    ['Hạn ôn', dueLabel(s)],
    ['Khoảng cách', s.ivl ? `${s.ivl} ngày` : '—'],
    ['Độ bền trí nhớ', s.s ? `${s.s < 1 ? s.s.toFixed(2).replace('.', ',') : Math.round(s.s)} ngày` : '—'],
    ['Độ khó', s.d ? `${s.d.toFixed(1).replace('.', ',')} / 10` : '—'],
    ['Khả năng còn nhớ', r === null ? '—' : fmtPct(r)],
    ['Lượt ôn · lần quên', `${s.reps} · ${s.lapses}`],
    ['Lần ôn gần nhất', s.lr ? `${Math.max(0, Math.round((Date.now() - s.lr) / DAY))} ngày trước` : '—'],
    ['Kiểu thẻ', (KINDS.find((k) => k.id === item.kind)?.label ?? 'Cơ bản') + (item.ord === 'r' ? ' · chiều ngược' : item.kind === 'cloze' ? ` · chỗ trống ${item.cloze}` : '')],
  ]
  return (
    <>
      <Dialog open={!editing} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col gap-4 overflow-hidden sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">{summaryText(item)}</DialogTitle>
            <DialogDescription className="flex items-center gap-1.5">
              {meta && (
                <>
                  <PageIcon meta={meta} size={12} /> {pageTitle(meta)}
                </>
              )}
              {item.tags.length > 0 && <span className="truncate">· {item.tags.map((t) => '#' + t).join(' ')}</span>}
            </DialogDescription>
          </DialogHeader>
          <div className="thin-scroll -mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
            <div>
              <div className="mb-2 inline-flex rounded-full bg-muted p-0.5 text-xs">
                {(
                  [
                    ['q', 'Mặt hỏi'],
                    ['a', 'Mặt đáp'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} onClick={() => setSide(id)} className={cn('h-6 rounded-full px-2.5 font-medium text-muted-foreground', side === id && 'bg-background text-foreground shadow-card')}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="rounded-xl border bg-background px-4 py-3">
                <Face content={f.q} />
                {f.a && (
                  <div className="mt-3 border-t border-dashed pt-3">
                    <Face content={f.a} />
                  </div>
                )}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {info.map(([k, v]) => (
                <div key={k} className="flex flex-col">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="tabular-nums">{k === 'Trạng thái' ? <StateBadge s={s} className="text-sm text-foreground" /> : v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-wrap gap-1.5 border-t pt-3">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Sửa
            </Button>
            <Button size="sm" variant="outline" onClick={() => apply(s.susp ? ({ susp: _x, ...rest }) => rest : (x) => ({ ...x, susp: 1 }))}>
              {s.susp ? <Play /> : <Pause />} {s.susp ? 'Bật lại' : 'Tạm ngưng'}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline">
                  <Flag className={flagCls(s.flag)} fill={s.flag ? 'currentColor' : 'none'} /> Cờ
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {FLAGS.map((fl) => (
                  <DropdownMenuItem key={fl.n} onSelect={() => apply((x) => ({ ...x, flag: fl.n }))}>
                    <Flag className={fl.cls} fill="currentColor" /> {fl.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => apply(({ flag: _f, ...x }) => x)}>Bỏ cờ</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (confirm('Đưa thẻ này về thẻ mới? Lịch ôn sẽ bắt đầu lại.')) apply(forget)
              }}
            >
              <RotateCcw /> Học lại từ đầu
            </Button>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => (onClose(), studyDeck(item.pageId))}>
              <Play /> Ôn bộ này
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openPage(item.pageId)}>
              <ArrowUpRight /> Mở trang
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {editing && (
        <Suspense fallback={null}>
          <EditCard item={item} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </>
  )
}
