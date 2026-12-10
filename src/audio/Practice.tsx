import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowLeftRight, Captions, Check, Mic, MoreHorizontal, Pause, Pencil, Play, Plus, Square, Timer, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { navigate, readLocal, relativeTime, toast, writeLocal } from '@/lib/app'
import { chime } from '@/focus/alerts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { bandAverage, fillerCount, fmtTime, practicePhase, wordsPerMinute, type PracticePhase } from './logic'
import {
  PART_PRESETS,
  SAMPLE_PROMPTS,
  patchMemo,
  putPrompt,
  removePrompt,
  trashMemo,
  restoreMemo,
  useMemos,
  usePrompts,
  type Criterion,
  type Memo,
  type SpeakPrompt,
  getPrompt,
} from './memos'
import { playMemo, playerTime, togglePlay, usePlayer } from './player'
import { canTranscribe, markExplained, needsExplain, noteCurrent, onMemoSaved, openMic, recElapsed, setMicAsk, startMemo, stopMemo, useRec } from './store'
import { NoteBox } from './RecordingsPage'
import { Wave } from './Wave'

/* Luyện nói: đề bài → 1 phút chuẩn bị → 2 phút nói (như IELTS Speaking Part 2), ghi lại mỗi lần thử,
 * nghe so sánh các lần, tự chấm và ghi chú. Phiên âm chỉ hiện khi trình duyệt có sẵn nhận dạng giọng nói. */

const selFromUrl = () => new URLSearchParams(location.search).get('p')

