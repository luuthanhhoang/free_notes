import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import {
  ArrowUpRight,
  Check,
  CircleHelp,
  EyeOff,
  Flag,
  Keyboard,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Sparkles,
  Undo2,
  Volume2,
  X,
} from 'lucide-react'
import { db } from '@/db'
import { openPage, pageTitle, readLocal, toast, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PageIcon } from '@/components/shell'
import { MIN, dayNum, dayStart, gradeLabel, previewAll, review, type Grade, type Sched } from './fsrs'
import { buildQueue, checkTyped, cramPick, expectedAnswer, plain, type CramFilter, type DiffPart, type Item } from './model'
import { addLog, flush, limitsFor, loadItems, paramsOf, parentMap, queueSched, removeLog, setSettings, speak, canSpeak, useSettings } from './store'
import { Counts, FLAGS, Face, faces, flagCls, fmtMinutes, fmtPct, useDeckName } from './ui'

const EditCard = lazy(() => import('./EditCard'))

/* Phiên ôn: một thẻ một lúc, tối giản, toàn màn hình.
 * Bàn phím: Space/Enter lật · 1–4 chấm · Z hoàn tác · E sửa · R phát âm · T gõ đáp án · − ẩn tới mai · S tạm ngưng · Shift+1…4 cờ · Esc thoát.
 * Điện thoại: chạm thẻ để lật · vuốt phải = Được · vuốt trái = Học lại. */

export interface CramOpts {
  filter: CramFilter
  limit: number
  /** có ghi lịch ôn không (mặc định không: ôn ngoài lịch không ảnh hưởng lịch) */
  resched: boolean
}

export const GRADES: { g: Grade; label: string; tone: string; ring: string }[] = [
  { g: 1, label: 'Học lại', tone: 'text-red-600 dark:text-red-400', ring: 'hover:border-red-300 dark:hover:border-red-900' },
  { g: 2, label: 'Khó', tone: 'text-amber-700 dark:text-amber-400', ring: 'hover:border-amber-300 dark:hover:border-amber-900' },
  { g: 3, label: 'Được', tone: 'text-emerald-700 dark:text-emerald-400', ring: 'hover:border-emerald-300 dark:hover:border-emerald-900' },
  { g: 4, label: 'Dễ', tone: 'text-sky-700 dark:text-sky-400', ring: 'hover:border-sky-300 dark:hover:border-sky-900' },
]

const LEARN_AHEAD = 20 * MIN

interface Snap {
  cur: Item
  main: Item[]
  learning: Item[]
  done: number
  again: number
  /** lịch trước khi thao tác (null = không ghi lịch) */
  prev: Sched | null
  log?: Promise<number | undefined>
  removed: boolean
}

interface S {
  main: Item[]
  learning: Item[]
  cur: Item | null
  done: number
  again: number
  history: Snap[]
}

function pick(main: Item[], learning: Item[], now: number, ahead: boolean) {
  const L = [...learning].sort((a, b) => a.sched.due - b.sched.due)
  if (L[0] && L[0].sched.due <= now) return { cur: L[0], main, learning: L.slice(1) }
  if (main.length) return { cur: main[0], main: main.slice(1), learning: L }
  if (L[0] && (ahead || L[0].sched.due <= now + LEARN_AHEAD)) return { cur: L[0], main, learning: L.slice(1) }
  return { cur: null, main, learning: L }
}

const kindOf = (s: Sched): 'fresh' | 'learning' | 'review' => (!s.st ? 'fresh' : s.st === 2 ? 'review' : 'learning')

