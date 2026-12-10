import { useEffect, useRef, useState } from 'react'
import { Flag, Loader2, Mic, MicOff, Pause, Play, Square, X, FileAudio, RotateCcw, RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { navigate } from '@/lib/app'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MIC_MESSAGES, isIOS } from './capture'
import { RATES, fmtTenths, fmtTime } from './logic'
import { closePlayer, playerTime, setRate, skipBy, togglePlay, usePlayer } from './player'
import {
  insertCurrentIntoDoc,
  markExplained,
  markMemo,
  pauseMemo,
  recElapsed,
  resumeMemo,
  setMicAsk,
  stopMemo,
  useDocSink,
  useMicAsk,
  useRec,
} from './store'
import { LiveWave } from './Wave'

/* Lớp nổi toàn ứng dụng: thanh ghi âm (giữ khi chuyển trang), trình phát mini, hộp thoại quyền micro. */

export default function AudioLayer({ onRecordingsPage }: { onRecordingsPage: boolean }) {
  const rec = useRec()
  const player = usePlayer()
  const showPlayer = !!player.memoId && !onRecordingsPage
  const recording = rec.status !== 'idle'
  // Báo đồng hồ tập trung nổi đo lại chỗ né (thanh này hiện/ẩn mà không đổi trang)
  useEffect(() => {
    window.dispatchEvent(new Event('focus-avoid'))
  }, [showPlayer, recording])
  return (
    <>
      <div
        data-focus-avoid
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] flex flex-col items-center gap-2 px-3"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        {showPlayer && <MiniPlayer />}
        {recording && <RecorderDock />}
      </div>
      <MicDialog />
    </>
  )
}

function Clock({ running }: { running: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const paint = () => ref.current && (ref.current.textContent = fmtTenths(recElapsed()))
    paint()
    if (!running) return
    const t = window.setInterval(paint, 100)
    return () => clearInterval(t)
  }, [running])
  return <span ref={ref} className="w-[4.2rem] shrink-0 font-mono text-sm font-medium tabular-nums" />
}

