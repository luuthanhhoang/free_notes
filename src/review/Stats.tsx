import { useEffect, useMemo, useRef, useState } from 'react'
import { navigate } from '@/lib/app'
import { cn } from '@/lib/utils'
import { DAY, dayNum, dayStart, retrievability } from './fsrs'
import { bucketOf, forecast, isLeechy, type Bucket } from './model'
import { logsSince, onLogsChanged, type LogRec } from './store'
import { BUCKET, StateBadge, fmtMinutes, fmtPct, summaryText, useReviewData } from './ui'

/* Thống kê: dự báo, bản đồ nhiệt, tỷ lệ nhớ, trạng thái thẻ, thẻ khó.
 * Nhật ký ôn chỉ lưu trên máy này; trạng thái & dự báo đọc từ lịch trong thẻ nên đúng trên mọi máy. */

export function useLogs(years = 1) {
  const [logs, setLogs] = useState<LogRec[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let alive = true
    const load = () =>
      logsSince(Date.now() - years * 366 * DAY).then((l) => {
        if (!alive) return
        setLogs(l)
        setReady(true)
      })
    load()
    const off = onLogsChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [years])
  return { logs, ready }
}

const perDay = (logs: LogRec[]) => {
  const m = new Map<number, number>()
  for (const l of logs) m.set(dayNum(l.t), (m.get(dayNum(l.t)) ?? 0) + 1)
  return m
}

