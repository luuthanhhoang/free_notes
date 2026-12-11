import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  AudioLines,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCheck,
  Circle,
  FileText,
  Flame,
  GraduationCap,
  Layers,
  Sprout,
  Target,
} from 'lucide-react'
import { currentDbName, type PageMeta } from '@/db'
import { goCalendar, goFocus, goRecap, goReview, goTasks, navigate, openPage, pageTitle, readLocal, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollPage } from '@/components/ScrollPage'
import { PageIcon } from '@/components/shell'
import { dayKey, hhmm, useItems, WEEKDAYS, type FocusSession } from '@/lib/planner'
import { getPrefs } from '@/focus/store'
import { hm, hmShort } from '@/focus/stats'
import { BUILDING_NAMES, buildingFor, districtOf } from '@/focus/town/model'
import { useSubjectResolver } from '@/subjects/store'
import { useMemos } from '@/audio/memos'
import { fmtTime } from '@/audio/logic'
import { loadItems, logsSince, onLogsChanged, type LogRec } from '@/review/store'
import { forecast } from '@/review/model'
import { onCardsChanged } from '@/lib/flashcards'
import { buildRecap, noteKey, type DayBar, type Recap, type RecapPeriod, type SubjectSlice } from './model'

/* Tổng kết ngày / tuần: mọi số liệu tính lại từ dữ liệu sẵn có (việc, lịch, phiên tập trung, ghi âm,
 * trang, nhật ký ôn thẻ). Chỉ dòng tự nhận xét là được lưu thêm (trên máy này). */

const DAY = 86_400_000

function useReviewData(now: number) {
  const [logs, setLogs] = useState<LogRec[]>([])
  const [fc, setFc] = useState<number[]>([])
  useEffect(() => {
    let alive = true
    // 60 ngày: đủ cho chuỗi ngày học
    const load = () => logsSince(now - 60 * DAY).then((l) => alive && setLogs(l))
    const loadFc = () =>
      loadItems()
        .then((items) => alive && setFc(forecast(items, Date.now(), 2)))
        .catch(() => {})
    load()
    loadFc()
    const off1 = onLogsChanged(load)
    const off2 = onCardsChanged(loadFc)
    return () => {
      alive = false
      off1()
      off2()
    }
  }, [now])
  return { logs, forecast: fc }
}

export default function RecapPage({ period }: { period: RecapPeriod }) {
  const [now] = useState(() => Date.now())
  const sessions = useItems('focus')
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const events = useItems('event')
  const pages = usePages()
  const memos = useMemos()
  const { logs, forecast: fc } = useReviewData(now)
  const sr = useSubjectResolver()

  const recap = useMemo(() => {
    if (!sessions || !tasks || !events || !pages) return null
    const byId = new Map(pages.map((p) => [p.id, p]))
    const look = { tasks, lists: lists ?? [], events }
    return buildRecap({
      now,
      period,
      sessions,
      tasks,
      events,
      pages,
      memos: memos ?? [],
      logs,
      forecast: fc,
      goal: getPrefs().goal,
      subjectOf: (s: FocusSession) => {
        const sub = sr?.ofFocus(s)
        return sub ? { key: sub.folderId, name: pageTitle(byId.get(sub.folderId)), color: sub.color } : null
      },
      buildingOf: (s) => BUILDING_NAMES[buildingFor(s, districtOf(s, look).style)],
    })
  }, [now, period, sessions, tasks, lists, events, pages, memos, logs, fc, sr])

  const pageById = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages])
  const date = new Date(now)
  const dateLabel =
    period === 'day'
      ? cap(date.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }))
      : recap
        ? `${fmtDM(recap.from)} – ${fmtDM(recap.to - 1)}`
        : ''

  return (
    <ScrollPage>
      <div className="mx-auto w-full max-w-4xl px-5 pt-6 pb-24 sm:px-10 lg:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">{dateLabel}</p>
            <h1 className="mt-1 font-heading text-[2.1rem] leading-tight font-semibold tracking-[-0.015em] sm:text-[2.6rem]">
              {period === 'day' ? 'Tổng kết hôm nay' : 'Tổng kết tuần này'}
            </h1>
          </div>
          <div role="tablist" aria-label="Kỳ tổng kết" className="flex rounded-lg border bg-muted/50 p-0.5 text-sm">
            {(['day', 'week'] as const).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={period === p}
                onClick={() => goRecap(p, { replace: true })}
                className={cn('h-8 rounded-md px-3.5 transition-colors', period === p ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground')}
              >
                {p === 'day' ? 'Ngày' : 'Tuần'}
              </button>
            ))}
          </div>
        </div>

        {!recap ? (
          <div className="mt-10 grid gap-3 sm:grid-cols-4" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : (
          <Body recap={recap} period={period} pageById={pageById} />
        )}
      </div>
    </ScrollPage>
  )
}