function RecorderDock() {
  const rec = useRec()
  const sink = useDocSink()
  const recording = rec.status === 'recording'
  const saving = rec.status === 'saving'
  const [inserted, setInserted] = useState(false)
  useEffect(() => setInserted(false), [rec.memoId])
  const canInsert = !!sink && !inserted && rec.pageId !== sink.pageId

  return (
    <div
      role="region"
      aria-label="Đang ghi âm"
      className="pointer-events-auto flex w-full max-w-[34rem] flex-col gap-1 rounded-2xl border bg-popover/95 px-2.5 py-2 text-popover-foreground shadow-float backdrop-blur-md"
    >
      <div className="flex items-center gap-2">
        <span className={cn('ml-1 size-2.5 shrink-0 rounded-full bg-red-500', recording && 'animate-pulse')} aria-hidden />
        <Clock running={recording} />
        <LiveWave active={recording} className="min-w-0 flex-1 justify-end overflow-hidden" />
        <Button
          variant="ghost"
          size="sm"
          className="gap-1 px-2"
          onClick={() => markMemo()}
          disabled={!recording}
          aria-label="Đánh dấu mốc"
          title={sink ? 'Đánh dấu mốc — chèn mốc thời gian vào chỗ con trỏ trong ghi chú' : 'Đánh dấu mốc quan trọng'}
        >
          <Flag />
          {rec.marks.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{rec.marks.length}</span>}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => (recording ? pauseMemo() : resumeMemo())}
          disabled={saving}
          aria-label={recording ? 'Tạm dừng ghi' : 'Ghi tiếp'}
          title={recording ? 'Tạm dừng' : 'Ghi tiếp'}
        >
          {recording ? <Pause className="fill-current" /> : <span className="size-3 rounded-full bg-red-500" />}
        </Button>
        <button
          onClick={stopMemo}
          disabled={saving}
          className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-foreground/15 transition-transform active:scale-95 disabled:opacity-60"
          aria-label="Dừng và lưu"
          title="Dừng và lưu"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-3.5 fill-red-500 text-red-500" />}
        </button>
      </div>
      {(rec.interrupted || canInsert || rec.live) && (
        <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
          {rec.interrupted ? (
            <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
              <MicOff className="size-3.5" /> Đã tạm dừng khi bạn rời Mực — bấm ● để ghi tiếp.
            </span>
          ) : rec.live ? (
            <span className="line-clamp-1 italic">{rec.live}</span>
          ) : (
            <span className="truncate">{isIOS() ? 'Giữ màn hình mở trong lúc ghi.' : 'Viết ghi chú thoải mái — bản ghi vẫn chạy khi bạn chuyển trang.'}</span>
          )}
          {canInsert && (
            <button
              onClick={() => insertCurrentIntoDoc() && setInserted(true)}
              className="ml-auto flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-foreground hover:bg-accent"
            >
              <FileAudio className="size-3.5" /> Chèn vào ghi chú
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function MiniPlayer() {
  const p = usePlayer()
  const bar = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const paint = () => {
      const t = playerTime()
      if (bar.current) bar.current.style.width = `${Math.min(100, (t / Math.max(1, p.dur)) * 100)}%`
      if (time.current) time.current.textContent = `${fmtTime(t - p.range.a)} / ${fmtTime(p.range.b - p.range.a)}`
    }
    paint()
    if (!p.playing) return
    let raf = 0
    const loop = () => {
      paint()
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [p.playing, p.dur, p.range.a, p.range.b, p.memoId])
  const nextRate = () => setRate(RATES[(RATES.indexOf(p.rate as (typeof RATES)[number]) + 1) % RATES.length] ?? 1)

  return (
    <div className="pointer-events-auto relative flex w-full max-w-[30rem] items-center gap-1.5 overflow-hidden rounded-2xl border bg-popover/95 py-1.5 pr-1.5 pl-2 text-popover-foreground shadow-float backdrop-blur-md">
      <Button size="icon-sm" className="rounded-full" onClick={togglePlay} disabled={p.loading || p.failed} aria-label={p.playing ? 'Tạm dừng' : 'Phát'}>
        {p.loading ? <Loader2 className="animate-spin" /> : p.playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={() => skipBy(-15_000)} aria-label="Lùi 15 giây" title="Lùi 15 giây">
        <RotateCcw />
      </Button>
      <button onClick={() => navigate(`/recordings?m=${p.memoId}`)} className="min-w-0 flex-1 text-left" title="Mở trong Ghi âm">
        <span className="block truncate text-sm font-medium">{p.title || 'Bản ghi'}</span>
        <span ref={time} className="block text-[11px] tabular-nums text-muted-foreground" />
      </button>
      <Button variant="ghost" size="icon-sm" onClick={() => skipBy(15_000)} aria-label="Tới 15 giây" title="Tới 15 giây">
        <RotateCw />
      </Button>
      <button
        onClick={nextRate}
        className="h-7 w-10 shrink-0 rounded-md text-xs font-medium tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label={`Tốc độ ${p.rate}×`}
        title="Đổi tốc độ phát"
      >
        {p.rate}×
      </button>
      <Button variant="ghost" size="icon-sm" onClick={closePlayer} aria-label="Đóng trình phát">
        <X />
      </Button>
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground/10">
        <div ref={bar} className="h-full bg-ink" />
      </div>
    </div>
  )
}

/** Giải thích trước khi xin quyền micro (lần đầu) và hướng dẫn mở lại khi đã bị chặn */
function MicDialog() {
  const ask = useMicAsk()
  const close = () => setMicAsk(null)
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-1 grid size-10 place-items-center rounded-full bg-ink-soft text-ink">{ask?.error ? <MicOff className="size-5" /> : <Mic className="size-5" />}</div>
          <DialogTitle>{ask?.error ? 'Micro đang bị chặn' : 'Cho Mực dùng micro?'}</DialogTitle>
          <DialogDescription className="leading-relaxed">
            {ask?.error
              ? MIC_MESSAGES[ask.error]
              : 'Mực cần micro để ghi âm. Bản ghi được lưu trên máy bạn và chỉ đồng bộ vào tài khoản của bạn — không gửi cho ai khác. Trình duyệt sẽ hỏi quyền ngay sau đây.'}
          </DialogDescription>
        </DialogHeader>
        {!ask?.error && isIOS() && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Trên iPhone/iPad, ghi âm sẽ dừng khi khoá màn hình hoặc chuyển sang app khác. Mực giữ màn hình sáng trong lúc ghi và lưu lại phần đã ghi nếu bị ngắt.
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            {ask?.error ? 'Đóng' : 'Để sau'}
          </Button>
          {!ask?.error && (
            <Button
              onClick={() => {
                const go = ask?.onAllow
                markExplained()
                close()
                go?.()
              }}
            >
              <Mic /> Cho phép và ghi
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