/** Số ngày liên tiếp có ôn, tính tới hôm nay (hoặc hôm qua nếu hôm nay chưa ôn) */
export function streakOf(logs: LogRec[], now = Date.now()) {
  const days = perDay(logs)
  let d = dayNum(now)
  if (!days.has(d)) d--
  let n = 0
  while (days.has(d)) n++, d--
  return n
}
function longestStreak(logs: LogRec[]) {
  const days = [...perDay(logs).keys()].sort((a, b) => a - b)
  let best = 0
  let run = 0
  for (let i = 0; i < days.length; i++) {
    run = i && days[i] === days[i - 1] + 1 ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

const fmtDay = (n: number) => new Date(dayStart(n)).toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric' })

/** Bản đồ nhiệt: mỗi ô một ngày, đậm dần theo số lượt ôn (một sắc tím mực) */
export function Heatmap({ logs, weeks }: { logs: LogRec[]; weeks: number }) {
  const days = useMemo(() => perDay(logs), [logs])
  const today = dayNum(Date.now())
  // cột cuối là tuần hiện tại; hàng 0 = thứ Hai
  const dow = (new Date(dayStart(today)).getDay() + 6) % 7
  const first = today - dow - (weeks - 1) * 7
  const max = Math.max(1, ...days.values())
  const step = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [weeks])
  const [hover, setHover] = useState<number | null>(null)
  const cols = Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => first + w * 7 + d))
  return (
    <div>
      <div ref={scroller} className="thin-scroll overflow-x-auto pb-1">
        <div className="flex w-max gap-[3px]" onMouseLeave={() => setHover(null)}>
          {cols.map((col, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {col.map((d) => {
                const n = days.get(d) ?? 0
                return (
                  <div
                    key={d}
                    onMouseEnter={() => setHover(d)}
                    title={d > today ? undefined : `${fmtDay(d)}: ${n} lượt`}
                    className={cn(
                      'size-[11px] rounded-[3px]',
                      d > today ? 'opacity-0' : ['bg-muted', 'bg-ink/25', 'bg-ink/45', 'bg-ink/70', 'bg-ink'][step(n)],
                      d === today && 'ring-1 ring-foreground/30',
                      hover === d && 'ring-1 ring-foreground/60',
                    )}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="tabular-nums">{hover !== null && hover <= today ? `${fmtDay(hover)} · ${days.get(hover) ?? 0} lượt` : 'Rê chuột lên ô để xem'}</span>
        <span className="flex items-center gap-1">
          Ít
          {['bg-muted', 'bg-ink/25', 'bg-ink/45', 'bg-ink/70', 'bg-ink'].map((c) => (
            <span key={c} className={cn('size-[9px] rounded-[2px]', c)} />
          ))}
          Nhiều
        </span>
      </div>
    </div>
  )
}

/** Cột theo ngày, có chú thích khi rê chuột */
function Bars({ values, label }: { values: number[]; label: (i: number, v: number) => string }) {
  const max = Math.max(1, ...values)
  const [hover, setHover] = useState<number | null>(null)
  return (
    <div>
      <div className="flex h-36 items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
        {values.map((v, i) => (
          <div key={i} className="flex h-full flex-1 cursor-default items-end" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} title={label(i, v)}>
            <div
              className={cn('w-full rounded-t-[4px] transition-colors', v ? (hover === i ? 'bg-ink' : 'bg-ink/70') : 'bg-muted')}
              style={{ height: v ? `${Math.max(4, (v / max) * 100)}%` : 2 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>Hôm nay</span>
        <span className="text-foreground/80">{hover !== null ? label(hover, values[hover]) : `Nhiều nhất ${max} thẻ/ngày`}</span>
        <span>+{values.length - 1} ngày</span>
      </div>
    </div>
  )
}

function Tile({ n, label, sub }: { n: string; label: string; sub?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-card">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-heading text-2xl font-semibold tabular-nums">{n}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

function Card({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-2xl border bg-card p-5 shadow-card', className)}>
      <h2 className="text-sm font-medium">{title}</h2>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export default function Stats() {
  const { items } = useReviewData()
  const { logs, ready } = useLogs(1)
  const now = Date.now()
  const start = dayStart(dayNum(now))

  const s = useMemo(() => {
    const today = logs.filter((l) => l.t >= start)
    const month = logs.filter((l) => l.t >= now - 30 * DAY && !l.cram && l.st === 2)
    const week = logs.filter((l) => l.t >= now - 7 * DAY && !l.cram && l.st === 2)
    const ret = (ls: LogRec[]) => (ls.length ? ls.filter((l) => l.g > 1).length / ls.length : null)
    return {
      today: today.length,
      todayMs: today.reduce((a, l) => a + l.ms, 0),
      todayAgain: today.filter((l) => l.g === 1).length,
      ret30: ret(month),
      n30: month.length,
      ret7: ret(week),
      streak: streakOf(logs, now),
      longest: longestStreak(logs),
    }
  }, [logs, now, start])

  const cards = useMemo(() => {
    if (!items) return null
    const buckets: Record<Bucket, number> = { new: 0, learning: 0, young: 0, mature: 0, suspended: 0 }
    let rSum = 0
    let rN = 0
    for (const it of items) {
      buckets[bucketOf(it.sched)]++
      const r = !it.sched.susp && it.sched.st === 2 ? retrievability(it.sched, now) : null
      if (r !== null) (rSum += r), rN++
    }
    const hard = items
      .filter((it) => isLeechy(it.sched))
      .sort((a, b) => b.sched.lapses - a.sched.lapses || (b.sched.d ?? 0) - (a.sched.d ?? 0))
      .slice(0, 8)
    return { buckets, avgR: rN ? rSum / rN : null, hard, fc: forecast(items, now, 30) }
  }, [items, now])

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 pt-6 pb-24 sm:px-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile n={String(s.today)} label="Lượt ôn hôm nay" sub={s.today ? `${fmtMinutes(s.todayMs)} · sai ${s.todayAgain}` : 'Chưa ôn'} />
        <Tile n={s.ret30 === null ? '—' : fmtPct(s.ret30)} label="Tỷ lệ nhớ · 30 ngày" sub={s.n30 ? `trên ${s.n30} lượt ôn thẻ cũ` : 'Chưa đủ dữ liệu'} />
        <Tile n={cards?.avgR == null ? '—' : fmtPct(cards.avgR)} label="Ước tính đang nhớ" sub="trung bình mọi thẻ đã học" />
        <Tile n={`${s.streak} ngày`} label="Chuỗi ngày ôn" sub={`dài nhất ${s.longest} ngày`} />
      </div>

      <Card title="Số thẻ đến hạn trong 30 ngày tới" sub="Hôm nay gồm cả thẻ quá hạn. Tính từ lịch trong thẻ.">
        {cards ? <Bars values={cards.fc} label={(i, v) => `${i === 0 ? 'Hôm nay' : fmtDay(dayNum(now) + i)}: ${v} thẻ`} /> : <div className="h-36 animate-pulse rounded-lg bg-muted/60" />}
      </Card>

      <Card title="Số lượt ôn mỗi ngày · 12 tháng" sub="Nhật ký ôn lưu trên máy này.">
        {ready ? <Heatmap logs={logs} weeks={53} /> : <div className="h-28 animate-pulse rounded-lg bg-muted/60" />}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Thẻ theo trạng thái" sub="Nhớ lâu: khoảng cách từ 21 ngày.">
          {cards && <StateBar buckets={cards.buckets} />}
        </Card>
        <Card title="Thẻ hay sai" sub="Quên từ 2 lần hoặc độ khó cao — nên sửa lại cho dễ nhớ hơn.">
          {cards && cards.hard.length ? (
            <ul className="-mx-2 space-y-0.5">
              {cards.hard.map((it) => (
                <li key={it.key}>
                  <button onClick={() => navigate(`/review/browse?q=${encodeURIComponent(summaryText(it).slice(0, 40))}`, { replace: true })} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent">
                    <span className="min-w-0 flex-1 truncate">{summaryText(it)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">sai {it.sched.lapses} lần</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Chưa có thẻ nào hay sai.</p>
          )}
        </Card>
      </div>
    </div>
  )
}

function StateBar({ buckets }: { buckets: Record<Bucket, number> }) {
  const order: Bucket[] = ['new', 'learning', 'young', 'mature', 'suspended']
  const total = order.reduce((a, b) => a + buckets[b], 0) || 1
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
        {order
          .filter((b) => buckets[b])
          .map((b) => (
            <div key={b} className={cn('h-full', BUCKET[b].dot)} style={{ width: `${(buckets[b] / total) * 100}%` }} title={`${BUCKET[b].label}: ${buckets[b]}`} />
          ))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        {order.map((b) => (
          <div key={b} className="flex items-center justify-between gap-2">
            <dt>
              <StateBadge s={{ due: 0, ivl: b === 'mature' ? 30 : 1, ease: 2.5, reps: 0, lapses: 0, st: b === 'new' ? 0 : b === 'learning' ? 1 : 2, ...(b === 'suspended' ? { susp: 1 } : {}) }} className="text-sm text-foreground" />
            </dt>
            <dd className="text-muted-foreground tabular-nums">{buckets[b]}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

