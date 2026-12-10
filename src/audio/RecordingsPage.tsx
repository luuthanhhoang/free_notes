import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft,
  ArrowUpRight,
  AudioLines,
  Download,
  Flag,
  Loader2,
  Mic,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Undo2,
  X,
  FastForward,
} from 'lucide-react'
import { db } from '@/db'
import { cn } from '@/lib/utils'
import { navigate, openPage, pageTitle, relativeTime, toast, usePages } from '@/lib/app'
import { useSubjectResolver } from '@/subjects/store'
import { SidebarToggle } from '@/components/Topbar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { RATES, collectTags, filterMemos, fmtTime, markSegment, parseTags, silenceTotal, type MemoView, type Span } from './logic'
import { deleteMemoForever, patchMemo, purgeOldMemos, restoreMemo, trashMemo, useMemos, type Memo } from './memos'
import {
  closePlayer,
  cueMemo,
  downloadMemo,
  forgetFile,
  loopStep,
  playMemo,
  playerState,
  playerTime,
  preload,
  seekTo,
  setEnhance,
  setLoop,
  setRate,
  setSkipSilence,
  skipBy,
  syncMemo,
  togglePlay,
  usePlayer,
} from './player'
import { renameMemo, startMemo, stopMemo, useRec } from './store'
import { Wave } from './Wave'

const Practice = lazy(() => import('./Practice'))

/* Ghi âm: mọi bản ghi ở một nơi (giống app Ghi âm của iPhone) + chế độ luyện nói. */

const VIEWS: { id: MemoView; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'favorite', label: 'Yêu thích' },
  { id: 'practice', label: 'Luyện nói' },
  { id: 'trash', label: 'Đã xoá' },
]

