import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ArrowUpRight, AudioLines, Pause, Play, X } from 'lucide-react'
import { navigate } from '@/lib/app'
import { cn } from '@/lib/utils'
import { fmtTime } from './logic'
import type { Memo } from './memos'
import { currentStamp, stampsOf, type Stamp } from './pageAudio'
import { playMemo, playerTime, togglePlay, usePlayer } from './player'
import { Wave } from './Wave'

/* Khung ghi âm bên cạnh trang (kiểu Notability): mỗi bản ghi một dải sóng có các mốc,
 * dưới là các dòng ghi chú đã viết lúc đang ghi — bấm để nghe đúng đoạn và cuộn tới dòng đó.
 * Khi đang phát, dòng ghi chú tương ứng được tô nhẹ. */

const LEAD = 1500

export default function PageTimeline({ editor, memos, stamps, onClose, sheet }: { editor: Editor; memos: Memo[]; stamps: Stamp[]; onClose: () => void; sheet?: boolean }) {
  return (
    <div className={cn('flex h-full min-h-0 flex-col', sheet && 'max-h-[60dvh]')}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <AudioLines className="size-4 text-ink" />
        <span className="text-sm font-medium">Ghi âm của trang</span>
        <button onClick={onClose} className="ml-auto grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Đóng khung ghi âm">
          <X className="size-4" />
        </button>
      </div>
      <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {memos.map((m) => (
          <MemoTrack key={m.id} memo={m} stamps={stampsOf(stamps, m.id)} editor={editor} />
        ))}
        <p className="text-xs leading-relaxed text-muted-foreground">
          Mẹo: trong lúc ghi âm, bấm cờ để chèn mốc vào chỗ đang gõ. Mỗi mốc là một điểm trên dải sóng.
        </p>
      </div>
    </div>
  )
}

function MemoTrack({ memo, stamps, editor }: { memo: Memo; stamps: Stamp[]; editor: Editor }) {
  const p = usePlayer()
  const active = p.memoId === memo.id
  const playing = active && p.playing
  const dur = active && p.dur ? p.dur : memo.duration
  const [cur, setCur] = useState(-1)

  // Theo dõi mốc đang phát (không cần mượt như dải sóng)
  useEffect(() => {
    if (!active) return setCur(-1)
    const tick = () => setCur(currentStamp(stamps, playerTime()))
    tick()
    if (!playing) return
    const t = window.setInterval(tick, 300)
    return () => clearInterval(t)
  }, [active, playing, stamps])

  // Tô dòng ghi chú ứng với mốc đang phát
  useEffect(() => {
    const s = stamps[cur]
    if (!s || !playing || editor.isDestroyed) return
    const el = lineEl(editor, s.pos)
    el?.classList.add('audio-line-now')
    return () => el?.classList.remove('audio-line-now')
  }, [cur, playing, stamps, editor])

  const jump = (s: Stamp) => {
    void playMemo(memo, Math.max(0, s.ms - LEAD))
    const el = lineEl(editor, s.pos)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <section>
      <div className="flex items-center gap-2.5">
        <button
          onClick={() => (active ? togglePlay() : playMemo(memo))}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95"
          aria-label={playing ? 'Tạm dừng' : `Phát ${memo.title}`}
        >
          {playing ? <Pause className="size-3.5 fill-current" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{memo.title}</div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {fmtTime(memo.trim ? memo.trim.end - memo.trim.start : memo.duration)} · {stamps.length} mốc
          </div>
        </div>
        <button
          onClick={() => navigate(`/recordings?m=${memo.id}`)}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Mở trong Ghi âm"
          title="Mở trong Ghi âm (tốc độ, lặp đoạn, cắt…)"
        >
          <ArrowUpRight className="size-4" />
        </button>
      </div>
      <Wave
        wave={active && p.wave ? p.wave : memo.wave}
        dur={dur}
        active={active}
        playing={playing}
        range={{ a: memo.trim?.start ?? 0, b: memo.trim?.end ?? memo.duration }}
        marks={stamps.map((s) => s.ms)}
        onSeek={(ms) => playMemo(memo, ms)}
        height={36}
        className="mt-2"
      />
      {stamps.length > 0 ? (
        <ol className="relative mt-2 space-y-0.5 border-l border-border pl-0">
          {stamps.map((s, i) => (
            <li key={`${s.pos}`}>
              <button
                onClick={() => jump(s)}
                className={cn(
                  'group/st relative -ml-px flex w-full items-start gap-2.5 rounded-r-lg border-l-2 border-transparent py-1.5 pr-2 pl-3 text-left transition-colors hover:bg-accent',
                  i === cur && 'border-ink bg-ink/[0.05]',
                )}
              >
                <span className={cn('mt-px shrink-0 font-mono text-[11px] font-semibold tabular-nums', i === cur ? 'text-ink' : 'text-muted-foreground group-hover/st:text-foreground')}>
                  {fmtTime(s.ms)}
                </span>
                <span className={cn('line-clamp-2 text-[13px] leading-snug', s.text ? 'text-foreground/85' : 'text-muted-foreground italic')}>{s.text || 'Mốc không kèm ghi chú'}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">Bản ghi này chưa có mốc trong trang.</p>
      )}
    </section>
  )
}

/** Phần tử khối chữ chứa mốc (đoạn, mục danh sách…) */
function lineEl(editor: Editor, pos: number): HTMLElement | null {
  try {
    const $p = editor.state.doc.resolve(pos)
    const dom = editor.view.nodeDOM($p.before($p.depth)) as HTMLElement | null
    return dom instanceof HTMLElement ? dom : null
  } catch {
    return null
  }
}
