import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, Coffee, Maximize2, Minus, Pause, Play, Plus, Square, X } from 'lucide-react'
import { goFocus, openPage, readLocal, useRoute, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Plant } from './Plant'
import { ClockEdit } from './ClockEdit'
import { FocusAnnouncer } from './FocusAnnouncer'
import { addMinutes, elapsed, giveUp, pauseFocus, progress, remaining, resumeFocus, setRemainingMinutes, skipBreak, stopStopwatch, useFocus, useNow, STOPWATCH_MIN } from './store'

/* Hẹn giờ nổi: đi theo bạn qua mọi trang, kéo đặt ở đâu cũng được (nhớ vị trí),
 * thu gọn thành viên thuốc nhỏ hoặc mở rộng để điều khiển. */

export const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}

type Pos = { right: number; bottom: number }
const POS_KEY = 'fn:focus-pos'
const MARGIN = 12

/** Vùng an toàn (tai thỏ, thanh home) tính bằng px: env() chỉ đọc được qua CSS nên đo bằng một phần tử tạm */
function safeInsets() {
  const el = document.createElement('div')
  el.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  document.body.appendChild(el)
  const cs = getComputedStyle(el)
  const r = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 }
  el.remove()
  return r
}
/** Kẹp vị trí (tính từ góc phải dưới) để ô hẹn giờ không chui dưới thanh home / tai thỏ */
function clampTo(p: Pos, w: number, h: number, s = safeInsets()): Pos {
  return {
    right: Math.min(Math.max(MARGIN + s.r, p.right), window.innerWidth - w - MARGIN - s.l),
    bottom: Math.min(Math.max(MARGIN + s.b, p.bottom), window.innerHeight - h - MARGIN - s.t),
  }
}

export function FocusWidget({ hidden }: { hidden?: boolean }) {
  return (
    <>
      <FocusAnnouncer />
      <FloatingTimer hidden={hidden} />
    </>
  )
}