export default function RecordingsPage({ tab }: { tab: 'memos' | 'practice' }) {
  useEffect(() => {
    purgeOldMemos().catch(() => {})
  }, [])
  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex items-center gap-2 text-sm font-medium">
          <AudioLines className="size-4 text-ink" /> Ghi âm
        </h1>
        <div className="ml-auto flex rounded-lg bg-muted p-0.5 text-sm" role="tablist">
          {(
            [
              ['memos', 'Bản ghi', '/recordings'],
              ['practice', 'Luyện nói', '/recordings/practice'],
            ] as const
          ).map(([id, label, path]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => navigate(path, { replace: true })}
              className={cn(
                'rounded-md px-3 py-1 font-medium transition-colors',
                tab === id ? 'bg-background text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {tab === 'practice' ? (
        <Suspense fallback={null}>
          <Practice />
        </Suspense>
      ) : (
        <MemosTab />
      )}
    </div>
  )
}

const initialSel = () => new URLSearchParams(location.search).get('m')

function MemosTab() {
  const memos = useMemos()
  const rec = useRec()
  const [q, setQ] = useState('')
  const [view, setView] = useState<MemoView>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(initialSel)
  // Môn của bản ghi (theo trang đã ghi) → huy hiệu + lọc theo môn
  const sr = useSubjectResolver()
  const pages = usePages()
  const [subj, setSubj] = useState<string | null>(null)
  const subjectOf = useMemo(() => {
    const byId = new Map((pages ?? []).map((p) => [p.id, p]))
    return (m: Memo) => {
      const s = sr?.ofPage(m.pageId)
      return s ? { id: s.folderId, color: s.color, name: pageTitle(byId.get(s.folderId)) } : null
    }
  }, [sr, pages])
  const subjectChips = useMemo(() => {
    const seen = new Map<string, { id: string; color: string; name: string }>()
    for (const m of memos ?? []) {
      const s = !m.trashedAt && subjectOf(m)
      if (s && !seen.has(s.id)) seen.set(s.id, s)
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [memos, subjectOf])
  const list = useMemo(() => filterMemos(memos ?? [], { q, tag, view }).filter((m) => !subj || subjectOf(m)?.id === subj), [memos, q, tag, view, subj, subjectOf])
  const tags = useMemo(() => collectTags(memos ?? []), [memos])
  const trashCount = (memos ?? []).filter((m) => m.trashedAt).length
  const selected = (memos ?? []).find((m) => m.id === sel) ?? null

  // Vừa ghi xong một bản mới → chọn luôn
  const lastRec = useRef(rec.memoId)
  useEffect(() => {
    if (rec.memoId) lastRec.current = rec.memoId
    else if (lastRec.current && memos?.some((m) => m.id === lastRec.current)) {
      setSel(lastRec.current)
      lastRec.current = null
    }
  }, [rec.memoId, memos])

  return (
    <div className="flex min-h-0 flex-1">
      <section className={cn('flex min-h-0 w-full flex-col border-r md:w-[22rem] md:shrink-0', selected && 'max-md:hidden')}>
        <div className="space-y-2 px-3 pt-1 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, thẻ, ghi chú, lời nói…" className="pl-8" aria-label="Tìm bản ghi" />
          </div>
          <div className="thin-scroll -mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5">
            {VIEWS.map((v) => (
              <Chip key={v.id} on={view === v.id} onClick={() => setView(v.id)}>
                {v.label}
                {v.id === 'trash' && trashCount > 0 && <span className="tabular-nums opacity-70">{trashCount}</span>}
              </Chip>
            ))}
          </div>
          {subjectChips.length > 0 && view !== 'trash' && (
            <div className="thin-scroll -mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5">
              {subjectChips.map((x) => (
                <Chip key={x.id} on={subj === x.id} onClick={() => setSubj(subj === x.id ? null : x.id)} subtle>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} />
                  {x.name}
                </Chip>
              ))}
            </div>
          )}
          {tags.length > 0 && view !== 'trash' && (
            <div className="thin-scroll -mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5">
              {tags.map((t) => (
                <Chip key={t} on={tag === t} onClick={() => setTag(tag === t ? null : t)} subtle>
                  #{t}
                </Chip>
              ))}
            </div>
          )}
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-28">
          {rec.status !== 'idle' && view !== 'trash' && (
            <div className="mb-1 flex items-center gap-3 rounded-xl bg-red-500/[0.06] px-3 py-2.5">
              <span className="size-2 animate-pulse rounded-full bg-red-500" />
              <span className="flex-1 truncate text-sm font-medium">{rec.title || 'Bản ghi mới'}</span>
              <span className="text-xs text-muted-foreground">đang ghi</span>
            </div>
          )}
          {memos && list.length === 0 && <Empty view={view} filtered={!!q || !!tag} />}
          {list.map((m) => (
            <MemoRow key={m.id} memo={m} active={m.id === sel} onSelect={() => setSel(m.id)} subject={subj ? null : subjectOf(m)} />
          ))}
          {view === 'trash' && list.length > 0 && <p className="px-3 py-3 text-xs text-muted-foreground">Bản ghi ở đây sẽ bị xoá hẳn sau 30 ngày.</p>}
        </div>
        {view !== 'trash' && rec.status === 'idle' && (
          <div className="pointer-events-none sticky bottom-0 flex justify-center pb-5 md:pb-6">
            <BigRecordButton />
          </div>
        )}
      </section>
      <section className={cn('min-h-0 min-w-0 flex-1', !selected && 'max-md:hidden')}>
        {selected ? (
          <MemoDetail key={selected.id} memo={selected} onBack={() => setSel(null)} />
        ) : (
          <div className="grid h-full place-items-center p-8 text-center text-sm text-muted-foreground">
            <div className="max-w-xs space-y-2">
              <AudioLines className="mx-auto size-8 text-foreground/25" strokeWidth={1.5} />
              <p>Chọn một bản ghi để nghe lại, cắt, đặt thẻ hoặc ghi chú.</p>
              <p className="text-xs">Đang viết ghi chú? Trong trang văn bản gõ “/” rồi chọn Ghi âm để vừa ghi vừa chèn mốc thời gian.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

function Chip({ on, onClick, children, subtle }: { on: boolean; onClick: () => void; children: React.ReactNode; subtle?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors',
        on ? 'border-transparent bg-primary text-primary-foreground' : subtle ? 'text-muted-foreground hover:bg-accent' : 'hover:bg-accent',
      )}
    >
      {children}
    </button>
  )
}

function Empty({ view, filtered }: { view: MemoView; filtered: boolean }) {
  const text = filtered
    ? 'Không có bản ghi nào khớp.'
    : view === 'trash'
      ? 'Không có bản ghi nào trong thùng rác.'
      : view === 'favorite'
        ? 'Chưa có bản ghi yêu thích — bấm ☆ trong chi tiết bản ghi.'
        : view === 'practice'
          ? 'Chưa có lần luyện nói nào. Mở thẻ Luyện nói để bắt đầu.'
          : 'Chưa có bản ghi nào. Bấm nút đỏ để ghi.'
  return <p className="px-3 py-10 text-center text-sm text-muted-foreground">{text}</p>
}

export function BigRecordButton({ label = true }: { label?: boolean }) {
  const rec = useRec()
  const on = rec.status !== 'idle'
  return (
    <button
      onClick={() => (on ? stopMemo() : startMemo())}
      className="pointer-events-auto flex flex-col items-center gap-1.5"
      aria-label={on ? 'Dừng ghi' : 'Ghi âm mới'}
    >
      <span className="grid size-16 place-items-center rounded-full border-[3px] border-foreground/15 bg-background shadow-float transition-transform active:scale-95">
        <span className={cn('bg-red-500 transition-all duration-200', on ? 'size-6 rounded-md' : 'size-12 rounded-full')} />
      </span>
      {label && <span className="text-xs font-medium text-muted-foreground">{on ? 'Dừng' : 'Ghi âm mới'}</span>}
    </button>
  )
}

function MemoRow({ memo, active, onSelect, subject }: { memo: Memo; active: boolean; onSelect: () => void; subject?: { color: string; name: string } | null }) {
  const p = usePlayer()
  const playing = p.memoId === memo.id && p.playing
  return (
    <div
      className={cn('group/row flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 transition-colors', active ? 'bg-accent' : 'hover:bg-accent/60')}
      onClick={onSelect}
      onPointerEnter={() => preload(memo)}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{memo.title || 'Bản ghi'}</span>
          {memo.favorite && <Star className="size-3 shrink-0 fill-current text-amber-500" />}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
          <span>{relativeTime(memo.createdAt)}</span>
          <span className="tabular-nums">{fmtTime(memo.trim ? memo.trim.end - memo.trim.start : memo.duration)}</span>
          {memo.promptId && <span className="rounded bg-ink-soft px-1 text-[10px] font-medium text-ink">luyện nói</span>}
          {subject && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: subject.color }} />
              <span className="truncate">{subject.name}</span>
            </span>
          )}
          {(memo.tags ?? []).slice(0, 2).map((t) => (
            <span key={t} className="truncate">
              #{t}
            </span>
          ))}
        </div>
      </div>
      {!memo.trashedAt && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            if (playing) togglePlay()
            else playMemo(memo)
          }}
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full transition-colors',
            playing ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-background hover:text-foreground',
          )}
          aria-label={playing ? 'Tạm dừng' : `Phát ${memo.title}`}
        >
          {playing ? <Pause className="size-3.5 fill-current" /> : <Play className="size-3.5 fill-current" />}
        </button>
      )}
    </div>
  )
}

