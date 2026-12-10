import { useCallback, useEffect, useRef, useState } from 'react'
import { GraduationCap, MapPin } from 'lucide-react'
import type { PageMeta } from '@/db'
import { cn } from '@/lib/utils'
import { addDays, dayKey, hhmm, todayKey, WEEKDAYS, type FocusSession, type StudyEvent, type Task } from '@/lib/planner'
import { layoutColumns, snap, taskMinutes, taskStart } from '@/lib/schedule'
import { CheckCircle, toggleTask } from './shared'

/* Lưới giờ (khung Ngày / Tuần): kéo trên ô trống để tạo, kéo khối để đổi giờ/ngày, kéo mép dưới để đổi độ dài.
 * Chuột: kéo ngay. Cảm ứng: nhấn giữ rồi kéo (vuốt ngay vẫn cuộn). Việc ở khung “Chưa xếp giờ” cũng kéo vào được. */

export const HOUR = 52 // px mỗi giờ
const HOLD = 350

export interface Occ {
  e: StudyEvent
  at: number
}

export type DragKind = 'create' | 'move' | 'resize'
export interface DragInit {
  kind: DragKind
  /** khối đang kéo */
  occ?: Occ
  task?: Task
  /** khối từ ngoài lưới (khung việc chưa xếp giờ) */
  external?: boolean
  minutes: number
  label: string
  color?: string
}
export interface DragPreview {
  di: number
  startMin: number
  minutes: number
  init: DragInit
}
export interface DragCommit {
  init: DragInit
  /** ms bắt đầu mới */
  start: number
  minutes: number
}

interface Props {
  days: Date[]
  h0: number
  occ: Occ[]
  tasks: Task[]
  /** id việc cần làm nổi (mở từ trang Việc cần làm) */
  highlight?: string | null
  studied: FocusSession[]
  pages: Map<string, PageMeta>
  now: number
  onCreateClick: (start: number) => void
  onOpenEvent: (o: Occ) => void
  onOpenTask: (t: Task) => void
  onCommit: (c: DragCommit) => void
  /** cho khung bên ngoài bắt đầu kéo việc vào lưới */
  registerExternal?: (fn: (e: React.PointerEvent, init: DragInit) => void) => void
  scrollRef: React.RefObject<HTMLDivElement | null>
}