export function Session({ deck, cram, onExit, onMore }: { deck: string; cram?: CramOpts; onExit: () => void; onMore?: (what: 'new' | 'lapses') => void }) {
  const settings = useSettings()
  const params = useMemo(() => paramsOf(settings), [settings])
  const pages = usePages()
  const deckName = useDeckName(pages)
  const [st, setSt] = useState<S | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [ahead, setAhead] = useState(false)
  const [typingPref, setTypingPref] = useState(() => readLocal('fn:review-typing', false))
  const [typed, setTyped] = useState('')
  const [editing, setEditing] = useState(false)
  const [help, setHelp] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const shownAt = useRef(Date.now())
  const startedAt = useRef(Date.now())
  const spentMs = useRef(0)
  const noResched = !!cram && !cram.resched

  /* Nạp hàng đợi */
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [items, metas] = await Promise.all([loadItems(), db.pages.toArray()])
      const t = Date.now()
      const live = new Set(metas.filter((p) => !p.trashed && !p.deleted).map((p) => p.id))
      const parentOf = parentMap(metas)
      let main: Item[]
      let learning: Item[] = []
      if (cram) {
        const tag = deck.startsWith('#') ? deck.slice(1) : null
        const inDeck = items.filter((it) => live.has(it.pageId) && (tag ? it.tags.includes(tag) : deck === 'all' || isUnder(it.pageId, deck, parentOf)))
        main = cramPick(inDeck, cram.filter, t, cram.limit, t)
      } else {
        const q = buildQueue(items, { now: t, deck, parentOf, limits: limitsFor(settings), newOrder: settings.newOrder })
        main = q.main
        learning = q.learning
      }
      if (!alive) return
      const p = pick(main, learning, t, false)
      setSt({ ...p, done: 0, again: 0, history: [] })
      shownAt.current = Date.now()
    })()
    return () => {
      alive = false
      void flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, cram?.filter, cram?.limit, cram?.resched])

  // đồng hồ cho màn chờ thẻ đang học
  useEffect(() => {
    if (st?.cur) return
    const t = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [st?.cur])
  useEffect(() => {
    if (!st || st.cur || !st.learning.length) return
    const p = pick(st.main, st.learning, now, ahead)
    if (p.cur) setSt({ ...st, ...p })
  }, [now, ahead, st])

  const cur = st?.cur ?? null
  const typing = !!cur && (cur.kind === 'type' || typingPref) && !!expectedAnswer(cur)
  const f = cur ? faces(cur, revealed) : null
  const result = useMemo(() => (revealed && typing && cur ? checkTyped(typed, expectedAnswer(cur)) : null), [revealed, typing, cur, typed])
  const nexts = useMemo(() => (cur && revealed ? previewAll(cur.sched, Date.now(), { params, seed: cur.key }) : null), [cur, revealed, params])
  const meta = cur && pages?.find((p) => p.id === cur.pageId)

  const speakCur = useCallback(
    (side: 'q' | 'term') => {
      if (!cur) return
      const text = side === 'term' ? plain(cur.kind === 'cloze' ? faces(cur, true).q : cur.front) : plain(faces(cur, false).q)
      speak(text.replace(/\{\{c\d+::|::[^}]*\}\}|\}\}/g, ' ').replace(/\s{2,}(collocation|chunk|idiom|phrasal verb)\s*$/i, ''))
    },
    [cur],
  )

  // tự phát âm khi từ cần học xuất hiện
  useEffect(() => {
    if (!settings.autoSpeak || !cur) return
    const forward = cur.ord === '' && cur.kind !== 'cloze'
    if (forward && !revealed) speakCur('q')
    else if (!forward && revealed) speakCur('term')
  }, [cur, revealed, settings.autoSpeak, speakCur])

  const show = useCallback(() => {
    if (!cur || revealed) return
    spentMs.current += Math.min(Date.now() - shownAt.current, 60_000)
    setRevealed(true)
  }, [cur, revealed])

  // Nút vừa bấm biến mất khi lật / chấm thẻ → đưa focus sang nút tương ứng thay vì rơi về <body>
  useEffect(() => {
    const t = setTimeout(() => {
      const a = document.activeElement
      if (a && a !== document.body && a.isConnected) return
      document.querySelector<HTMLElement>(revealed ? '[data-grade="3"]' : '[data-reveal]')?.focus()
    }, 30)
    return () => clearTimeout(t)
  }, [revealed, cur])

  const advance = useCallback(
    (s: S, main: Item[], learning: Item[], snap: Snap, done: number, again: number) => {
      const p = pick(main, learning, Date.now(), ahead)
      setSt({ ...p, done, again, history: [...s.history.slice(-49), snap] })
      setRevealed(false)
      setTyped('')
      shownAt.current = Date.now()
    },
    [ahead],
  )

  const grade = useCallback(
    (g: Grade) => {
      if (!st?.cur || !revealed) return
      const it = st.cur
      const t = Date.now()
      const thinking = Math.min(t - shownAt.current, 60_000)
      const prev = it.sched
      let main = st.main
      let learning = st.learning
      let next = prev
      if (!noResched) {
        next = review(prev, g, t, { params, seed: it.key })
        queueSched(it, next)
      }
      const log = addLog({ t, key: it.key, cardId: it.cardId, pageId: it.pageId, g, st: prev.st ?? 0, ivl: next.ivl, ms: thinking, ...(cram ? { cram: 1 } : {}) })
      const updated = { ...it, sched: next }
      if (noResched) {
        // ôn ngoài lịch: Học lại → gặp lại sau vài thẻ
        if (g === 1) main = [...main.slice(0, 3), updated, ...main.slice(3)]
      } else if ((next.st === 1 || next.st === 3) && next.due < dayStart(dayNum(t) + 1)) learning = [...learning, updated]
      advance(st, main, learning, { cur: it, main: st.main, learning: st.learning, done: st.done, again: st.again, prev: noResched ? null : prev, log, removed: true }, st.done + 1, st.again + (g === 1 ? 1 : 0))
    },
    [st, revealed, noResched, params, cram, advance],
  )

  const undo = useCallback(() => {
    if (!st?.history.length) return
    const snap = st.history[st.history.length - 1]
    if (snap.prev) queueSched(snap.cur, snap.prev)
    snap.log?.then(removeLog)
    setSt({ main: snap.main, learning: snap.learning, cur: { ...snap.cur, sched: snap.prev ?? snap.cur.sched }, done: snap.done, again: snap.again, history: st.history.slice(0, -1) })
    setRevealed(false)
    setTyped('')
    shownAt.current = Date.now()
  }, [st])

  /** Ẩn tới mai / tạm ngưng: bỏ khỏi phiên, có thể hoàn tác */
  const setAside = useCallback(
    (how: 'bury' | 'suspend') => {
      if (!st?.cur) return
      const it = st.cur
      const next: Sched = how === 'bury' ? { ...it.sched, bury: dayNum(Date.now()) } : { ...it.sched, susp: 1 }
      queueSched(it, next)
      advance(st, st.main, st.learning, { cur: it, main: st.main, learning: st.learning, done: st.done, again: st.again, prev: it.sched, removed: true }, st.done, st.again)
      toast(how === 'bury' ? 'Đã ẩn thẻ tới ngày mai.' : 'Đã tạm ngưng thẻ — bật lại trong Duyệt thẻ.')
    },
    [st, advance],
  )

  const setFlag = useCallback(
    (n: 1 | 2 | 3 | 4) => {
      if (!st?.cur) return
      const it = st.cur
      const next: Sched = { ...it.sched, flag: it.sched.flag === n ? undefined : n }
      if (!next.flag) delete next.flag
      queueSched(it, next)
      setSt({ ...st, cur: { ...it, sched: next } })
    },
    [st],
  )

  const toggleTyping = useCallback(() => {
    setTypingPref((v) => {
      writeLocal('fn:review-typing', !v)
      return !v
    })
  }, [])

  /* Phím tắt */
  useEffect(() => {
    if (!st || editing || help) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isField(e.target)) {
          e.preventDefault()
          undo()
        }
        return
      }
      if (isField(e.target)) {
        if (e.key === 'Enter' && !revealed) {
          e.preventDefault()
          show()
        } else if (e.key === 'Escape') (e.target as HTMLElement).blur()
        return
      }
      const k = e.key
      if (e.shiftKey && /^Digit[1-4]$/.test(e.code)) {
        e.preventDefault()
        setFlag(Number(e.code.slice(5)) as 1 | 2 | 3 | 4)
      } else if (k === ' ' || k === 'Enter') {
        e.preventDefault()
        if (!revealed) show()
        else grade(3)
      } else if (revealed && ['1', '2', '3', '4'].includes(k)) {
        e.preventDefault()
        grade(Number(k) as Grade)
      } else if (k === 'z' || k === 'u') undo()
      else if (k === 'e' && cur) setEditing(true)
      else if (k === 'r') speakCur(revealed ? 'term' : 'q')
      else if (k === 't') toggleTyping()
      else if (k === '-') setAside('bury')
      else if (k === 's' || k === '@') setAside('suspend')
      else if (k === '?') setHelp(true)
      else if (k === 'Escape') onExit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [st, cur, revealed, editing, help, show, grade, undo, speakCur, toggleTyping, setAside, setFlag, onExit])

  /* Vuốt (cảm ứng) */
  const drag = useRef<{ x: number; y: number; id: number; touch: boolean } | null>(null)
  const [dx, setDx] = useState(0)
  const onDown = (e: RPointerEvent) => {
    if (isField(e.target) || (e.target as HTMLElement).closest('a,button')) return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' }
  }
  const onMove = (e: RPointerEvent) => {
    const d = drag.current
    if (!d || !d.touch || !revealed || d.id !== e.pointerId) return
    const x = e.clientX - d.x
    if (Math.abs(x) > Math.abs(e.clientY - d.y)) setDx(x)
  }
  const onUp = (e: RPointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x
    const y = e.clientY - d.y
    setDx(0)
    const sel = window.getSelection()?.toString()
    if (!revealed) {
      if (Math.abs(x) < 8 && Math.abs(y) < 8 && !sel) show()
      return
    }
    if (d.touch && Math.abs(x) > 90 && Math.abs(x) > Math.abs(y) * 1.5) grade(x > 0 ? 3 : 1)
  }

  /* ---------- Giao diện ---------- */

  const remaining = st ? st.main.length + st.learning.length + (st.cur ? 1 : 0) : 0
  const total = st ? st.done + remaining : 0
  const counts = useMemo(() => {
    const c = { fresh: 0, learning: 0, review: 0 }
    if (!st) return c
    for (const it of [...st.main, ...st.learning, ...(st.cur ? [st.cur] : [])]) c[kindOf(it.sched)]++
    return c
  }, [st])
  const title = cram ? `Ôn ngoài lịch · ${deckName(deck)}` : deckName(deck)

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <h1 className="sr-only">Phiên ôn tập</h1>
      <header className="flex h-14 shrink-0 items-center gap-2 px-3 sm:px-5">
        <Button variant="ghost" size="icon" onClick={onExit} aria-label="Thoát phiên ôn" title="Thoát (Esc)">
          <X />
        </Button>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{title}</div>
          {st && <div className="text-xs text-muted-foreground tabular-nums">{st.done ? `Đã ôn ${st.done}` : 'Bắt đầu thôi'}</div>}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {st && !cram && <Counts {...counts} active={cur ? kindOf(cur.sched) : undefined} className="mr-2 max-sm:hidden" />}
          <Button variant="ghost" size="icon" onClick={undo} disabled={!st?.history.length} aria-label="Hoàn tác lần chấm" title="Hoàn tác (Z)">
            <Undo2 />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Tuỳ chọn thẻ">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem disabled={!cur} onSelect={() => setEditing(true)}>
                <Pencil /> Sửa thẻ <DropdownMenuShortcut>E</DropdownMenuShortcut>
              </DropdownMenuItem>
              {canSpeak() && (
                <DropdownMenuItem disabled={!cur} onSelect={() => speakCur(revealed ? 'term' : 'q')}>
                  <Volume2 /> Phát âm <DropdownMenuShortcut>R</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger disabled={!cur}>
                  <Flag className={flagCls(cur?.sched.flag)} /> Cắm cờ
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {FLAGS.map((fl) => (
                    <DropdownMenuItem key={fl.n} onSelect={() => setFlag(fl.n)}>
                      <Flag className={fl.cls} fill="currentColor" /> {fl.label}
                      {cur?.sched.flag === fl.n && <Check className="ml-auto" />}
                      <DropdownMenuShortcut>⇧{fl.n}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem disabled={!cur} onSelect={() => setAside('bury')}>
                <EyeOff /> Ẩn tới mai <DropdownMenuShortcut>−</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!cur} onSelect={() => setAside('suspend')}>
                <Pause /> Tạm ngưng thẻ <DropdownMenuShortcut>S</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={typingPref} onCheckedChange={toggleTyping}>
                Gõ đáp án <DropdownMenuShortcut>T</DropdownMenuShortcut>
              </DropdownMenuCheckboxItem>
              {canSpeak() && (
                <DropdownMenuCheckboxItem checked={settings.autoSpeak} onCheckedChange={(v) => setSettings({ autoSpeak: !!v })}>
                  Tự phát âm
                </DropdownMenuCheckboxItem>
              )}
              <DropdownMenuSeparator />
              {meta && (
                <DropdownMenuItem
                  onSelect={() => {
                    void flush()
                    openPage(meta.id)
                  }}
                >
                  <ArrowUpRight /> Mở trang chứa thẻ
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setHelp(true)}>
                <Keyboard /> Phím tắt & cử chỉ <DropdownMenuShortcut>?</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="h-0.5 shrink-0 bg-muted" aria-hidden>
        <div className="h-full bg-ink transition-[width] duration-300 ease-out" style={{ width: total ? `${(st!.done / total) * 100}%` : '0%' }} />
      </div>

      {!st ? (
        <div className="grid flex-1 place-items-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : !cur ? (
        <Finished
          s={st}
          cram={!!cram}
          now={now}
          spent={spentMs.current || Date.now() - startedAt.current}
          onAhead={() => setAhead(true)}
          onExit={onExit}
          onMore={onMore}
        />
      ) : (
        <>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-4 py-6 sm:px-6 sm:py-10">
              <div
                key={cur.key + ':' + st.done}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={() => ((drag.current = null), setDx(0))}
                style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 40}deg)` : undefined, touchAction: 'pan-y' }}
                className={cn(
                  'review-card relative animate-in rounded-2xl border bg-card px-5 py-7 shadow-card fade-in-0 slide-in-from-bottom-1 duration-200 sm:px-9 sm:py-10',
                  !dx && 'transition-transform duration-200',
                  !revealed && 'cursor-pointer',
                )}
              >
                {dx !== 0 && (
                  <div
                    className={cn(
                      'pointer-events-none absolute top-4 rounded-md border-2 px-2 py-0.5 text-sm font-semibold',
                      dx > 0 ? 'left-4 border-emerald-500 text-emerald-700' : 'right-4 border-red-500 text-red-600',
                    )}
                    style={{ opacity: Math.min(1, Math.abs(dx) / 90) }}
                  >
                    {dx > 0 ? 'Được' : 'Học lại'}
                  </div>
                )}
                <div className="mb-5 flex items-center gap-2 text-xs text-muted-foreground">
                  {meta && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <PageIcon meta={meta} size={12} />
                      <span className="truncate">{pageTitle(meta)}</span>
                    </span>
                  )}
                  <span className="shrink-0">· {cur.kind === 'cloze' ? `Chỗ trống ${cur.cloze}` : cur.ord === 'r' ? 'Chiều ngược' : kindOf(cur.sched) === 'fresh' ? 'Thẻ mới' : 'Ôn lại'}</span>
                  {cur.sched.flag && <Flag className={cn('size-3.5 shrink-0', flagCls(cur.sched.flag))} fill="currentColor" />}
                  {canSpeak() && (
                    <button
                      onClick={() => speakCur(revealed ? 'term' : 'q')}
                      className="ml-auto grid size-7 shrink-0 place-items-center rounded-md transition-colors hover:bg-accent hover:text-foreground"
                      aria-label="Phát âm"
                      title="Phát âm (R)"
                    >
                      <Volume2 className="size-4" />
                    </button>
                  )}
                </div>

                <Face content={f!.q} className="text-[1.2rem] font-medium sm:text-[1.35rem] [&_.doc-prose]:text-[length:inherit] [&_.doc-prose]:leading-snug" />

                {typing && !revealed && (
                  <input aria-label="Gõ đáp án"
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="Gõ đáp án rồi nhấn Enter…"
                    className="mt-6 h-11 w-full rounded-xl border bg-background px-3.5 text-[15px] outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                  />
                )}
                {result && <TypedResult ok={result.ok} parts={result.parts} typed={typed} />}

                {revealed && f!.a && (
                  // vùng live: VoiceOver đọc đáp án khi vừa lật thẻ (focus đã chuyển xuống nút chấm)
                  <div className="mt-6 animate-in border-t border-dashed pt-6 duration-200 fade-in-0" role="region" aria-label="Đáp án" aria-live="polite">
                    <Face content={f!.a} />
                  </div>
                )}
              </div>
              {!revealed && <p className="mt-4 text-center text-xs text-muted-foreground sm:hidden">Chạm thẻ để xem đáp án</p>}
            </div>
          </div>

          <footer data-focus-avoid className="shrink-0 border-t bg-background/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
            <div className="mx-auto max-w-2xl">
              {!revealed ? (
                <Button data-reveal className="h-12 w-full rounded-xl text-[15px]" onClick={show}>
                  Hiện đáp án <Kbd className="ml-1 bg-white/15 text-inherit max-sm:hidden">Space</Kbd>
                </Button>
              ) : (
                <div className="grid grid-cols-4 gap-2" role="group" aria-label="Mức nhớ">
                  {GRADES.map(({ g, label, tone, ring }, i) => (
                    <button
                      key={g}
                      data-grade={g}
                      aria-keyshortcuts={String(g)}
                      onClick={() => grade(g)}
                      className={cn(
                        'flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border bg-card transition-[background-color,border-color,transform] hover:bg-accent active:scale-[0.97]',
                        ring,
                      )}
                    >
                      <span className={cn('text-sm font-semibold', tone)}>{label}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {noResched ? (g === 1 ? 'gặp lại' : '—') : nexts ? gradeLabel(nexts[i]) : ''}
                        <span className="ml-1 font-mono opacity-60 max-sm:hidden">{g}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </footer>
        </>
      )}

      {editing && cur && (
        <Suspense fallback={null}>
          <EditCard
            item={cur}
            onClose={() => setEditing(false)}
            onSaved={(it) => setSt((s) => (s ? { ...s, cur: s.cur && s.cur.key === it.key ? { ...it, sched: s.cur.sched } : s.cur } : s))}
          />
        </Suspense>
      )}
      <ShortcutHelp open={help} onOpenChange={setHelp} />
    </div>
  )
}

function isUnder(pageId: string, deck: string, parentOf: (id: string) => string | null) {
  let cur: string | null = pageId
  const seen = new Set<string>()
  while (cur && !seen.has(cur)) {
    if (cur === deck) return true
    seen.add(cur)
    cur = parentOf(cur)
  }
  return false
}

const isField = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

function TypedResult({ ok, parts, typed }: { ok: boolean; parts: DiffPart[]; typed: string }) {
  return (
    <div className={cn('mt-6 rounded-xl border px-3.5 py-2.5 text-[15px]', ok ? 'border-emerald-300/70 bg-emerald-500/5 dark:border-emerald-900' : 'bg-muted/40')}>
      <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {ok ? (
          <>
            <Check className="size-3.5 text-emerald-700" /> Chính xác
          </>
        ) : typed.trim() ? (
          'So với đáp án'
        ) : (
          'Bạn chưa gõ gì'
        )}
      </div>
      {!ok && typed.trim() && (
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-[14px] leading-relaxed break-words">
          <span className="font-sans text-xs leading-relaxed text-muted-foreground">Bạn gõ</span>
          <span>
            {parts
              .filter((p) => p.k !== 'miss')
              .map((p, i) => (
                <span key={i} className={cn(p.k === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'rounded-sm bg-red-500/15 text-red-600 dark:text-red-400')}>
                  {p.t}
                </span>
              ))}
          </span>
          <span className="font-sans text-xs leading-relaxed text-muted-foreground">Đáp án</span>
          <span>
            {parts
              .filter((p) => p.k !== 'extra')
              .map((p, i) => (
                <span key={i} className={cn(p.k === 'miss' && 'rounded-sm bg-ink-soft font-semibold text-ink')}>
                  {p.t}
                </span>
              ))}
          </span>
        </div>
      )}
    </div>
  )
}

function Finished({
  s,
  cram,
  now,
  spent,
  onAhead,
  onExit,
  onMore,
}: {
  s: S
  cram: boolean
  now: number
  spent: number
  onAhead: () => void
  onExit: () => void
  onMore?: (what: 'new' | 'lapses') => void
}) {
  const nextLearn = s.learning[0]?.sched.due
  if (nextLearn) {
    const mins = Math.max(1, Math.round((nextLearn - now) / MIN))
    return (
      <div className="grid flex-1 place-items-center px-6 text-center">
        <div className="max-w-sm">
          <div className="mx-auto grid size-12 place-items-center rounded-2xl border bg-card shadow-card">
            <Loader2 className="size-5 text-ink" />
          </div>
          <h2 className="mt-4 font-heading text-2xl font-semibold">Nghỉ chút đã</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Còn {s.learning.length} thẻ đang học, thẻ tiếp theo sau khoảng {mins} phút. Trang này sẽ tự đưa thẻ ra khi đến giờ.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="outline" onClick={onExit}>
              Để sau
            </Button>
            <Button onClick={onAhead}>Ôn luôn</Button>
          </div>
        </div>
      </div>
    )
  }
  const rate = s.done ? 1 - s.again / s.done : 0
  return (
    <div className="grid flex-1 place-items-center px-6 text-center">
      <div className="w-full max-w-md focus-rise">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-ink text-ink-foreground shadow-card">
          <Sparkles className="size-5" />
        </div>
        <h2 className="mt-4 font-heading text-3xl font-semibold">{s.done ? 'Xong phần hôm nay' : 'Không còn thẻ nào'}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {s.done ? (cram ? 'Lượt ôn ngoài lịch không làm thay đổi lịch ôn.' : 'Lịch ôn đã được cập nhật theo câu trả lời của bạn.') : 'Bộ thẻ này chưa có thẻ cần ôn bây giờ.'}
        </p>
        {s.done > 0 && (
          <div className="mt-6 grid grid-cols-3 divide-x rounded-2xl border bg-card py-4 shadow-card">
            <Stat n={String(s.done)} label="thẻ" />
            <Stat n={fmtMinutes(spent)} label="thời gian" />
            <Stat n={fmtPct(rate)} label="nhớ được" />
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {onMore && !cram && (
            <>
              <Button variant="outline" onClick={() => onMore('new')}>
                Học thêm 10 thẻ mới
              </Button>
              <Button variant="outline" onClick={() => onMore('lapses')}>
                Ôn thẻ hay sai
              </Button>
            </>
          )}
          <Button onClick={onExit}>Về Ôn tập</Button>
        </div>
      </div>
    </div>
  )
}

function Stat({ n, label }: { n: string; label: string }) {
  return (
    <div>
      <div className="font-heading text-2xl font-semibold tabular-nums">{n}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

const KEYS: [string, string][] = [
  ['Space / Enter', 'Lật thẻ · rồi chấm “Được”'],
  ['1 2 3 4', 'Học lại · Khó · Được · Dễ'],
  ['Z / Ctrl Z', 'Hoàn tác lần chấm'],
  ['E', 'Sửa thẻ đang ôn'],
  ['R', 'Phát âm'],
  ['T', 'Bật/tắt gõ đáp án'],
  ['−', 'Ẩn thẻ tới ngày mai'],
  ['S', 'Tạm ngưng thẻ'],
  ['Shift 1–4', 'Cắm cờ đỏ / cam / xanh lá / xanh dương'],
  ['Esc', 'Thoát phiên ôn'],
]

function ShortcutHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CircleHelp className="size-4 text-ink" /> Phím tắt & cử chỉ
          </DialogTitle>
          <DialogDescription>Ôn nhanh hơn mà không cần chuột.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {KEYS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <Kbd>{k}</Kbd>
              </dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-xl bg-muted/50 px-3.5 py-3 text-sm text-muted-foreground">
          <b className="font-medium text-foreground">Trên điện thoại:</b> chạm thẻ để lật, vuốt sang phải là “Được”, vuốt sang trái là “Học lại”.
        </div>
      </DialogContent>
    </Dialog>
  )
}