function Body({ recap: r, period, pageById }: { recap: Recap; period: RecapPeriod; pageById: Map<string, PageMeta> }) {
  const delta = r.focus.minutes - r.focus.prevMinutes
  const prevLabel = period === 'day' ? 'hôm qua' : 'tuần trước'
  return (
    <>
      {/* Chuỗi ngày */}
      <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <span className={cn('flex h-7 items-center gap-1.5 rounded-full border px-2.5', r.streak.current ? 'bg-card shadow-card' : 'text-muted-foreground')}>
          <Flame className={cn('size-3.5', r.streak.current ? 'text-ink' : '')} />
          {r.streak.current ? (
            <>
              <span className="font-medium tabular-nums">{r.streak.current} ngày</span> học liên tiếp
            </>
          ) : (
            'Bắt đầu chuỗi ngày học từ hôm nay'
          )}
        </span>
        {period === 'week' && <span className="text-muted-foreground">Có học {r.streak.activeDays}/7 ngày</span>}
        {period === 'day' && !r.streak.activeToday && r.streak.current > 0 && <span className="text-muted-foreground">Học chút nữa để giữ chuỗi.</span>}
      </div>

      {/* Số liệu chính */}
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={<Sprout />} label="Tập trung" value={hmShort(r.focus.minutes)} sub={r.focus.prevMinutes || r.focus.minutes ? `${delta >= 0 ? '+' : '−'}${hmShort(Math.abs(delta))} so với ${prevLabel}` : 'Chưa có phiên nào'} onClick={goFocus} />
        <Stat icon={<CheckCheck />} label="Việc đã xong" value={String(r.tasks.done.length)} sub={r.tasks.open.length ? `Còn ${r.tasks.open.length} việc${r.tasks.overdue ? `, ${r.tasks.overdue} quá hạn` : ''}` : 'Không còn việc tồn'} onClick={() => goTasks()} />
        <Stat
          icon={<Layers />}
          label="Thẻ đã ôn"
          value={String(r.review.reviews)}
          sub={r.review.recall !== null ? `Nhớ ${Math.round(r.review.recall * 100)}% · ${r.review.cards} thẻ` : r.review.reviews ? `${r.review.cards} thẻ · ${r.review.newCards} thẻ mới` : 'Chưa ôn thẻ nào'}
          onClick={() => goReview()}
        />
        <Stat icon={<FileText />} label="Trang đã sửa" value={String(r.pages.edited.length)} sub={`${r.pages.created} trang mới · ${r.memos.length} ghi âm`} />
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Card title="Thời gian tập trung theo không gian" icon={<Target />}>
            <FocusChart r={r} period={period} />
          </Card>
          <Card title="Việc" icon={<CheckCheck />} more={() => goTasks()}>
            <div className="grid gap-4 sm:grid-cols-2">
              <TaskCol title="Đã xong" items={r.tasks.done.map((t) => ({ id: t.id, title: t.title, done: true }))} empty="Chưa xong việc nào." />
              <TaskCol title="Còn lại" items={r.tasks.open.map((t) => ({ id: t.id, title: t.title, hint: t.due! < dayKey(Date.now()) ? 'quá hạn' : undefined }))} empty="Không còn việc nào." />
            </div>
          </Card>
          <Card title="Trang đã sửa" icon={<FileText />}>
            {r.pages.edited.length ? (
              <ul className="-mx-1.5">
                {r.pages.edited.slice(0, 8).map((p) => (
                  <li key={p.id}>
                    <button onClick={() => openPage(p.id)} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-accent">
                      <PageIcon meta={pageById.get(p.id)} size={16} />
                      <span className="min-w-0 flex-1 truncate">{pageTitle(p)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{period === 'day' ? hhmm(p.updatedAt) : WEEKDAYS[new Date(p.updatedAt).getDay()]}</span>
                    </button>
                  </li>
                ))}
                {r.pages.edited.length > 8 && <li className="px-1.5 pt-1 text-xs text-muted-foreground">và {r.pages.edited.length - 8} trang khác</li>}
              </ul>
            ) : (
              <Empty>Chưa sửa trang nào.</Empty>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <Tomorrow r={r} />
          <Card title="Phố Mực" icon={<Sprout />} more={goFocus}>
            {r.buildings.total ? (
              <>
                <p className="text-sm">
                  <span className="font-semibold tabular-nums">{r.buildings.total}</span> công trình mới {period === 'day' ? 'hôm nay' : 'tuần này'}
                  {r.focus.withered > 0 && <span className="text-muted-foreground"> · {r.focus.withered} phiên bỏ dở</span>}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.buildings.kinds.map((k) => (
                    <span key={k.name} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                      {k.name} <span className="font-medium text-foreground tabular-nums">×{k.n}</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <Empty>Mỗi phiên tập trung xong dựng thêm một công trình.</Empty>
            )}
          </Card>
          <Card title="Ghi âm mới" icon={<AudioLines />} more={() => navigate('/recordings')}>
            {r.memos.length ? (
              <ul className="-mx-1.5">
                {r.memos.slice(0, 5).map((m) => (
                  <li key={m.id}>
                    <button onClick={() => navigate(`/recordings?m=${m.id}`)} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-accent">
                      <AudioLines className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{m.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{fmtTime(m.duration)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Chưa có bản ghi mới.</Empty>
            )}
          </Card>
          <Reflection period={period} from={r.from} />
        </div>
      </div>
    </>
  )
}

/* ---------- Biểu đồ tập trung (SVG tự vẽ) ---------- */

function FocusChart({ r, period }: { r: Recap; period: RecapPeriod }) {
  const subs = r.focus.bySubject
  if (!subs.length) return <Empty>Chưa có phiên tập trung nào {period === 'day' ? 'hôm nay' : 'tuần này'}.</Empty>
  const max = Math.max(...subs.map((s) => s.min))
  return (
    <div>
      {/* thanh ngang theo môn — tên ghi thẳng cạnh thanh */}
      <ul className="space-y-2.5">
        {subs.map((s) => (
          <li key={s.key} title={`${s.name}: ${hm(s.min)}`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(s) }} />
                <span className="truncate">{s.name}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{hm(s.min)}</span>
            </div>
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="mt-1 block h-1.5 w-full" aria-hidden>
              <rect width="100" height="4" rx="2" className="fill-muted" />
              <rect width={Math.max(2, (s.min / max) * 100)} height="4" rx="2" fill={colorOf(s)} />
            </svg>
          </li>
        ))}
      </ul>
      {period === 'week' && <WeekColumns days={r.focus.days} />}
    </div>
  )
}

const colorOf = (s: Pick<SubjectSlice, 'key' | 'color'>) => (s.key === '-' || !s.color ? 'color-mix(in oklch, var(--foreground) 28%, transparent)' : s.color)

function WeekColumns({ days }: { days: DayBar[] }) {
  const H = 96
  const max = Math.max(30, ...days.map((d) => d.min))
  const today = dayKey(Date.now())
  const W = 280
  const slot = W / 7
  const bw = Math.min(22, slot - 12)
  return (
    <div className="mt-5 border-t pt-4">
      <div className="eyebrow mb-2">Từng ngày</div>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="block h-auto w-full" role="img" aria-label="Phút tập trung từng ngày trong tuần">
        <line x1="0" x2={W} y1={H + 0.5} y2={H + 0.5} className="stroke-border" />
        {days.map((d, i) => {
          const x = i * slot + (slot - bw) / 2
          let y = H
          const isToday = dayKey(d.day) === today
          return (
            <g key={d.day}>
              <title>{`${WEEKDAYS[new Date(d.day).getDay()]}: ${hm(d.min)}`}</title>
              {/* vùng bắt chuột rộng hơn cột */}
              <rect x={i * slot} y="0" width={slot} height={H} fill="transparent" />
              {d.parts.map((p, k) => {
                const h = (p.min / max) * (H - 4)
                y -= h
                const top = k === d.parts.length - 1
                return (
                  <rect key={p.key} x={x} y={y + (k ? 0 : 0)} width={bw} height={Math.max(1, h - (k ? 2 : 0))} rx={top ? 3 : 0} fill={colorOf(p)}>
                    <title>{`${p.name}: ${hm(p.min)}`}</title>
                  </rect>
                )
              })}
              <text x={i * slot + slot / 2} y={H + 13} textAnchor="middle" className={cn('text-[9px]', isToday ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}>
                {WEEKDAYS[new Date(d.day).getDay()]}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/* ---------- Ngày mai ---------- */

function Tomorrow({ r }: { r: Recap }) {
  const t = r.tomorrow
  const todo = [...t.overdue, ...t.tasks]
  return (
    <section className="rounded-xl border bg-card p-4 shadow-card">
      <div className="flex items-center gap-2">
        <CalendarClock className="size-4 text-ink" />
        <h2 className="text-sm font-medium">Ngày mai · {cap(new Date(t.day).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' }))}</h2>
      </div>
      <ul className="mt-3 space-y-2.5 text-sm">
        <Line icon={<Target />}>
          Tập trung <span className="font-semibold">{hm(t.goal.minutes)}</span>
          <span className="block text-xs text-muted-foreground">{t.goal.reason}</span>
        </Line>
        <Line icon={<Layers />}>
          {t.cards ? (
            <>
              <span className="font-semibold tabular-nums">{t.cards}</span> lượt thẻ đến hạn ôn
            </>
          ) : (
            <span className="text-muted-foreground">Không có thẻ đến hạn</span>
          )}
        </Line>
        <Line icon={<CheckCheck />}>
          {todo.length ? (
            <>
              <span className="font-semibold tabular-nums">{todo.length}</span> việc cần làm{t.overdue.length ? ` (${t.overdue.length} việc dồn từ hôm nay)` : ''}
              <ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
                {todo.slice(0, 4).map((x) => (
                  <li key={x.id} className="truncate">
                    · {x.title}
                    {x.dueTime ? <span className="tabular-nums"> — {x.dueTime}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span className="text-muted-foreground">Chưa có việc nào hạn ngày mai</span>
          )}
        </Line>
        {t.classes.length > 0 && (
          <Line icon={<GraduationCap />}>
            {t.classes.length} buổi học
            <ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
              {t.classes.slice(0, 4).map((o) => (
                <li key={o.e.id + o.at} className="truncate">
                  <span className="tabular-nums">{hhmm(o.at)}</span> · {o.e.title}
                </li>
              ))}
            </ul>
          </Line>
        )}
        {t.exams.length > 0 && (
          <Line icon={<CalendarCheck />}>
            Lịch thi
            <ul className="mt-1 space-y-1">
              {t.exams.map((x) => (
                <li key={x.e.id + x.at} className="flex items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.e.title}</span>
                  <span className={cn('shrink-0 rounded-full px-2 py-px text-[11px] font-semibold tabular-nums', x.urgent ? 'bg-ink text-ink-foreground' : 'bg-muted text-foreground/70')}>{x.label}</span>
                </li>
              ))}
            </ul>
          </Line>
        )}
      </ul>
      <Button className="mt-4 w-full" onClick={() => goCalendar(dayKey(t.day))}>
        Lên kế hoạch ngày mai <ArrowRight />
      </Button>
    </section>
  )
}

/* ---------- Tự nhận xét (lưu trên máy này) ---------- */

const notesKey = () => `fn:recap-notes:${currentDbName}`

function Reflection({ period, from }: { period: RecapPeriod; from: number }) {
  const k = noteKey(period, from)
  const [text, setText] = useState(() => readLocal<Record<string, string>>(notesKey(), {})[k] ?? '')
  const [saved, setSaved] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => setText(readLocal<Record<string, string>>(notesKey(), {})[k] ?? ''), [k])
  const save = (v: string) => {
    const all = readLocal<Record<string, string>>(notesKey(), {})
    if (v.trim()) all[k] = v.trim()
    else delete all[k]
    writeLocal(notesKey(), all)
    setSaved(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaved(false), 1600)
  }
  return (
    <section className="rounded-xl border bg-card p-4 shadow-card">
      <label htmlFor="recap-note" className="flex items-center justify-between text-sm font-medium">
        {period === 'day' ? 'Hôm nay của bạn thế nào?' : 'Tuần này của bạn thế nào?'}
        <span className={cn('flex items-center gap-1 text-xs font-normal text-muted-foreground transition-opacity', saved ? 'opacity-100' : 'opacity-0')}>
          <Check className="size-3" /> Đã lưu
        </span>
      </label>
      <input
        id="recap-note"
        value={text}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => save(text)}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), e.preventDefault())}
        placeholder="Một dòng: điều làm tốt, điều muốn đổi…"
        className="mt-2 h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
      />
    </section>
  )
}

/* ---------- Mảnh nhỏ ---------- */

function Stat({ icon, label, value, sub, onClick }: { icon: ReactNode; label: string; value: string; sub: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={cn('rounded-xl border bg-card p-3.5 text-left shadow-card [&_svg]:size-3.5', onClick && 'transition-colors hover:border-foreground/20')}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1.5 font-heading text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div>
    </Tag>
  )
}

function Card({ title, icon, more, children }: { title: string; icon: ReactNode; more?: () => void; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2 [&>svg]:size-4 [&>svg]:text-muted-foreground">
        {icon}
        <h2 className="text-sm font-medium">{title}</h2>
        {more && (
          <button onClick={more} className="ml-auto grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Mở ${title}`}>
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

function TaskCol({ title, items, empty }: { title: string; items: { id: string; title: string; done?: boolean; hint?: string }[]; empty: string }) {
  return (
    <div>
      <div className="eyebrow mb-1.5">
        {title} <span className="tabular-nums">· {items.length}</span>
      </div>
      {items.length ? (
        <ul className="space-y-1 text-sm">
          {items.slice(0, 6).map((t) => (
            <li key={t.id} className="flex items-center gap-2">
              {t.done ? <Check className="size-3.5 shrink-0 text-emerald-700" /> : <Circle className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className={cn('min-w-0 flex-1 truncate', t.done && 'text-muted-foreground line-through decoration-foreground/20')}>{t.title}</span>
              {t.hint && <span className="shrink-0 text-[11px] text-destructive">{t.hint}</span>}
            </li>
          ))}
          {items.length > 6 && <li className="text-xs text-muted-foreground">và {items.length - 6} việc khác</li>}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  )
}

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-2.5 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const fmtDM = (t: number) => {
  const d = new Date(t)
  return `${d.getDate()}/${d.getMonth() + 1}`
}
