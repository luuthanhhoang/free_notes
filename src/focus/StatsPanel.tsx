import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { openPage, pageTitle, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { goSubject, useSubjectResolver } from '@/subjects/store'
import type { FocusSession, Task, TaskList } from '@/lib/planner'
import { Plant, PLANTS } from './Plant'
import {
  breakdown,
  buckets,
  goalDays,
  goldenHours,
  heatmap,
  hm,
  hmCompact,
  hmShort,
  hourProfile,
  periodLabel,
  periodRange,
  shiftPeriod,
  summarize,
  totals,
  UNLOCKS,
  type GroupBy,
  type Period,
  type Totals,
} from './stats'

/* Thống kê đầy đủ: theo ngày/tuần/tháng/năm, lùi/tiến kỳ, phân bổ theo nội dung/danh sách/thẻ/trang,
 * giờ vàng, bản đồ nhiệt cả năm và bộ sưu tập cây. */

const PERIODS: { id: Period; name: string }[] = [
  { id: 'day', name: 'Ngày' },
  { id: 'week', name: 'Tuần' },
  { id: 'month', name: 'Tháng' },
  { id: 'year', name: 'Năm' },
]
const GROUPS: { id: GroupBy; name: string }[] = [
  { id: 'label', name: 'Nội dung' },
  { id: 'list', name: 'Danh sách' },
  { id: 'tag', name: 'Thẻ' },
  { id: 'page', name: 'Trang' },
  { id: 'subject', name: 'Không gian' },
]

const card = 'focus-rise rounded-xl border bg-card p-5 shadow-card'

export function StatsPanel({ sessions, tasks, lists, goal, onTask }: { sessions: FocusSession[]; tasks?: Task[]; lists?: TaskList[]; goal: number; onTask?: (id: string) => void }) {
  const tot = useMemo(() => totals(sessions, goal), [sessions, goal])
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-label="Thống kê tập trung">
      <PeriodStats sessions={sessions} tasks={tasks} lists={lists} goal={goal} onTask={onTask} />
      {/* hai thẻ cùng hàng, cùng chiều cao */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        <Heatmap sessions={sessions} goal={goal} />
        <Collection sessions={sessions} tot={tot} />
      </div>
    </section>
  )
}

function Seg<T extends string>({ items, value, onChange, label }: { items: { id: T; name: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex rounded-full bg-muted p-0.5 text-xs" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={cn('rounded-full px-2.5 py-1 transition-all', value === it.id ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground')}
        >
          {it.name}
        </button>
      ))}
    </div>
  )
}