function TimeReadout({ active, playing, range }: { active: boolean; playing: boolean; range: Span }) {
  const a = useRef<HTMLSpanElement>(null)
  const b = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const paint = () => {
      const t = Math.min(range.b, Math.max(range.a, active ? playerTime() : range.a))
      if (a.current) a.current.textContent = fmtTime(t - range.a)
      if (b.current) b.current.textContent = `−${fmtTime(range.b - t)}`
    }
    paint()
    if (!active || !playing) return
    const t = window.setInterval(paint, 200)
    return () => clearInterval(t)
  }, [active, playing, range.a, range.b])
  return (
    <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
      <span ref={a} />
      <span ref={b} />
    </div>
  )
}

function MemoDetail({ memo, onBack }: { memo: Memo; onBack: () => void }) {
  const p = usePlayer()
  const active = p.memoId === memo.id
  const [title, setTitle] = useState(memo.title)
  const [trim, setTrim] = useState<Span | null>(null)
  const page = useLiveQuery(() => (memo.pageId ? db.pages.get(memo.pageId) : undefined), [memo.pageId])
  const prompt = useLiveQuery(() => (memo.promptId ? db.items.get(memo.promptId) : undefined), [memo.promptId])
  const trashed = !!memo.trashedAt

  // Nạp sẵn vào trình phát (bấm phát là phát ngay, iOS không chặn) — trừ khi đang phát bản khác
  useEffect(() => {
    if (trashed) return
    if (!p.memoId || !p.playing) cueMemo(memo)
    else preload(memo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memo.id])
  useEffect(() => syncMemo(memo), [memo])

  const range = active ? p.range : { a: memo.trim?.start ?? 0, b: memo.trim?.end ?? memo.duration }
  const dur = active ? p.dur : memo.duration
  const saveTitle = () => {
    const t = title.trim()
    if (t && t !== memo.title) renameMemo(memo.id, t)
    else setTitle(memo.title)
  }
  const play = () => (active ? togglePlay() : playMemo(memo))
  const seek = (ms: number) => (active ? seekTo(ms) : playMemo(memo, ms))
  const saved = active && p.skipSilence ? silenceTotal(p.silences) : 0

  return (
    <div className="thin-scroll h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-4 pt-2 pb-32 md:px-8 md:pt-6">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label="Về danh sách">
            <ArrowLeft />
          </Button>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="min-w-0 flex-1 bg-transparent font-heading text-xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground md:text-2xl"
            placeholder="Tên bản ghi"
            aria-label="Tên bản ghi"
            disabled={trashed}
          />
          {!trashed && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => patchMemo(memo.id, { favorite: !memo.favorite })}
              aria-label={memo.favorite ? 'Bỏ yêu thích' : 'Yêu thích'}
              aria-pressed={!!memo.favorite}
            >
              <Star className={cn(memo.favorite && 'fill-current text-amber-500')} />
            </Button>
          )}
          <DetailMenu memo={memo} onTrim={() => setTrim({ a: range.a, b: range.b })} onGone={onBack} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{new Date(memo.createdAt).toLocaleString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          {page && !page.deleted && (
            <button onClick={() => openPage(page.id)} className="flex items-center gap-1 font-medium text-foreground hover:underline">
              {pageTitle(page)} <ArrowUpRight className="size-3" />
            </button>
          )}
          {prompt && !prompt.deleted && (
            <button onClick={() => navigate(`/recordings/practice?p=${prompt.id}`)} className="flex items-center gap-1 font-medium text-ink hover:underline">
              Đề: {String(prompt.data.title ?? '')} <ArrowUpRight className="size-3" />
            </button>
          )}
        </div>

        {trashed ? (
          <div className="mt-6 flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            <span className="flex-1">Bản ghi đang ở “Đã xoá”. Khôi phục để nghe lại.</span>
            <Button size="sm" variant="outline" onClick={() => restoreMemo(memo.id)}>
              <Undo2 /> Khôi phục
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-6 rounded-2xl border bg-card p-4 shadow-card">
              <Wave
                wave={active && p.wave ? p.wave : memo.wave}
                dur={dur}
                active={active}
                playing={active && p.playing}
                range={range}
                marks={memo.marks}
                loop={active ? p.loop : null}
                loopA={active ? p.loopA : null}
                silences={active && p.skipSilence ? p.silences : undefined}
                onSeek={seek}
                height={96}
                trim={trim}
                onTrim={setTrim}
              />
              <div className="mt-2">
                <TimeReadout active={active} playing={p.playing} range={trim ? { a: trim.a, b: trim.b } : range} />
              </div>
              {trim ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="mr-auto text-sm">
                    Giữ đoạn <b className="tabular-nums">{fmtTime(trim.a)}</b> → <b className="tabular-nums">{fmtTime(trim.b)}</b>
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setTrim(null)}>
                    Huỷ
                  </Button>
                  {memo.trim && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        patchMemo(memo.id, { trim: null })
                        setTrim(null)
                      }}
                    >
                      Khôi phục bản gốc
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      const full = trim.a < 200 && trim.b > memo.duration - 200
                      patchMemo(memo.id, { trim: full ? null : { start: Math.round(trim.a), end: Math.round(trim.b) } })
                      setTrim(null)
                      toast('Đã cắt. Tệp gốc vẫn được giữ — chọn “Cắt” lần nữa để khôi phục.')
                    }}
                  >
                    <Scissors /> Lưu đoạn cắt
                  </Button>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-center gap-4">
                    <Button variant="ghost" size="icon-lg" onClick={() => (active ? skipBy(-15_000) : seek(range.a))} aria-label="Lùi 15 giây">
                      <RotateCcw className="size-5" />
                    </Button>
                    <button
                      onClick={play}
                      className="grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-card transition-transform active:scale-95 disabled:opacity-50"
                      aria-label={active && p.playing ? 'Tạm dừng' : 'Phát'}
                      disabled={active && p.failed}
                    >
                      {active && p.loading ? (
                        <Loader2 className="size-6 animate-spin" />
                      ) : active && p.playing ? (
                        <Pause className="size-6 fill-current" />
                      ) : (
                        <Play className="ml-0.5 size-6 fill-current" />
                      )}
                    </button>
                    <Button variant="ghost" size="icon-lg" onClick={() => (active ? skipBy(15_000) : seek(range.a + 15_000))} aria-label="Tới 15 giây">
                      <RotateCw className="size-5" />
                    </Button>
                  </div>
                  {active && p.failed && <p className="mt-2 text-center text-xs text-destructive">Không phát được bản ghi này trên trình duyệt này.</p>}
                  <PlaybackOptions savedMs={saved} />
                </>
              )}
            </div>

            {(memo.marks?.length ?? 0) > 0 && (
              <div className="mt-5">
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">Mốc đã đánh dấu</h3>
                <div className="flex flex-wrap gap-1.5">
                  {memo.marks!.map((m, i) => (
                    <span key={m} className="flex items-center overflow-hidden rounded-lg border text-xs">
                      <button onClick={() => seek(Math.max(0, m - 1500))} className="flex items-center gap-1 px-2 py-1 hover:bg-accent">
                        <Flag className="size-3 text-ink" /> Mốc {i + 1} · <span className="tabular-nums">{fmtTime(m)}</span>
                      </button>
                      <button
                        onClick={async () => {
                          if (!active) await playMemo(memo, m)
                          setLoop(markSegment(memo.marks!, m, memo.duration))
                        }}
                        className="border-l px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                        title="Lặp đoạn từ mốc này tới mốc kế"
                        aria-label={`Lặp đoạn từ mốc ${i + 1}`}
                      >
                        <Repeat className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <TagEditor memo={memo} />

            <div className="mt-5">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">Ghi chú</h3>
              <NoteBox memo={memo} />
            </div>

            {memo.transcript && (
              <details className="group mt-5 rounded-xl border px-4 py-3">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Phiên âm tự động</summary>
                <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap">{memo.transcript}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() =>
                    void import('@/ask/open').then((m) =>
                      m.openAsk({ text: memo.transcript ?? '', title: memo.title, action: 'speaking', source: 'Bản phiên âm' }),
                    )
                  }
                >
                  Nhờ ChatGPT / Claude nhận xét bài nói
                </Button>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function PlaybackOptions({ savedMs }: { savedMs: number }) {
  const p = usePlayer()
  const loopLabel = p.loop ? `Lặp ${fmtTime(p.loop.a)}–${fmtTime(p.loop.b)}` : p.loopA !== null ? 'Chọn điểm B' : 'Lặp đoạn A–B'
  return (
    <div className="mt-4 space-y-3 border-t pt-3">
      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-xs text-muted-foreground">Tốc độ</span>
        <div className="grid min-w-0 flex-1 grid-cols-7 gap-0.5 rounded-lg bg-muted p-0.5">
          {RATES.map((r) => (
            <button
              key={r}
              onClick={() => setRate(r)}
              className={cn(
                'min-w-0 rounded-md py-1 text-[11px] font-medium tabular-nums transition-colors sm:text-xs',
                p.rate === r ? 'bg-background text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
              aria-pressed={p.rate === r}
            >
              {r}
              <span className="max-sm:hidden">×</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Toggle on={!!p.loop || p.loopA !== null} onClick={loopStep} icon={<Repeat />} title="Bấm lần 1 đặt điểm A, lần 2 đặt điểm B, lần 3 bỏ lặp">
          {loopLabel}
        </Toggle>
        <Toggle on={p.skipSilence} onClick={() => setSkipSilence(!p.skipSilence)} icon={<FastForward />} title="Tự nhảy qua những đoạn im lặng">
          Bỏ qua khoảng lặng{savedMs > 0 && <span className="opacity-70">−{fmtTime(savedMs)}</span>}
        </Toggle>
        <Toggle on={p.enhance} onClick={() => setEnhance(!p.enhance)} icon={<Sparkles />} title="Giảm tiếng ù nền, làm giọng rõ và đều hơn khi nghe">
          Tăng cường
        </Toggle>
      </div>
    </div>
  )
}

function Toggle({ on, onClick, icon, children, title }: { on: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode; title: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors [&_svg]:size-3.5',
        on ? 'border-ink/40 bg-ink-soft text-ink' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {icon}
      {children}
    </button>
  )
}

function TagEditor({ memo }: { memo: Memo }) {
  const [draft, setDraft] = useState('')
  const tags = memo.tags ?? []
  const add = () => {
    const next = parseTags(draft, tags)
    setDraft('')
    if (next.length !== tags.length) patchMemo(memo.id, { tags: next })
  }
  return (
    <div className="mt-5">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">Thẻ</h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-0.5 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs font-medium">
            #{t}
            <button
              onClick={() => patchMemo(memo.id, { tags: tags.filter((x) => x !== t) })}
              className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
              aria-label={`Bỏ thẻ ${t}`}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        <span className="flex items-center gap-1 text-muted-foreground">
          <Tag className="size-3.5" />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                add()
              }
            }}
            onBlur={() => draft.trim() && add()}
            placeholder="Thêm thẻ…"
            className="w-28 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            aria-label="Thêm thẻ"
          />
        </span>
      </div>
    </div>
  )
}

/** Ô ghi chú tự lưu (chờ ngừng gõ một chút) */
export function NoteBox({ memo, placeholder = 'Ý chính, việc cần nghe lại, điều muốn cải thiện…' }: { memo: Memo; placeholder?: string }) {
  const [v, setV] = useState(memo.note ?? '')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Textarea aria-label="Ghi chú cho bản ghi"
      value={v}
      onChange={(e) => {
        const next = e.target.value
        setV(next)
        clearTimeout(timer.current)
        timer.current = window.setTimeout(() => patchMemo(memo.id, { note: next }), 500)
      }}
      onBlur={() => {
        clearTimeout(timer.current)
        if (v !== (memo.note ?? '')) patchMemo(memo.id, { note: v })
      }}
      placeholder={placeholder}
      className="min-h-24 resize-y"
    />
  )
}

function DetailMenu({ memo, onTrim, onGone }: { memo: Memo; onTrim: () => void; onGone: () => void }) {
  const trashed = !!memo.trashedAt
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Tuỳ chọn bản ghi">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {!trashed && (
          <>
            <DropdownMenuItem onSelect={onTrim}>
              <Scissors /> Cắt bản ghi…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => downloadMemo(memo)}>
              <Download /> Tải tệp âm thanh
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                const id = await startMemo({ title: `${memo.title} (ghi lại)`, tags: memo.tags, promptId: memo.promptId ?? null })
                if (id) toast('Đang ghi lại — bản cũ vẫn được giữ để so sánh.')
              }}
            >
              <Mic /> Ghi lại bản mới
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={async () => {
                await trashMemo(memo.id)
                if (playerState().memoId === memo.id) closePlayer()
                toast('Đã chuyển vào “Đã xoá”.', { label: 'Hoàn tác', run: () => restoreMemo(memo.id) })
                onGone()
              }}
            >
              <Trash2 /> Xoá
            </DropdownMenuItem>
          </>
        )}
        {trashed && (
          <>
            <DropdownMenuItem onSelect={() => restoreMemo(memo.id)}>
              <Undo2 /> Khôi phục
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={async () => {
                if (!confirm(`Xoá vĩnh viễn “${memo.title}”? Không thể hoàn tác.`)) return
                forgetFile(memo.fileId)
                await deleteMemoForever(memo)
                onGone()
              }}
            >
              <Trash2 /> Xoá vĩnh viễn
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