export default function Practice() {
  const prompts = usePrompts()
  const [sel, setSel] = useState<string | null>(selFromUrl)
  const [edit, setEdit] = useState<SpeakPrompt | 'new' | null>(null)
  const prompt = prompts?.find((p) => p.id === sel) ?? null
  const open = (id: string | null) => {
    setSel(id)
    navigate(id ? `/recordings/practice?p=${id}` : '/recordings/practice', { replace: true })
  }
  return (
    <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pt-3 pb-32 md:px-8 md:pt-6">
        {prompt ? <Session prompt={prompt} onBack={() => open(null)} onEdit={() => setEdit(prompt)} /> : <PromptList prompts={prompts} onOpen={open} onNew={() => setEdit('new')} />}
      </div>
      {edit && (
        <PromptDialog
          prompt={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={(id) => {
            setEdit(null)
            open(id)
          }}
        />
      )}
    </div>
  )
}

function PartBadge({ part }: { part: SpeakPrompt['part'] }) {
  return <span className="rounded-md bg-ink-soft px-1.5 py-0.5 text-[11px] font-semibold text-ink">{PART_PRESETS[part].label}</span>
}

function PromptList({ prompts, onOpen, onNew }: { prompts: SpeakPrompt[] | undefined; onOpen: (id: string) => void; onNew: () => void }) {
  const memos = useMemos()
  const attempts = useMemo(() => {
    const n = new Map<string, { count: number; last: number }>()
    for (const m of memos ?? []) {
      if (!m.promptId || m.trashedAt) continue
      const cur = n.get(m.promptId) ?? { count: 0, last: 0 }
      n.set(m.promptId, { count: cur.count + 1, last: Math.max(cur.last, m.createdAt) })
    }
    return n
  }, [memos])
  const have = new Set((prompts ?? []).map((p) => p.sample).filter(Boolean))
  const samples = SAMPLE_PROMPTS.filter((s) => !have.has(s.sample))

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-semibold tracking-tight">Luyện nói</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Chọn một đề, chuẩn bị, rồi nói trong giờ quy định. Mỗi lần thử được ghi lại để nghe so sánh và tự chấm.</p>
        </div>
        <Button onClick={onNew} className="shrink-0">
          <Plus /> Đề mới
        </Button>
      </div>

      {prompts && prompts.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {prompts.map((p) => {
            const a = attempts.get(p.id)
            return (
              <button key={p.id} onClick={() => onOpen(p.id)} className="rounded-xl border bg-card p-4 text-left shadow-card transition-colors hover:bg-accent/50">
                <div className="flex items-center gap-2">
                  <PartBadge part={p.part} />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {p.prepSec ? `${fmtTime(p.prepSec * 1000)} + ` : ''}
                    {fmtTime(p.speakSec * 1000)}
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 font-medium">{p.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{a ? `${a.count} lần thử · ${relativeTime(a.last)}` : 'Chưa thử lần nào'}</p>
              </button>
            )
          })}
        </div>
      )}

      {samples.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Đề mẫu theo dạng IELTS — bấm để thêm</h3>
          <div className="divide-y rounded-xl border">
            {samples.map((s) => (
              <button
                key={s.sample}
                onClick={async () => onOpen(await putPrompt(s))}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-accent/50"
              >
                <PartBadge part={s.part} />
                <span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
                <Plus className="size-4 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/* ---------- Một đề: bắt đầu, các lần thử, so sánh ---------- */

interface Run {
  startAt: number
  prepMs: number
  speakMs: number
  stream: MediaStream
  memoId: string | null
}

const TR_KEY = 'fn:practice-transcribe'

function Session({ prompt, onBack, onEdit }: { prompt: SpeakPrompt; onBack: () => void; onEdit: () => void }) {
  const memos = useMemos()
  const rec = useRec()
  const attempts = useMemo(
    () => (memos ?? []).filter((m) => m.promptId === prompt.id && !m.trashedAt).sort((a, b) => a.createdAt - b.createdAt),
    [memos, prompt.id],
  )
  const [run, setRun] = useState<Run | null>(null)
  const runRef = useRef<Run | null>(null)
  runRef.current = run
  const [phase, setPhase] = useState<{ phase: PracticePhase; left: number; frac: number } | null>(null)
  const [prepNote, setPrepNote] = useState('')
  const [review, setReview] = useState<string | null>(null)
  const [compare, setCompare] = useState<string[]>([])
  const [tr, setTr] = useState(() => readLocal(TR_KEY, { on: false }).on)
  const trOk = canTranscribe()
  const lines = prompt.text.split('\n')

  // Đồng hồ: tính theo thời gian thật; sang pha nói thì bắt đầu ghi bằng micro đã mở sẵn
  useEffect(() => {
    if (!run) return
    const t = window.setInterval(async () => {
      const r = runRef.current
      if (!r) return
      const ph = practicePhase(Date.now() - r.startAt, r.prepMs, r.speakMs)
      if (ph.phase !== 'prep' && !r.memoId) {
        r.memoId = 'starting'
        chime('remind')
        const id = await startMemo({
          stream: r.stream,
          promptId: prompt.id,
          title: `${prompt.title} · lần ${attempts.length + 1}`,
          transcribe: tr && trOk ? 'en-US' : undefined,
          maxMs: r.speakMs,
          note: prepNote.trim() ? `Ý chuẩn bị: ${prepNote.trim()}` : undefined,
        })
        if (!id) {
          r.stream.getTracks().forEach((x) => x.stop())
          setRun(null)
          setPhase(null)
          return
        }
        r.memoId = id
      }
      if (r.memoId && r.memoId !== 'starting') {
        const e = recElapsed()
        setPhase({ phase: 'speak', left: Math.max(0, r.speakMs - e), frac: Math.min(1, e / r.speakMs) })
      } else setPhase(ph)
    }, 100)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run])

  // Lưu xong → mở phần tự đánh giá cho lần thử vừa rồi
  useEffect(
    () =>
      onMemoSaved((m, id) => {
        if (runRef.current?.memoId !== id) return
        setRun(null)
        setPhase(null)
        setPrepNote('')
        if (m) {
          chime('done')
          setReview(m.id)
        }
      }),
    [],
  )
  // Rời trang trong lúc chuẩn bị → tắt micro (đang nói thì vẫn ghi tiếp ở thanh nổi)
  useEffect(
    () => () => {
      const r = runRef.current
      if (r && !r.memoId) r.stream.getTracks().forEach((x) => x.stop())
    },
    [],
  )
  // Đề đổi giữa chừng (hiếm) → huỷ
  useEffect(() => setReview(null), [prompt.id])

  const begin = async () => {
    const stream = await openMic()
    if (!stream) return
    markExplained()
    setReview(null)
    setRun({ startAt: Date.now(), prepMs: prompt.prepSec * 1000, speakMs: prompt.speakSec * 1000, stream, memoId: null })
    setPhase(practicePhase(0, prompt.prepSec * 1000, prompt.speakSec * 1000))
  }
  const start = async () => {
    if (rec.status !== 'idle') return toast('Đang ghi một bản khác — dừng bản đó trước nhé.')
    if (await needsExplain()) setMicAsk({ error: null, onAllow: () => void begin() })
    else begin()
  }
  const cancel = () => {
    const r = run
    if (!r) return
    if (r.memoId) return stopMemo()
    r.stream.getTracks().forEach((x) => x.stop())
    setRun(null)
    setPhase(null)
  }
  const speakNow = () => {
    if (!run) return
    setRun({ ...run, startAt: Date.now() - run.prepMs })
  }
  useEffect(() => {
    if (run?.memoId && run.memoId !== 'starting' && prepNote.trim()) noteCurrent(`Ý chuẩn bị: ${prepNote.trim()}`)
  }, [prepNote, run?.memoId])

  const reviewMemo = attempts.find((m) => m.id === review) ?? null

  return (
    <div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 gap-1 text-muted-foreground" disabled={!!run}>
          <ArrowLeft /> Tất cả đề
        </Button>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label="Sửa đề" disabled={!!run}>
            <Pencil />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Tuỳ chọn đề" disabled={!!run}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant="destructive"
                onSelect={async () => {
                  if (!confirm('Xoá đề này? Các lần thử vẫn nằm trong danh sách Bản ghi.')) return
                  await removePrompt(prompt.id)
                  onBack()
                }}
              >
                <Trash2 /> Xoá đề
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <article className="mt-2 rounded-2xl border bg-card p-5 shadow-card md:p-6">
        <div className="flex items-center gap-2">
          <PartBadge part={prompt.part} />
          <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
            <Timer className="size-3.5" />
            {prompt.prepSec ? `Chuẩn bị ${fmtTime(prompt.prepSec * 1000)} · ` : ''}Nói {fmtTime(prompt.speakSec * 1000)}
          </span>
        </div>
        <h2 className="mt-3 font-heading text-xl font-semibold tracking-tight">{prompt.title}</h2>
        <div className="mt-2 space-y-1 text-[15px] leading-relaxed">
          {lines.map((l, i) =>
            /^\s*[-•]/.test(l) ? (
              <p key={i} className="flex gap-2 pl-1 text-muted-foreground">
                <span className="text-ink">•</span>
                {l.replace(/^\s*[-•]\s*/, '')}
              </p>
            ) : (
              <p key={i}>{l}</p>
            ),
          )}
        </div>

        {run && phase ? (
          <RunPanel phase={phase} speaking={!!run.memoId} live={rec.live} prepNote={prepNote} onPrepNote={setPrepNote} onSpeakNow={speakNow} onStop={cancel} />
        ) : (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button size="lg" onClick={start} className="gap-2 px-4">
              <Mic /> {attempts.length ? `Thử lần ${attempts.length + 1}` : 'Bắt đầu'}
            </Button>
            {trOk && (
              <button
                onClick={() => {
                  setTr(!tr)
                  writeLocal(TR_KEY, { on: !tr })
                }}
                aria-pressed={tr}
                className={cn(
                  'flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors',
                  tr ? 'border-ink/40 bg-ink-soft text-ink' : 'text-muted-foreground hover:bg-accent',
                )}
                title="Dùng nhận dạng giọng nói có sẵn của trình duyệt (miễn phí). Có thể không chính xác."
              >
                <Captions className="size-4" /> Phiên âm
              </button>
            )}
          </div>
        )}
      </article>

      {reviewMemo && <Review memo={reviewMemo} prev={attempts[attempts.indexOf(reviewMemo) - 1] ?? null} onClose={() => setReview(null)} />}

      {attempts.length > 0 && (
        <section className="mt-8">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted-foreground">Các lần thử ({attempts.length})</h3>
            {attempts.length >= 2 && <span className="text-xs text-muted-foreground">Chọn 2 lần để so sánh</span>}
          </div>
          <div className="divide-y rounded-xl border">
            {[...attempts].reverse().map((m) => (
              <AttemptRow
                key={m.id}
                memo={m}
                n={attempts.indexOf(m) + 1}
                checked={compare.includes(m.id)}
                onCheck={() => setCompare((c) => (c.includes(m.id) ? c.filter((x) => x !== m.id) : [...c, m.id].slice(-2)))}
                onReview={() => setReview(m.id)}
              />
            ))}
          </div>
          {compare.length === 2 && <Compare a={attempts.find((m) => m.id === compare[0])!} b={attempts.find((m) => m.id === compare[1])!} attempts={attempts} />}
        </section>
      )}
    </div>
  )
}

function RunPanel({
  phase,
  speaking,
  live,
  prepNote,
  onPrepNote,
  onSpeakNow,
  onStop,
}: {
  phase: { phase: PracticePhase; left: number; frac: number }
  speaking: boolean
  live: string
  prepNote: string
  onPrepNote: (v: string) => void
  onSpeakNow: () => void
  onStop: () => void
}) {
  const prep = phase.phase === 'prep' && !speaking
  const R = 44
  const C = 2 * Math.PI * R
  return (
    <div className="mt-6 grid items-start gap-5 sm:grid-cols-[auto_1fr]">
      <div className="relative mx-auto size-36" role="timer" aria-live="off">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90">
          <circle cx="50" cy="50" r={R} className="fill-none stroke-foreground/10" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r={R}
            className={cn('fill-none transition-[stroke-dashoffset] duration-100', prep ? 'stroke-ink' : 'stroke-red-500')}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * phase.frac}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="font-mono text-3xl font-semibold tabular-nums">{fmtTime(Math.ceil(phase.left / 1000) * 1000)}</div>
            <div className={cn('mt-0.5 text-xs font-medium', prep ? 'text-ink' : 'text-red-600 dark:text-red-400')}>{prep ? 'Chuẩn bị' : 'Đang nói'}</div>
          </div>
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        {prep ? (
          <>
            <Textarea
              value={prepNote}
              onChange={(e) => onPrepNote(e.target.value)}
              placeholder="Ghi nhanh ý chính, từ vựng muốn dùng…"
              className="min-h-24"
              autoFocus
              aria-label="Ghi chú chuẩn bị"
            />
            <div className="flex gap-2">
              <Button onClick={onSpeakNow}>
                <Mic /> Nói luôn
              </Button>
              <Button variant="ghost" onClick={onStop}>
                Huỷ
              </Button>
            </div>
          </>
        ) : (
          <>
            {prepNote.trim() && <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground">{prepNote}</p>}
            {live && <p className="text-sm text-muted-foreground italic">{live}</p>}
            <Button variant="outline" onClick={onStop}>
              <Square className="size-3 fill-red-500 text-red-500" /> Xong
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

function Metrics({ memo }: { memo: Memo }) {
  const dur = memo.trim ? memo.trim.end - memo.trim.start : memo.duration
  const avg = bandAverage(memo.scores ?? {})
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 text-xs text-muted-foreground tabular-nums">
      <span>{fmtTime(dur)}</span>
      {memo.transcript && <span>{wordsPerMinute(memo.transcript, dur)} từ/phút</span>}
      {memo.transcript && <span>{fillerCount(memo.transcript)} từ đệm</span>}
      {avg !== null && <span className="font-medium text-ink">≈ {avg}</span>}
    </span>
  )
}

function PlayButton({ memo, small }: { memo: Memo; small?: boolean }) {
  const p = usePlayer()
  const on = p.memoId === memo.id && p.playing
  return (
    <button
      onClick={() => (p.memoId === memo.id ? togglePlay() : playMemo(memo))}
      className={cn(
        'grid shrink-0 place-items-center rounded-full transition-colors',
        small ? 'size-8' : 'size-10',
        on ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent',
      )}
      aria-label={on ? 'Tạm dừng' : `Phát ${memo.title}`}
    >
      {on ? <Pause className="size-3.5 fill-current" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
    </button>
  )
}

function AttemptRow({ memo, n, checked, onCheck, onReview }: { memo: Memo; n: number; checked: boolean; onCheck: () => void; onReview: () => void }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <input type="checkbox" checked={checked} onChange={onCheck} className="size-4 accent-[var(--ink)]" aria-label={`So sánh lần ${n}`} />
      <PlayButton memo={memo} small />
      <button onClick={onReview} className="min-w-0 flex-1 text-left">
        <span className="block text-sm font-medium">
          Lần {n} <span className="font-normal text-muted-foreground">· {relativeTime(memo.createdAt)}</span>
        </span>
        <Metrics memo={memo} />
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={async () => {
          await trashMemo(memo.id)
          toast(`Đã xoá lần ${n}.`, { label: 'Hoàn tác', run: () => restoreMemo(memo.id) })
        }}
        aria-label={`Xoá lần ${n}`}
      >
        <Trash2 />
      </Button>
    </div>
  )
}

/** Nghe so sánh hai lần thử: đổi qua lại giữ nguyên vị trí đang nghe */
function Compare({ a, b, attempts }: { a: Memo; b: Memo; attempts: Memo[] }) {
  const p = usePlayer()
  const [x, y] = a.createdAt < b.createdAt ? [a, b] : [b, a]
  const swap = () => {
    const cur = p.memoId === x.id ? x : p.memoId === y.id ? y : null
    const other = cur === x ? y : x
    const offset = cur ? playerTime() - (cur.trim?.start ?? 0) : 0
    playMemo(other, (other.trim?.start ?? 0) + Math.max(0, offset))
  }
  return (
    <div className="mt-4 rounded-2xl border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-sm font-medium">So sánh</h4>
        <Button size="sm" variant="outline" onClick={swap}>
          <ArrowLeftRight /> Đổi bản, giữ vị trí
        </Button>
      </div>
      <div className="space-y-4">
        {[x, y].map((m) => (
          <div key={m.id} className="flex items-center gap-3">
            <PlayButton memo={m} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Lần {attempts.indexOf(m) + 1}</span>
                <Metrics memo={m} />
              </div>
              <Wave
                wave={p.memoId === m.id && p.wave ? p.wave : m.wave}
                dur={p.memoId === m.id ? p.dur : m.duration}
                active={p.memoId === m.id}
                playing={p.memoId === m.id && p.playing}
                range={{ a: m.trim?.start ?? 0, b: m.trim?.end ?? m.duration }}
                onSeek={(ms) => playMemo(m, ms)}
                height={36}
                className="mt-1"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const CRITERIA: { id: Criterion; label: string }[] = [
  { id: 'fluency', label: 'Trôi chảy & mạch lạc' },
  { id: 'vocab', label: 'Từ vựng' },
  { id: 'grammar', label: 'Ngữ pháp' },
  { id: 'pron', label: 'Phát âm' },
]

function Review({ memo, prev, onClose }: { memo: Memo; prev: Memo | null; onClose: () => void }) {
  const scores = memo.scores ?? {}
  const avg = bandAverage(scores)
  const dur = memo.trim ? memo.trim.end - memo.trim.start : memo.duration
  const p = usePlayer()
  return (
    <section className="mt-5 rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex items-center gap-3">
        <PlayButton memo={memo} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{memo.title}</p>
          <Metrics memo={memo} />
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          <Check /> Xong
        </Button>
      </div>
      <Wave
        wave={p.memoId === memo.id && p.wave ? p.wave : memo.wave}
        dur={p.memoId === memo.id ? p.dur : memo.duration}
        active={p.memoId === memo.id}
        playing={p.memoId === memo.id && p.playing}
        range={{ a: memo.trim?.start ?? 0, b: memo.trim?.end ?? memo.duration }}
        onSeek={(ms) => playMemo(memo, ms)}
        height={48}
        className="mt-3"
      />
      {prev && (
        <p className="mt-2 text-xs text-muted-foreground">
          So với lần trước: {fmtTime(dur)} so với {fmtTime(prev.trim ? prev.trim.end - prev.trim.start : prev.duration)}
          {memo.transcript && prev.transcript
            ? ` · ${wordsPerMinute(memo.transcript, dur)} so với ${wordsPerMinute(prev.transcript, prev.duration)} từ/phút`
            : ''}
        </p>
      )}

      <h4 className="mt-5 mb-2 text-xs font-medium text-muted-foreground">
        Tự chấm (0–9){avg !== null && <span className="ml-2 font-semibold text-ink">trung bình ≈ {avg}</span>}
      </h4>
      <div className="space-y-2">
        {CRITERIA.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-2">
            <span className="w-40 shrink-0 text-sm">{c.label}</span>
            <div className="flex flex-wrap gap-0.5">
              {[4, 5, 6, 7, 8, 9].map((v) => (
                <button
                  key={v}
                  onClick={() => patchMemo(memo.id, { scores: { ...scores, [c.id]: scores[c.id] === v ? undefined : v } })}
                  aria-pressed={scores[c.id] === v}
                  className={cn(
                    'size-8 rounded-md text-sm font-medium tabular-nums transition-colors',
                    scores[c.id] === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <h4 className="mt-5 mb-2 text-xs font-medium text-muted-foreground">Ghi chú tự đánh giá</h4>
      <NoteBox key={memo.id} memo={memo} placeholder="Làm tốt điều gì? Lần sau cần sửa gì (từ vựng, ngắt nghỉ, phát âm…)?" />

      {memo.transcript && (
        <>
          <h4 className="mt-5 mb-2 text-xs font-medium text-muted-foreground">Phiên âm tự động</h4>
          <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm leading-relaxed">{memo.transcript}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={async () => {
              const pr = memo.promptId ? await getPrompt(memo.promptId) : null
              const { openAsk } = await import('@/ask/open')
              void openAsk({ text: memo.transcript ?? '', title: memo.title, task: pr?.text, action: 'speaking', source: 'Bản phiên âm' })
            }}
          >
            Nhờ ChatGPT / Claude nhận xét bài nói
          </Button>
        </>
      )}
    </section>
  )
}

function PromptDialog({ prompt, onClose, onSaved }: { prompt: SpeakPrompt | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(prompt?.title ?? '')
  const [text, setText] = useState(prompt?.text ?? '')
  const [part, setPart] = useState<SpeakPrompt['part']>(prompt?.part ?? 2)
  const [prep, setPrep] = useState(prompt?.prepSec ?? PART_PRESETS[2].prepSec)
  const [speak, setSpeak] = useState(prompt?.speakSec ?? PART_PRESETS[2].speakSec)
  const save = async () => {
    const t = title.trim() || text.trim().split('\n')[0].slice(0, 80)
    if (!t) return toast('Nhập đề bài trước nhé.')
    const id = await putPrompt({
      ...(prompt ?? {}),
      title: t,
      text: text.trim() || t,
      part,
      prepSec: Math.max(0, Math.min(600, prep)),
      speakSec: Math.max(10, Math.min(1800, speak)),
    })
    onSaved(id)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{prompt ? 'Sửa đề' : 'Đề luyện nói mới'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-1 rounded-lg bg-muted p-0.5">
            {([2, 1, 3, 0] as const).map((v) => (
              <button
                key={v}
                onClick={() => {
                  setPart(v)
                  setPrep(PART_PRESETS[v].prepSec)
                  setSpeak(PART_PRESETS[v].speakSec)
                }}
                className={cn('flex-1 rounded-md py-1 text-sm font-medium', part === v ? 'bg-background shadow-card' : 'text-muted-foreground')}
              >
                {PART_PRESETS[v].label}
              </button>
            ))}
          </div>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tên ngắn (vd: A book you enjoyed)" aria-label="Tên đề" autoFocus />
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'Đề bài / câu hỏi. Mỗi dòng bắt đầu bằng “-” là một ý gợi ý:\nDescribe a book you enjoyed.\n- what it is about\n- why you read it'}
            className="min-h-32"
            aria-label="Nội dung đề"
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted-foreground">Chuẩn bị (giây)</span>
              <Input type="number" min={0} max={600} value={prep} onChange={(e) => setPrep(Number(e.target.value) || 0)} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted-foreground">Nói (giây)</span>
              <Input type="number" min={10} max={1800} value={speak} onChange={(e) => setSpeak(Number(e.target.value) || 0)} />
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save}>{prompt ? 'Lưu' : 'Tạo đề'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