function PeriodStats({ sessions, tasks, lists, goal, onTask }: { sessions: FocusSession[]; tasks?: Task[]; lists?: TaskList[]; goal: number; onTask?: (id: string) => void }) {
  const pages = usePages()
  const [period, setPeriod] = useState<Period>('week')
  const [anchor, setAnchor] = useState(() => Date.now())
  const [group, setGroup] = useState<GroupBy>('label')
  const now = Date.now()
  const { from, to } = periodRange(period, anchor)
  const isCurrent = now >= from && now < to

  const bars = useMemo(() => buckets(sessions, period, anchor), [sessions, period, anchor])
  const sum = useMemo(() => summarize(sessions, from, to), [sessions, from, to])
  const prevSum = useMemo(() => {
    const p = periodRange(period, shiftPeriod(period, anchor, -1))
    return summarize(sessions, p.from, p.to)
  }, [sessions, period, anchor])
  const sr = useSubjectResolver()
  const subjectOf = useMemo(() => {
    if (!sr) return undefined
    const byId = new Map((pages ?? []).map((p) => [p.id, p]))
    return (x: FocusSession) => {
      const sub = sr.ofFocus(x)
      return sub ? { folderId: sub.folderId, color: sub.color, name: pageTitle(byId.get(sub.folderId)) } : null
    }
  }, [sr, pages])
  const slices = useMemo(() => breakdown(sessions, group, from, to, { tasks, lists, pages, pageTitle, subjectOf }), [sessions, group, from, to, tasks, lists, pages, subjectOf])
  const golden = useMemo(() => goldenHours(hourProfile(sessions, from, to)), [sessions, from, to])
  const reached = useMemo(() => (period === 'day' ? null : goalDays(sessions, goal, from, to)), [sessions, goal, from, to, period])

  const dayGoal = period === 'week' || period === 'month' ? goal : null
  const max = Math.max(dayGoal ?? 0, ...bars.map((b) => b.min), 1) * 1.08
  const H = 128
  const delta = prevSum.minutes ? Math.round(((sum.minutes - prevSum.minutes) / prevSum.minutes) * 100) : null
  const total = slices.reduce((n, s) => n + s.min, 0)

  return (
    <div className={cn(card, '@container min-w-0')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button onClick={() => setAnchor((a) => shiftPeriod(period, a, -1))} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Kỳ trước">
            <ChevronLeft className="size-4" />
          </button>
          <h3 className="min-w-28 text-center text-sm font-medium tabular-nums">{periodLabel(period, anchor, now)}</h3>
          <button
            onClick={() => setAnchor((a) => shiftPeriod(period, a, 1))}
            disabled={isCurrent}
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
            aria-label="Kỳ sau"
          >
            <ChevronRight className="size-4" />
          </button>
          {!isCurrent && (
            <button onClick={() => setAnchor(Date.now())} className="ml-1 rounded-md px-1.5 py-0.5 text-xs text-ink hover:bg-ink-soft">
              Về hiện tại
            </button>
          )}
        </div>
        <Seg items={PERIODS} value={period} onChange={(p) => setPeriod(p)} label="Kỳ thống kê" />
      </div>

      <div className="@4xl:grid @4xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @4xl:gap-8">
      <div className="min-w-0">
      {/* Số liệu chính */}
      <dl className="mt-4 grid grid-cols-2 gap-3 @lg:grid-cols-4 @4xl:grid-cols-2">
        <Stat label="Thời gian" value={hmCompact(sum.minutes)} sub={delta === null ? undefined : `${delta >= 0 ? '+' : ''}${delta}% so với kỳ trước`} subTone={delta === null ? undefined : delta >= 0 ? 'up' : 'down'} />
        <Stat label="Cây đã trồng" value={String(sum.grown)} sub={sum.withered ? `${sum.withered} cây héo` : undefined} />
        <Stat label="Tỉ lệ thành công" value={sum.successRate === null ? '—' : `${Math.round(sum.successRate * 100)}%`} sub={sum.longest ? `Phiên dài nhất ${hm(sum.longest)}` : undefined} />
        {period === 'day' ? (
          <Stat label="Mục tiêu" value={`${Math.min(100, Math.round((sum.minutes / Math.max(1, goal)) * 100))}%`} sub={`${sum.minutes}/${goal} phút`} />
        ) : (
          <Stat label="Ngày đạt mục tiêu" value={String(reached ?? 0)} sub={`${sum.activeDays} ngày có tập trung`} />
        )}
      </dl>

      {/* Biểu đồ cột */}
      <div className="relative mt-5" role="img" aria-label={`Biểu đồ phút tập trung ${periodLabel(period, anchor, now).toLowerCase()}`}>
        {dayGoal && (
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/30" style={{ bottom: `calc(${(dayGoal / max) * H}px + 20px)` }}>
            <span className="absolute -top-2 right-0 bg-card pl-1 text-[10px] text-ink/70">mục tiêu</span>
          </div>
        )}
        <div className={cn('flex items-end', bars.length > 12 ? 'gap-[3px]' : 'gap-2')}>
          {bars.map((b) => (
            <div key={b.key} className="group flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <div className="relative flex w-full items-end justify-center" style={{ height: H }}>
                {b.min > 0 && (
                  <span
                    className={cn(
                      'pointer-events-none absolute z-10 rounded bg-popover px-1 text-[10px] whitespace-nowrap text-muted-foreground tabular-nums opacity-0 shadow-card transition-opacity group-hover:opacity-100',
                      b.current && bars.length <= 12 && 'font-medium text-ink opacity-100 shadow-none bg-transparent',
                    )}
                    style={{ bottom: Math.max(4, (b.min / max) * H) + 3 }}
                  >
                    {hmShort(b.min)}
                  </span>
                )}
                <div
                  className={cn(
                    'w-full rounded-full transition-[height] duration-700',
                    bars.length > 12 ? 'max-w-3' : 'max-w-7',
                    dayGoal && b.min >= dayGoal ? 'bg-emerald-500 dark:bg-emerald-400' : b.current ? 'bg-ink' : b.min ? 'bg-ink/30' : 'bg-muted',
                  )}
                  style={{ height: Math.max(4, (b.min / max) * H) }}
                  title={`${b.label || b.key}: ${hm(b.min)}`}
                />
              </div>
              <span className={cn('h-3 text-[10.5px] leading-3 text-muted-foreground tabular-nums', b.current && 'font-semibold text-foreground')}>{b.label}</span>
            </div>
          ))}
        </div>
      </div>

      {golden && sum.minutes > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Giờ vàng: bạn tập trung nhiều nhất trong khoảng{' '}
          <b className="font-medium text-foreground tabular-nums">
            {golden.from}h – {golden.to}h
          </b>
          {period !== 'day' && ' — hãy xếp việc khó vào khung này.'}
        </p>
      )}

      </div>

      {/* Phân bổ */}
      <div className="mt-5 min-w-0 border-t pt-4 @4xl:mt-4 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-medium">Bạn dành thời gian cho</h4>
          <Seg items={GROUPS} value={group} onChange={setGroup} label="Nhóm theo" />
        </div>
        {slices.length ? (
          <>
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
              {slices.slice(0, 6).map((s, i) => (
                <div key={s.key} style={{ width: `${(s.min / total) * 100}%`, background: s.color ?? 'var(--ink)', opacity: s.color ? 1 : 1 - i * 0.14 }} className="h-full border-r border-card last:border-0" />
              ))}
            </div>
            <ul className="mt-3 grid gap-x-6 gap-y-1 @lg:grid-cols-2 @4xl:grid-cols-1">
              {slices.slice(0, 8).map((s, i) => {
                const clickable = s.pageId || s.subjectId || (s.taskId && onTask)
                return (
                  <li key={s.key}>
                    <button
                      disabled={!clickable}
                      onClick={() => (s.subjectId ? goSubject(s.subjectId) : s.pageId ? openPage(s.pageId) : s.taskId && onTask?.(s.taskId))}
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm enabled:hover:bg-accent"
                      title={s.subjectId ? 'Mở trang không gian' : s.pageId ? 'Mở trang' : s.taskId ? 'Tập trung tiếp cho việc này' : undefined}
                    >
                      <span className="size-2 shrink-0 rounded-full" style={{ background: s.color ?? 'var(--ink)', opacity: s.color ? 1 : Math.max(0.3, 1 - i * 0.14) }} />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{hm(s.min)}</span>
                      <span className="w-8 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{Math.round((s.min / total) * 100)}%</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">Chưa có phiên nào trong kỳ này.</p>
        )}
      </div>
      </div>
    </div>
  )
}

function Stat({ label, value, sub, subTone }: { label: string; value: string; sub?: string; subTone?: 'up' | 'down' }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2.5">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums">{value}</dd>
      {sub && <dd className={cn('truncate text-[11px] text-muted-foreground', subTone === 'up' && 'text-emerald-700 dark:text-emerald-400', subTone === 'down' && 'text-amber-700 dark:text-amber-400')}>{sub}</dd>}
    </div>
  )
}

/* ---------- Bản đồ nhiệt 1 năm ---------- */

const LEVEL = ['bg-muted', 'bg-ink/20', 'bg-ink/40', 'bg-ink/65', 'bg-ink']

function Heatmap({ sessions, goal }: { sessions: FocusSession[]; goal: number }) {
  const weeks = useMemo(() => heatmap(sessions, 53, goal), [sessions, goal])
  const active = weeks.flat().filter((c) => c.min > 0).length
  return (
    <div className={cn(card, 'flex min-w-0 flex-col')} style={{ animationDelay: '60ms' }}>
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">12 tháng qua</h3>
        <span className="text-xs text-muted-foreground">{active} ngày tập trung</span>
      </div>
      {/* dir=rtl: khung cuộn mặc định nằm ở tuần gần nhất (bên phải) */}
      <div dir="rtl" tabIndex={0} role="region" aria-label="Bản đồ nhiệt, cuộn ngang" className="thin-scroll mt-3 overflow-x-auto pb-1 focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none">
        <div dir="ltr" className="flex w-max gap-[3px]" role="img" aria-label="Bản đồ nhiệt số phút tập trung mỗi ngày">
          {weeks.map((w, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {w.map((c) => (
                <div key={c.key} title={c.future ? undefined : `${c.key.split('-').reverse().join('/')}: ${hm(c.min)}`} className={cn('size-[9px] rounded-[2px]', c.future ? 'bg-transparent' : LEVEL[c.level])} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-auto flex items-center justify-end gap-1 pt-2 text-[10px] text-muted-foreground">
        Ít
        {LEVEL.map((l) => (
          <span key={l} className={cn('size-[9px] rounded-[2px]', l)} />
        ))}
        Đạt mục tiêu
      </div>
    </div>
  )
}

/* ---------- Bộ sưu tập cây ---------- */

function Collection({ sessions, tot }: { sessions: FocusSession[]; tot: Totals }) {
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions) if (s.result === 'grown') m.set(s.plant, (m.get(s.plant) ?? 0) + 1)
    return m
  }, [sessions])
  const unlocked = PLANTS.filter((p) => {
    const u = UNLOCKS.find((x) => x.plant === p.id)
    return !u || u.progress(tot) >= 1
  }).length
  return (
    <div className={card} style={{ animationDelay: '120ms' }}>
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">Bộ sưu tập</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {unlocked}/{PLANTS.length} loài
        </span>
      </div>
      <ul className="mt-3 grid grid-cols-5 gap-1.5">
        {PLANTS.map((p) => {
          const u = UNLOCKS.find((x) => x.plant === p.id)
          const locked = !!u && u.progress(tot) < 1
          const n = counts.get(p.id) ?? 0
          return (
            <li
              key={p.id}
              title={locked ? `${p.name} — ${u!.need} (${u!.count(tot)})` : `${p.name}: ${n} cây`}
              className="relative flex flex-col items-center rounded-lg bg-muted/50 px-1 pt-1.5 pb-1"
            >
              <Plant kind={p.id} p={1} ground={false} tight className={cn('h-10 w-auto', locked && 'opacity-25 grayscale')} />
              {locked ? (
                <>
                  <Lock className="absolute top-1.5 right-1.5 size-3 text-muted-foreground" />
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-background">
                    <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, u!.progress(tot) * 100)}%` }} />
                  </div>
                </>
              ) : (
                <span className="mt-0.5 text-[10.5px] text-muted-foreground tabular-nums">{n}</span>
              )}
            </li>
          )
        })}
      </ul>
      {UNLOCKS.some((u) => u.progress(tot) < 1) && (
        <p className="mt-3 text-xs text-muted-foreground">
          Tiếp theo:{' '}
          {(() => {
            const u = UNLOCKS.filter((x) => x.progress(tot) < 1).sort((a, b) => b.progress(tot) - a.progress(tot))[0]
            return (
              <>
                <b className="font-medium text-foreground">{PLANTS.find((p) => p.id === u.plant)?.name}</b> — {u.need.toLowerCase()} ({u.count(tot)})
              </>
            )
          })()}
        </p>
      )}
    </div>
  )
}
