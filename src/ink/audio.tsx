import { useCallback, useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { Flag, Loader2, Mic, Pause, Play, RotateCcw, Square, Trash2, X } from 'lucide-react'
import { db, type Recording } from '@/db'
import { fetchRemoteFile } from '@/sync/engine'
import { toast } from '@/lib/app'
import { fmtTime } from '@/audio/logic'
import { MIC_MESSAGES, acquireMic, playableBlob, setAudioSession, startCapture, type Capture } from '@/audio/capture'
import { peaks } from './gestures'
import './model'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/* Ghi âm kèm sổ viết tay (giống Notability): mỗi nét lưu thời điểm vẽ,
 * nghe lại thì nét hiện dần theo lời giảng, chạm vào nét để tua tới lúc đó. */

export { fmtTime }

/** Ghi âm bằng micro; dừng → lưu tệp vào kho và trả về bản ghi (lõi dùng chung: src/audio/capture.ts) */
export function useRecorder(onSaved: (r: Recording) => void) {
  const [state, setState] = useState<{ startedAt: number } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const cap = useRef<Capture | null>(null)
  const [markCount, setMarkCount] = useState(0)
  const savedRef = useRef(onSaved)
  savedRef.current = onSaved

  useEffect(() => {
    if (!state) return
    const t = window.setInterval(() => setElapsed(Date.now() - state.startedAt), 250)
    return () => clearInterval(t)
  }, [state])

  const start = useCallback(async () => {
    if (cap.current) return
    const stream = await acquireMic()
    if (typeof stream === 'string') {
      toast(MIC_MESSAGES[stream])
      return
    }
    setMarkCount(0)
    const c = startCapture(stream, {
      onDone: (r) => {
        cap.current = null
        setState(null)
        setElapsed(0)
        if (r) savedRef.current({ id: nanoid(10), fileId: r.fileId, startedAt: r.startedAt, duration: r.duration, ...(r.marks.length ? { marks: r.marks } : null) })
      },
    })
    cap.current = c
    setState({ startedAt: c.startedAt })
  }, [])

  const stop = useCallback(() => cap.current?.stop(), [])

  // Rời sổ khi đang ghi → vẫn lưu phần đã ghi
  useEffect(() => stop, [stop])

  /** Đánh dấu mốc quan trọng trong lúc ghi (nghe lại thì nhảy thẳng tới) */
  const mark = useCallback(() => {
    if (!cap.current) return
    cap.current.mark()
    setMarkCount(cap.current.marks().length)
  }, [])

  return { recording: !!state, startedAt: state?.startedAt ?? 0, elapsed, start, stop, mark, markCount }
}

/** Tua an toàn: Safari ném lỗi nếu tua trước khi tải xong thông tin tệp → chờ rồi tua */
function seek(a: HTMLAudioElement, ms: number) {
  const go = () => {
    try {
      a.currentTime = ms / 1000
    } catch {
      /* chưa tua được: bỏ qua */
    }
  }
  if (a.readyState >= 1) go()
  else a.addEventListener('loadedmetadata', go, { once: true })
}

const when = (ts: number) =>
  new Date(ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })

