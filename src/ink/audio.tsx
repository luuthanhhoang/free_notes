import { useCallback, useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { Loader2, Mic, Pause, Play, RotateCcw, Square, Trash2, X } from 'lucide-react'
import { db, type Recording } from '@/db'
import { fetchRemoteFile } from '@/sync/engine'
import { toast } from '@/lib/app'
import { audioExt, baseMime, isWebKit, pickRecordingMime, sniffAudioType } from './media'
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

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Safari 17+: báo hệ thống đang ghi/phát → âm thanh ra loa ngoài, không lí nhí ở loa thoại,
 *  và vẫn phát khi gạt nút im lặng */
function setAudioSession(type: 'play-and-record' | 'playback' | 'auto') {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (s) {
    try {
      s.type = type
    } catch {
      /* trình duyệt không cho đổi: bỏ qua */
    }
  }
}

/** Blob phát được trên Safari: đúng kiểu MIME (đoán từ nội dung nếu mất), nằm trong bộ nhớ
 *  chứ không trỏ vào IndexedDB (WebKit hay lỗi khi phát media thẳng từ Blob của IndexedDB) */
async function playableBlob(blob: Blob): Promise<Blob> {
  const buf = await blob.arrayBuffer()
  const type = sniffAudioType(new Uint8Array(buf.slice(0, 16))) ?? baseMime(blob.type || '', 'audio/mp4')
  return new Blob([buf], { type })
}

/** Ghi âm bằng micro; dừng → lưu tệp vào kho và trả về bản ghi */
export function useRecorder(onSaved: (r: Recording) => void) {
  const [state, setState] = useState<{ startedAt: number } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const rec = useRef<MediaRecorder | null>(null)
  const savedRef = useRef(onSaved)
  savedRef.current = onSaved

  useEffect(() => {
    if (!state) return
    const t = window.setInterval(() => setElapsed(Date.now() - state.startedAt), 250)
    return () => clearInterval(t)
  }, [state])

  const start = useCallback(async () => {
    if (rec.current) return
    if (!window.isSecureContext) {
      toast('Ghi âm chỉ chạy trên trang https:// (hoặc localhost).')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('Trình duyệt này chưa hỗ trợ ghi âm. Trên iPad hãy dùng Safari iPadOS 14.5 trở lên.')
      return
    }
    let stream: MediaStream
    try {
      setAudioSession('play-and-record')
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (err) {
      setAudioSession('auto')
      const name = (err as DOMException)?.name
      toast(
        name === 'NotAllowedError'
          ? 'Mực chưa được dùng micro. Trên iPad: Cài đặt › Safari › Micrô (hoặc chạm “aA” trên thanh địa chỉ › Cài đặt trang web) rồi chọn Cho phép.'
          : name === 'NotFoundError'
            ? 'Không tìm thấy micro trên thiết bị này.'
            : 'Không mở được micro (có thể ứng dụng khác đang dùng). Thử lại nhé.',
      )
      return
    }
    const webkit = isWebKit()
    const mime = pickRecordingMime((t) => MediaRecorder.isTypeSupported(t), webkit)
    let mr: MediaRecorder
    try {
      mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined)
    } catch {
      mr = new MediaRecorder(stream)
    }
    const chunks: Blob[] = []
    const startedAt = Date.now()
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data)
    }
    mr.onerror = () => toast('Ghi âm bị gián đoạn. Phần đã ghi vẫn được lưu.')
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      setAudioSession('auto')
      rec.current = null
      setState(null)
      setElapsed(0)
      const duration = Date.now() - startedAt
      if (duration < 1000 || !chunks.length) {
        if (duration >= 1000) toast('Không thu được âm thanh nào. Kiểm tra micro rồi thử lại.')
        return
      }
      const raw = new Blob(chunks, { type: chunks[0].type || mr.mimeType || mime })
      const head = new Uint8Array(await raw.slice(0, 16).arrayBuffer())
      const type = sniffAudioType(head) ?? baseMime(mr.mimeType || chunks[0].type || mime || '', webkit ? 'audio/mp4' : 'audio/webm')
      const blob = new Blob(chunks, { type })
      const fileId = nanoid(12)
      try {
        await db.files.add({ id: fileId, name: `ghi-am-${new Date(startedAt).toISOString().slice(0, 16)}.${audioExt(type)}`, type, size: blob.size, blob, createdAt: Date.now() })
      } catch (err) {
        console.error(err)
        toast('Không lưu được bản ghi (bộ nhớ trình duyệt đầy?).')
        return
      }
      savedRef.current({ id: nanoid(10), fileId, startedAt, duration })
    }
    // Safari ghi MP4: cắt lát theo giây có thể sinh tệp không phát được → để trình duyệt tự gom một lần
    if (webkit) mr.start()
    else mr.start(1000)
    rec.current = mr
    setState({ startedAt })
  }, [])

  const stop = useCallback(() => {
    if (rec.current?.state === 'recording') rec.current.stop()
  }, [])

  // Rời sổ khi đang ghi → vẫn lưu phần đã ghi
  useEffect(() => stop, [stop])

  return { recording: !!state, startedAt: state?.startedAt ?? 0, elapsed, start, stop }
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
}: {
  recordings: Recording[]
  recording: boolean
  elapsed: number
  onStart: () => void
  onStop: () => void
  onPlay: (r: Recording) => void
}) {
  if (recording) {
    return (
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
          onPlay={() => setPlaying(true)}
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
      <input
        type="range"
        min={0}
        max={Math.max(1, dur)}
        step={100}
        value={Math.min(t, dur)}
        onChange={(e) => {
          const v = Number(e.target.value)
          setT(v)
          if (audio.current) seek(audio.current, v)
        }}
        className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--ink)]"
        aria-label="Vị trí phát"
      />
      <span className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtTime(dur)}</span>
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