export function TimeGrid({ days, h0, occ, tasks, highlight, studied, pages, now, onCreateClick, onOpenEvent, onOpenTask, onCommit, registerExternal, scrollRef }: Props) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  const daysRef = useRef(days)
  daysRef.current = days
  const busy = useRef(false)

  const begin = useCallback(
    (e: React.PointerEvent, init: DragInit) => {
      if (e.button !== 0 || busy.current) return
      const touch = e.pointerType === 'touch'
      const x0 = e.clientX
      const y0 = e.clientY
      let x = x0
      let y = y0
      let active = false
      let timer = 0
      let raf = 0
      let last: DragPreview | null = null
      busy.current = true

      const pos = (px = x, py = y) => {
        const g = gridRef.current!.getBoundingClientRect()
        const n = daysRef.current.length
        const di = Math.max(0, Math.min(n - 1, Math.floor(((px - g.left) / g.width) * n)))
        const min = ((py - g.top) / HOUR) * 60 + h0 * 60
        return { di, min }
      }
      // điểm nắm trong khối (phút tính từ đầu khối) để khối không “nhảy” khi bắt đầu kéo
      let grab = 0
      let anchor = 0
      const compute = (): DragPreview => {
        const { di, min } = pos()
        if (init.kind === 'create') {
          const a = snap(anchor, 15)
          const b = snap(min, 15)
          const startMin = Math.max(h0 * 60, Math.min(a, b))
          return { di: anchorDi, startMin, minutes: Math.max(15, Math.abs(b - a)), init }
        }
        if (init.kind === 'resize') {
          const s = init.occ ? minOfDay(init.occ.at) : minOfDay(taskStart(init.task!)!)
          return { di: anchorDi, startMin: s, minutes: Math.max(15, snap(min - s, 15)), init }
        }
        const startMin = Math.max(0, Math.min(24 * 60 - init.minutes, snap(min - grab, 15)))
        return { di, startMin, minutes: init.minutes, init }
      }
      let anchorDi = 0

      const tick = () => {
        if (!active) return
        const next = compute()
        if (!last || next.di !== last.di || next.startMin !== last.startMin || next.minutes !== last.minutes) {
          last = next
          setPreview(next)
        }
        const sc = scrollRef.current
        if (sc) {
          const r = sc.getBoundingClientRect()
          const edge = 48
          if (y < r.top + edge) sc.scrollTop -= Math.ceil((r.top + edge - y) / 3)
          else if (y > r.bottom - edge) sc.scrollTop += Math.ceil((y - (r.bottom - edge)) / 3)
        }
        raf = requestAnimationFrame(tick)
      }
      const start = () => {
        active = true
        // neo theo điểm nhấn xuống (con trỏ có thể đã đi xa khi kéo nhanh)
        const p = pos(x0, y0)
        anchorDi = p.di
        anchor = p.min
        if (init.kind === 'move') {
          const s = init.external ? null : init.occ ? init.occ.at : taskStart(init.task!)
          grab = s === null ? 15 : Math.max(0, p.min - minOfDay(s))
        }
        if (touch) navigator.vibrate?.(8)
        document.body.classList.add('is-dragging')
        raf = requestAnimationFrame(tick)
      }
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return
        x = ev.clientX
        y = ev.clientY
        if (active) return
        const d = Math.hypot(x - x0, y - y0)
        if (touch && !init.external) {
          if (d > 8) end(false)
        } else if (d > 4) start()
      }
      const up = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(ev.type === 'pointerup')
      const touchMove = (ev: TouchEvent) => active && ev.preventDefault()
      const swallow = (ev: MouseEvent) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      function end(ok: boolean) {
        clearTimeout(timer)
        cancelAnimationFrame(raf)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        window.removeEventListener('touchmove', touchMove)
        busy.current = false
        if (!active) return
        active = false
        document.body.classList.remove('is-dragging')
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50)
        setPreview(null)
        if (ok) last = compute()
        // thả ngoài lưới (việc kéo từ khung bên) thì bỏ
        const g = gridRef.current?.getBoundingClientRect()
        const inside = g && x >= g.left && x <= g.right && y >= (scrollRef.current?.getBoundingClientRect().top ?? g.top) && y <= g.bottom
        if (!ok || !last || (init.external && !inside)) return
        const day = daysRef.current[last.di]
        const at = new Date(day)
        at.setHours(0, last.startMin, 0, 0)
        commitRef.current({ init, start: at.getTime(), minutes: last.minutes })
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
      window.addEventListener('touchmove', touchMove, { passive: false })
      if (touch && !init.external) timer = window.setTimeout(start, HOLD)
    },
    [h0, scrollRef],
  )

  useEffect(() => registerExternal?.(begin), [registerExternal, begin])

  /* Bàn phím thay cho kéo thả: Alt + ↑/↓ dời 15 phút, Alt + ←/→ dời một ngày,
   * Alt + Shift + ↑/↓ rút/kéo dài 15 phút. Mỗi lần bấm là một lần lưu (giống thả chuột). */
  const keyMove = (e: React.KeyboardEvent, init: DragInit, start: number) => {
    if (!e.altKey || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    e.stopPropagation()
    const id = init.occ?.e.id ?? init.task?.id
    if (id) refocus(`[data-kb-block="${id}"]`)
    const up = e.key === 'ArrowUp'
    const down = e.key === 'ArrowDown'
    if (e.shiftKey) {
      if (!up && !down) return
      const minutes = Math.max(15, init.minutes + (down ? 15 : -15))
      if (minutes !== init.minutes) commitRef.current({ init: { ...init, kind: 'resize' }, start, minutes })
      return
    }
    const d = new Date(start)
    if (up || down) d.setMinutes(d.getMinutes() + (down ? 15 : -15))
    else d.setDate(d.getDate() + (e.key === 'ArrowRight' ? 1 : -1))
    commitRef.current({ init, start: d.getTime(), minutes: init.minutes })
  }

  const today = todayKey()
  const totalH = 24 - h0
  return (
    <div className="relative flex" style={{ height: totalH * HOUR }}>
      <p id={MOVE_HINT_ID} className="sr-only">
        Alt cùng mũi tên lên xuống để dời 15 phút, trái phải để dời một ngày, thêm Shift để đổi độ dài.
      </p>
      <div className="w-12 shrink-0 sm:w-14">
        {Array.from({ length: totalH }, (_, i) => (
          <div key={i} className="relative" style={{ height: HOUR }}>
            <span className="absolute -top-2 right-2 text-[11px] text-muted-foreground tabular-nums">{i ? `${h0 + i}:00` : ''}</span>
          </div>
        ))}
      </div>
      <div ref={gridRef} className="relative flex min-w-0 flex-1">
        {days.map((d, di) => {
          const k = dayKey(d)
          const dayStart = d.getTime()
          const dayEnd = addDays(d, 1).getTime()
          const isToday = k === today
          const blocks = layoutColumns([
            ...occ.filter((o) => o.at >= dayStart && o.at < dayEnd).map((o) => ({ start: o.at, end: o.at + o.e.minutes * 60_000, o, t: null as Task | null })),
            ...tasks
              .filter((t) => t.due === k && t.dueTime)
              .map((t) => {
                const s = taskStart(t)!
                return { start: s, end: s + taskMinutes(t) * 60_000, o: null as Occ | null, t }
              }),
          ])
          const yOf = (t: number) => ((t - dayStart) / 3_600_000 - h0) * HOUR
          return (
            <div
              key={k}
              onPointerDown={(e) => e.target === e.currentTarget && begin(e, { kind: 'create', minutes: 60, label: 'Buổi học mới' })}
              onClick={(e) => {
                if (e.target !== e.currentTarget) return
                const mins = snap((e.nativeEvent.offsetY / HOUR) * 60, 30) + h0 * 60
                const at = new Date(d)
                at.setHours(0, Math.min(mins, 23 * 60), 0, 0)
                onCreateClick(at.getTime())
              }}
              className={cn('no-callout relative min-w-0 flex-1 cursor-cell border-l', isToday && 'bg-ink/[0.025]')}
              style={{ backgroundImage: `repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${HOUR}px)`, backgroundSize: `100% ${HOUR}px` }}
              role="group"
              aria-label={`${WEEKDAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`}
            >
              {studied
                .filter((s) => s.end > dayStart && s.start < dayEnd)
                .map((s) => (
                  <div
                    key={s.id}
                    className="pointer-events-none absolute right-0 w-1 rounded-full bg-emerald-500/70"
                    style={{ top: yOf(Math.max(s.start, dayStart)), height: Math.max(3, ((Math.min(s.end, dayEnd) - Math.max(s.start, dayStart)) / 3_600_000) * HOUR) }}
                    title={`Đã tập trung ${Math.round((s.end - s.start) / 60000)} phút${s.label ? ' · ' + s.label : ''}`}
                  />
                ))}
              {blocks.map(({ item, col, cols }) => {
                const top = yOf(item.start) + 1
                const h = Math.max(20, ((item.end - item.start) / 3_600_000) * HOUR - 2)
                const style = { top, height: h, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 6px)` }
                const dragging = preview && ((item.o && preview.init.occ?.e.id === item.o.e.id && preview.init.occ.at === item.o.at) || (item.t && preview.init.task?.id === item.t.id && !preview.init.external))
                if (item.o) {
                  const o = item.o
                  const exam = o.e.type === 'exam'
                  const study = o.e.type === 'study'
                  const page = o.e.pageId ? pages.get(o.e.pageId) : null
                  const past = o.at + o.e.minutes * 60_000 < now
                  return (
                    <button
                      key={o.e.id + o.at}
                      onClick={() => onOpenEvent(o)}
                      onPointerDown={(e) => begin(e, { kind: 'move', occ: o, minutes: o.e.minutes, label: o.e.title, color: o.e.color })}
                      onKeyDown={(e) => keyMove(e, { kind: 'move', occ: o, minutes: o.e.minutes, label: o.e.title, color: o.e.color }, o.at)}
                      aria-describedby={MOVE_HINT_ID}
                      data-kb-block={o.e.id}
                      className={cn(
                        'group/block absolute touch-manipulation overflow-hidden rounded-lg px-1.5 py-1 text-left text-[11.5px] leading-tight shadow-card transition-[box-shadow,opacity] hover:z-10 hover:shadow-pop',
                        study ? 'border border-dashed' : 'border-l-[3px]',
                        exam && 'ring-1 ring-inset',
                        past && 'opacity-60',
                        dragging && 'opacity-30',
                      )}
                      style={{
                        ...style,
                        background: `color-mix(in oklab, ${o.e.color} ${exam ? 26 : study ? 8 : 16}%, var(--background))`,
                        borderColor: o.e.color,
                        ['--tw-ring-color' as string]: `color-mix(in oklab, ${o.e.color} 45%, transparent)`,
                      }}
                    >
                      <div className="flex items-center gap-1 truncate font-semibold" style={{ color: `color-mix(in oklab, ${o.e.color} 70%, var(--foreground))` }}>
                        {exam && <GraduationCap className="size-3 shrink-0" />}
                        {h <= 32 && <span className="shrink-0 font-normal text-muted-foreground tabular-nums">{hhmm(o.at)}</span>}
                        <span className="truncate">{o.e.title || 'Buổi học'}</span>
                      </div>
                      {h > 32 && (
                        <div className="truncate text-muted-foreground tabular-nums">
                          {hhmm(o.at)} – {hhmm(o.at + o.e.minutes * 60_000)}
                        </div>
                      )}
                      {h > 48 && o.e.place && (
                        <div className="flex items-center gap-0.5 truncate text-muted-foreground">
                          <MapPin className="size-2.5 shrink-0" />
                          {o.e.place}
                        </div>
                      )}
                      {h > 64 && page && <div className="truncate text-muted-foreground">{page.title || 'Trang ghi chú'}</div>}
                      <ResizeHandle onPointerDown={(e) => (e.stopPropagation(), begin(e, { kind: 'resize', occ: o, minutes: o.e.minutes, label: o.e.title, color: o.e.color }))} />
                    </button>
                  )
                }
                const t = item.t!
                const done = t.status === 'done'
                return (
                  <div
                    key={t.id}
                    onClick={() => onOpenTask(t)}
                    onPointerDown={(e) => begin(e, { kind: 'move', task: t, minutes: taskMinutes(t), label: t.title })}
                    className={cn(
                      'group/block absolute flex cursor-pointer touch-manipulation gap-1.5 overflow-hidden rounded-lg border border-dashed border-ink/45 bg-ink-soft/60 px-1.5 py-1 text-[11.5px] leading-tight shadow-card transition-[box-shadow,opacity] hover:z-10 hover:shadow-pop',
                      done && 'opacity-55',
                      highlight === t.id && 'planner-flash z-10 ring-2 ring-ink',
                      dragging && 'opacity-30',
                    )}
                    style={style}
                  >
                    <div className="pt-px">
                      <CheckCircle size={13} done={done} priority={t.priority} onToggle={() => toggleTask(t)} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-baseline gap-1">
                        {/* Khối ngắn (≤ 30 phút) không đủ chỗ cho dòng giờ riêng → giờ đứng trước tên để vẫn đọc ra là khối có giờ */}
                        {h <= 32 && <span className="shrink-0 text-muted-foreground tabular-nums">{t.dueTime}</span>}
                        {/* Tên việc là nút thật cho bàn phím: Enter mở, Alt + mũi tên dời (không lồng checkbox vào trong nút) */}
                        <button
                          type="button"
                          data-kb-block={t.id}
                          aria-describedby={MOVE_HINT_ID}
                          onKeyDown={(e) => keyMove(e, { kind: 'move', task: t, minutes: taskMinutes(t), label: t.title }, taskStart(t)!)}
                          className={cn('truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring', done && 'line-through')}
                        >
                          {t.title}
                          {done && <span className="sr-only">, đã xong</span>}
                        </button>
                      </div>
                      {h > 32 && (
                        <div className="truncate text-muted-foreground tabular-nums">
                          {t.dueTime} – {hhmm(item.end)} · Việc
                        </div>
                      )}
                    </div>
                    <ResizeHandle onPointerDown={(e) => (e.stopPropagation(), begin(e, { kind: 'resize', task: t, minutes: taskMinutes(t), label: t.title }))} />
                  </div>
                )
              })}
              {preview && preview.di === di && (
                <div
                  className="pointer-events-none absolute inset-x-0.5 z-20 rounded-lg border-2 border-ink bg-ink-soft px-1.5 py-1 text-[11.5px] leading-tight font-medium text-ink shadow-pop"
                  style={{ top: (preview.startMin / 60 - h0) * HOUR + 1, height: Math.max(18, (preview.minutes / 60) * HOUR - 2) }}
                >
                  <div className="truncate">{preview.init.kind === 'create' ? 'Buổi học mới' : preview.init.label}</div>
                  <div className="tabular-nums opacity-80">
                    {fmtMin(preview.startMin)} – {fmtMin(preview.startMin + preview.minutes)}
                  </div>
                </div>
              )}
              {isToday && now >= dayStart && now < dayEnd && (
                <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: yOf(now) }}>
                  <span className="-ml-1 size-2 rounded-full bg-red-500" />
                  <span className="h-px flex-1 bg-red-500" />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ResizeHandle({ onPointerDown }: { onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <span
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize touch-none justify-center opacity-0 transition-opacity group-hover/block:opacity-100 [@media(hover:none)]:hidden"
      aria-hidden
    >
      <span className="mt-0.5 h-0.5 w-6 rounded-full bg-foreground/30" />
    </span>
  )
}

const MOVE_HINT_ID = 'timegrid-move-hint'

/** Khối dời bằng phím sẽ dựng lại ở chỗ mới (khoá React đổi) → trả focus về khối đó khi nó xuất hiện. */
export function refocus(selector: string, tries = 10) {
  const tick = (n: number) => {
    const cur = document.activeElement
    // focus vẫn còn trên khối cũ (khối không dựng lại) → thôi
    if (cur && cur !== document.body && cur.isConnected && cur.matches(selector)) return
    const el = document.querySelector<HTMLElement>(selector)
    if (el && (!cur || cur === document.body || !cur.isConnected)) return el.focus()
    if (n < tries) setTimeout(() => tick(n + 1), 50)
  }
  setTimeout(() => tick(0), 50)
}

const minOfDay = (t: number) => {
  const d = new Date(t)
  return d.getHours() * 60 + d.getMinutes()
}
const fmtMin = (m: number) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`