/** Nút micro trên thanh trên cùng: ghi mới, hoặc chọn bản ghi để nghe lại */
export function RecordButton({
  recordings,
  recording,
  elapsed,
  onStart,
  onStop,
  onPlay,
  onMark,
  markCount = 0,
}: {
  recordings: Recording[]
  recording: boolean
  elapsed: number
  onStart: () => void
  onStop: () => void
  onPlay: (r: Recording) => void
  onMark?: () => void
  markCount?: number
}) {
  if (recording) {
    return (
      <div className="flex items-center gap-1">
      {onMark && (
        <Button variant="ghost" size="sm" onClick={onMark} className="gap-1 px-2" aria-label="Đánh dấu mốc" title="Đánh dấu đoạn quan trọng">
          <Flag />
          {markCount > 0 && <span className="text-xs tabular-nums text-muted-foreground">{markCount}</span>}
        </Button>
      )}
      <Button
        size="sm"
        onClick={onStop}
        className="gap-1.5 bg-red-600 text-white tabular-nums hover:bg-red-600/90"
        aria-label="Dừng ghi âm"
      >
        <span className="size-2 animate-pulse rounded-full bg-white" />
        {fmtTime(elapsed)}
        <Square className="size-3 fill-current" />
      </Button>
      </div>
    )
  }
  if (!recordings.length) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Ghi âm" onClick={onStart}>
            <Mic />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-60">Ghi âm buổi học trong lúc viết — nghe lại thì nét chữ hiện theo lời giảng</TooltipContent>
      </Tooltip>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1 px-2" aria-label="Ghi âm">
          <Mic />
          <span className="text-xs tabular-nums text-muted-foreground">{recordings.length}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onSelect={onStart}>
          <span className="grid size-4 place-items-center">
            <span className="size-2.5 rounded-full bg-red-600" />
          </span>
          Ghi âm mới
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Nghe lại</DropdownMenuLabel>
        {[...recordings].reverse().map((r) => (
          <DropdownMenuItem key={r.id} onSelect={() => onPlay(r)}>
            <Play /> {when(r.startedAt)}
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{fmtTime(r.duration)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Thanh phát nổi trên bàn viết. onTime báo thời điểm (ms tuyệt đối) đang phát */
export function PlayerBar({
  rec,
  seekTo,
  onTime,
  onClose,
  onDelete,
}: {
  rec: Recording
  /** yêu cầu tua (ms tính từ đầu bản ghi); đổi giá trị để tua */
  seekTo: { ms: number; n: number } | null
  onTime: (absMs: number) => void
  onClose: () => void
  onDelete: () => void
}) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(rec.duration)
  const [rate, setRate] = useState(1)
  const [wave, setWave] = useState<number[] | null>(null)

  useEffect(() => {
    let alive = true
    let u: string | null = null
    setUrl(null)
    setFailed(false)
    ;(async () => {
      try {
        const stored = (await db.files.get(rec.fileId))?.blob ?? (await fetchRemoteFile(rec.fileId))
        if (!alive) return
        if (!stored) return setFailed(true)
        const blob = await playableBlob(stored)
        if (!alive) return
        u = URL.createObjectURL(blob)
        setAudioSession('playback')
        setUrl(u)
        // Dạng sóng: giải mã một lần (không được thì vẫn phát bình thường, chỉ thiếu hình sóng)
        try {
          const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
          const ac = new Ctx()
          const buf = await ac.decodeAudioData(await blob.arrayBuffer())
          ac.close()
          if (alive) setWave(peaks(buf.getChannelData(0), 120))
        } catch {
          /* trình duyệt không giải mã được định dạng này */
        }
      } catch (err) {
        console.error(err)
        if (alive) setFailed(true)
      }
    })()
    return () => {
      alive = false
      if (u) URL.revokeObjectURL(u)
      setAudioSession('auto')
    }
  }, [rec.fileId])

  // Báo thời điểm phát cho các trang (nét hiện dần)
  useEffect(() => onTime(rec.startedAt + t), [t, rec.startedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = audio.current
    if (!a || !seekTo) return
    seek(a, seekTo.ms)
    setT(seekTo.ms)
    a.play().catch(() => {})
  }, [seekTo])

  useEffect(() => {
    if (!url) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, [contenteditable=true]') || e.key !== ' ') return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (a.paused) {
      // Safari: phát từ đầu sau khi đã hết bài
      if (a.ended) seek(a, 0)
      a.play().catch((err: DOMException) =>
        toast(err?.name === 'NotAllowedError' ? 'Chạm nút phát thêm lần nữa để nghe.' : 'Không phát được bản ghi này.'),
      )
    } else a.pause()
  }
  const cycleRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
    setRate(next)
    if (audio.current) audio.current.playbackRate = next
  }
  const back10 = () => {
    const a = audio.current
    if (a) seek(a, Math.max(0, a.currentTime * 1000 - 10_000))
  }

  return (
    <div className="pointer-events-auto flex w-[min(36rem,calc(100%-1.5rem))] items-center gap-2 rounded-2xl border bg-popover/95 px-2.5 py-2 shadow-float backdrop-blur-md">
      {url && (
        <audio
          ref={audio}
          src={url}
          autoPlay
          playsInline
          preload="auto"
          onPlay={(e) => {
            e.currentTarget.playbackRate = rate
            setPlaying(true)
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setT(e.currentTarget.currentTime * 1000)}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration * 1000)}
          onError={() => setFailed(true)}
        />
      )}
      <Button size="icon-sm" className="rounded-full" onClick={toggle} disabled={!url} aria-label={playing ? 'Tạm dừng' : 'Phát'}>
        {!url && !failed ? <Loader2 className="animate-spin" /> : playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={back10} disabled={!url} aria-label="Lùi 10 giây" title="Lùi 10 giây">
        <RotateCcw />
      </Button>
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{fmtTime(t)}</span>
      <Scrubber
        t={t}
        dur={dur}
        wave={wave}
        marks={rec.marks ?? []}
        onSeek={(v) => {
          setT(v)
          if (audio.current) seek(audio.current, v)
        }}
      />
      <span className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtTime(dur)}</span>
      <button
        onClick={cycleRate}
        className="h-7 w-11 shrink-0 rounded-md text-xs font-medium tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label={`Tốc độ phát ${rate}×`}
        title="Đổi tốc độ phát"
      >
        {rate}×
      </button>
      <span className={cn('hidden max-w-36 text-[11px] leading-tight text-muted-foreground lg:block', failed && 'text-destructive')}>
        {failed ? 'Không tải được bản ghi' : 'Chạm vào nét chữ để nghe đoạn lúc viết'}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label="Xoá bản ghi" title="Xoá bản ghi">
        <Trash2 />
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Đóng trình phát" title="Đóng (quay lại viết)">
        <X />
      </Button>
    </div>
  )
}

const RATES = [1, 1.25, 1.5, 2, 0.75]

/** Thanh tua có hình sóng âm và các mốc đã đánh dấu; kéo hoặc chạm để tua */
function Scrubber({ t, dur, wave, marks, onSeek }: { t: number; dur: number; wave: number[] | null; marks: number[]; onSeek: (ms: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const frac = dur ? Math.min(1, t / dur) : 0
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur
  }
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Vị trí phát"
      aria-valuemin={0}
      aria-valuemax={Math.round(dur / 1000)}
      aria-valuenow={Math.round(t / 1000)}
      className="relative h-8 min-w-0 flex-1 cursor-pointer touch-none select-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        onSeek(at(e.clientX))
      }}
      onPointerMove={(e) => e.buttons && onSeek(at(e.clientX))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(Math.min(dur, t + 5000))
        else if (e.key === 'ArrowLeft') onSeek(Math.max(0, t - 5000))
      }}
    >
      {wave ? (
        <svg className="absolute inset-0 size-full" viewBox={`0 0 ${wave.length} 100`} preserveAspectRatio="none" aria-hidden>
          {wave.map((v, i) => {
            const h = Math.max(10, v * 96)
            return <rect key={i} x={i + 0.18} y={50 - h / 2} width={0.64} height={h} rx={0.3} className={i / wave.length <= frac ? 'fill-ink' : 'fill-foreground/25'} />
          })}
        </svg>
      ) : (
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-foreground/15">
          <div className="h-full rounded-full bg-ink" style={{ width: `${frac * 100}%` }} />
        </div>
      )}
      {marks.map((m) => (
        <button
          key={m}
          onPointerDown={(e) => {
            e.stopPropagation()
            onSeek(Math.max(0, m - 1500))
          }}
          className="absolute -top-1 grid size-4 -translate-x-1/2 place-items-center text-ink"
          style={{ left: `${(m / Math.max(1, dur)) * 100}%` }}
          aria-label={`Mốc ${fmtTime(m)}`}
          title={`Mốc ${fmtTime(m)}`}
        >
          <Flag className="size-3 fill-current" />
        </button>
      ))}
    </div>
  )
}