function FloatingTimer({ hidden }: { hidden?: boolean }) {
  const { s } = useFocus()
  const active = s.phase !== 'idle'
  const now = useNow(active && !hidden)
  const [open, setOpen] = useState(() => localStorage.getItem(POS_KEY + ':open') === '1')
  const [pos, setPos] = useState<Pos>(() => readLocal(POS_KEY, { right: 20, bottom: 20 }))
  const [confirm, setConfirm] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // Lúc kéo chỉ dịch bằng transform (GPU), không render lại React; thả tay mới ghi vị trí
  const drag = useRef<{ id: number; x: number; y: number; r: number; b: number; w: number; h: number; safe: ReturnType<typeof safeInsets>; moved: boolean; next: Pos; raf: number } | null>(null)

  const setOpenSaved = (o: boolean) => {
    setOpen(o)
    localStorage.setItem(POS_KEY + ':open', o ? '1' : '0')
  }

  // Giữ ô hẹn giờ trong màn hình khi đổi kích thước cửa sổ / mở rộng
  const clampPos = useCallback((p: Pos): Pos => {
    const el = ref.current
    return clampTo(p, el?.offsetWidth ?? 200, el?.offsetHeight ?? 56)
  }, [])
  useLayoutEffect(() => {
    if (!active || hidden) return
    setPos((p) => clampPos(p))
  }, [open, active, hidden, clampPos])
  useEffect(() => {
    const on = () => setPos((p) => clampPos(p))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [clampPos])

  // Né thanh đáy (hộp bút sổ viết tay, nút chấm điểm Ôn tập, thanh ghi âm…): phần tử đánh dấu [data-focus-avoid].
  // Chỉ đo khi đổi trang / kích thước / vị trí hoặc khi có sự kiện 'focus-avoid', không theo dõi DOM liên tục (tránh tốn khi gõ).
  const route = useRoute()
  const [avoid, setAvoid] = useState(0)
  useEffect(() => {
    if (!active || hidden) return
    const measure = () => {
      const me = ref.current?.getBoundingClientRect()
      if (!me) return
      // vị trí ngang theo pos (bỏ qua transform lúc kéo)
      const left = window.innerWidth - pos.right - me.width
      const right = window.innerWidth - pos.right
      let h = 0
      document.querySelectorAll<HTMLElement>('[data-focus-avoid]').forEach((bar) => {
        // thanh có thể rộng hết màn (lớp bọc trong suốt) → xét va chạm theo các phần tử con, đo chiều cao theo cả thanh
        const hit = Array.from(bar.children).some((c) => {
          const r = c.getBoundingClientRect()
          return r.height && r.width && r.left < right && r.right > left
        })
        if (hit) h = Math.max(h, window.innerHeight - bar.getBoundingClientRect().top)
      })
      setAvoid(h)
    }
    // đo ngay và đo lại sau khi thanh chạy xong hiệu ứng / trang nạp lười xong
    let timers: number[] = []
    const schedule = () => {
      timers.forEach(clearTimeout)
      measure()
      timers = [window.setTimeout(measure, 400), window.setTimeout(measure, 1500)]
    }
    schedule()
    window.addEventListener('resize', measure)
    window.addEventListener('focus-avoid', schedule)
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('resize', measure)
      window.removeEventListener('focus-avoid', schedule)
    }
  }, [route, active, hidden, open, pos.right])

  if (!active || hidden) return null
  const bottom = avoid ? Math.min(Math.max(pos.bottom, avoid + 8), window.innerHeight - (ref.current?.offsetHeight ?? 56) - MARGIN) : pos.bottom

  const isBreak = s.phase === 'break'
  const stopwatch = s.mode === 'stopwatch' && !isBreak
  const shown = stopwatch ? elapsed(s, now) : remaining(s, now)
  const p = progress(s, now)
  const paused = !!s.pausedAt

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input')) return
    const el = e.currentTarget as HTMLElement
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, r: pos.right, b: bottom, w: el.offsetWidth, h: el.offsetHeight, safe: safeInsets(), moved: false, next: pos, raf: 0 }
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* bỏ qua */
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 4) return
      d.moved = true
      ref.current?.classList.add('dragging')
    }
    d.next = clampTo({ right: d.r - dx, bottom: d.b - dy }, d.w, d.h, d.safe)
    if (d.raf) return
    d.raf = requestAnimationFrame(() => {
      d.raf = 0
      if (ref.current) ref.current.style.transform = `translate3d(${d.r - d.next.right}px, ${d.b - d.next.bottom}px, 0)`
    })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    cancelAnimationFrame(d.raf)
    if (d.moved) {
      const el = ref.current
      flushSync(() => setPos(d.next))
      if (el) {
        el.style.transform = ''
        el.classList.remove('dragging')
      }
      writeLocal(POS_KEY, d.next)
    } else if (!open) setOpenSaved(true)
  }

  const ring = (
    <ProgressRing p={p} size={open ? 132 : 40} stroke={open ? 5 : 3} tone={isBreak ? 'break' : paused ? 'paused' : 'focus'}>
      {isBreak ? (
        <Coffee className={cn('text-amber-700 dark:text-amber-400', open ? 'size-10' : 'size-4')} />
      ) : (
        <Plant kind={s.plant} p={p} ground={open} tight={!open} className={open ? 'size-[108px]' : 'size-7'} />
      )}
    </ProgressRing>
  )

  return (
    <>
      <div
        ref={ref}
        role="timer"
        aria-label={isBreak ? 'Giờ nghỉ' : 'Hẹn giờ tập trung'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ right: pos.right, bottom }}
        className={cn(
          'fixed z-[60] touch-none select-none border [body:has([data-slot=dialog-content],[data-slot=alert-dialog-content])_&]:invisible [&.dragging]:cursor-grabbing [&.dragging]:shadow-float [&.dragging]:will-change-transform bg-popover/95 text-popover-foreground shadow-float backdrop-blur-md',
          'animate-in fade-in-0 zoom-in-95 duration-200',
          open ? 'w-72 cursor-grab rounded-2xl p-4 active:cursor-grabbing' : 'flex cursor-grab items-center gap-2 rounded-full py-1 pr-1.5 pl-1 active:cursor-grabbing',
        )}
      >
        {!open ? (
          <>
            {ring}
            <div className="min-w-0 leading-tight">
              <div className={cn('font-mono text-[15px] font-semibold tabular-nums', paused && 'text-muted-foreground')}>{fmtClock(shown)}</div>
              <div className="max-w-28 truncate text-[10.5px] text-muted-foreground">{isBreak ? 'Đang nghỉ' : paused ? 'Tạm dừng' : s.label || 'Tập trung'}</div>
            </div>
            {!isBreak && (
              <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={paused ? resumeFocus : pauseFocus} aria-label={paused ? 'Tiếp tục' : 'Tạm dừng'}>
                {paused ? <Play className="fill-current" /> : <Pause className="fill-current" />}
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={() => setOpenSaved(true)} aria-label="Mở rộng">
              <ChevronDown className="rotate-180" />
            </Button>
          </>
        ) : (
          <div className="flex flex-col items-center">
            <div className="flex w-full items-center justify-between">
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', isBreak ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-ink-soft text-ink')}>
                {isBreak ? 'Giờ nghỉ' : stopwatch ? 'Bấm giờ' : 'Tập trung'}
              </span>
              <div className="flex">
                <Button variant="ghost" size="icon-xs" onClick={goFocus} aria-label="Mở trang Tập trung" title="Mở trang Tập trung">
                  <Maximize2 />
                </Button>
                <Button variant="ghost" size="icon-xs" onClick={() => setOpenSaved(false)} aria-label="Thu gọn" title="Thu gọn">
                  <ChevronDown />
                </Button>
              </div>
            </div>
            <div className="mt-1">{ring}</div>
            <div className="mt-2 flex items-center gap-1">
              {!stopwatch && (
                <Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground" onClick={() => addMinutes(-5)} aria-label="Bớt 5 phút" title="Bớt 5 phút">
                  <Minus />
                </Button>
              )}
              <ClockEdit
                ms={shown}
                editable={!stopwatch}
                onCommit={setRemainingMinutes}
                className={cn('font-mono text-4xl font-semibold tracking-tight tabular-nums', paused && 'text-muted-foreground')}
              />
              {!stopwatch && (
                <Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground" onClick={() => addMinutes(5)} aria-label="Thêm 5 phút" title="Thêm 5 phút">
                  <Plus />
                </Button>
              )}
            </div>
            {s.label && (
              <button
                onClick={() => s.pageId && openPage(s.pageId)}
                className={cn('mt-0.5 max-w-full truncate text-sm text-muted-foreground', s.pageId && 'hover:text-foreground hover:underline')}
              >
                {s.label}
              </button>
            )}
            {stopwatch && elapsed(s, now) < STOPWATCH_MIN && (
              <p className="mt-1 text-center text-[11px] text-muted-foreground">Cần ít nhất 10 phút để cây lớn</p>
            )}
            {s.strict && !isBreak && <p className="mt-1 text-[11px] text-muted-foreground">Chế độ nghiêm: rời Mực quá 15 giây cây sẽ héo</p>}
            <div className="mt-3 flex w-full items-center gap-1.5">
              {isBreak ? (
                <Button variant="outline" className="flex-1" onClick={skipBreak}>
                  <X /> Bỏ qua giờ nghỉ
                </Button>
              ) : (
                <>
                  <Button className="flex-1" variant={paused ? 'default' : 'outline'} onClick={paused ? resumeFocus : pauseFocus}>
                    {paused ? <Play className="fill-current" /> : <Pause className="fill-current" />} {paused ? 'Tiếp tục' : 'Tạm dừng'}
                  </Button>
                  {stopwatch && (
                    <Button variant="outline" onClick={stopStopwatch} aria-label="Hoàn thành">
                      <Square className="fill-current" /> Xong
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" onClick={() => setConfirm(true)} aria-label="Bỏ cuộc" title="Bỏ cuộc">
                    <X />
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <GiveUpDialog open={confirm} onOpenChange={setConfirm} />
    </>
  )
}

export function GiveUpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Bỏ dở phiên này?</AlertDialogTitle>
          <AlertDialogDescription>Cây đang lớn sẽ bị héo và được ghi vào khu vườn. Chỉ còn một chút nữa thôi mà!</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Tiếp tục tập trung</AlertDialogCancel>
          <AlertDialogAction onClick={() => giveUp()} className="bg-destructive text-white hover:bg-destructive/90">
            Bỏ cuộc
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ProgressRing({
  p,
  size,
  stroke,
  tone,
  children,
}: {
  p: number
  size: number
  stroke: number
  tone: 'focus' | 'break' | 'paused'
  children?: React.ReactNode
}) {
  const r = (size - stroke) / 2
  const len = 2 * Math.PI * r
  const color = tone === 'break' ? '#f59e0b' : tone === 'paused' ? 'var(--muted-foreground)' : 'var(--ink)'
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={len}
          strokeDashoffset={len * (1 - p)}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>
      {children}
    </div>
  )
}
