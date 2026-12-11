import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, FileText, Lock, MoonStar, Pause, Play, X } from 'lucide-react'
import { openPage, pageTitle, readLocal, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { useItems, type FocusSession, type PlantKind } from '@/lib/planner'
import { logsSince, onLogsChanged } from '@/review/store'
import { toneNow } from '../FocusScene'
import { setPrefs, useFocus, useNow } from '../store'
import { BUILDING_NAMES, focusedMinutes, isDormant, layoutTown, SEASON_NAMES, seasonOf, sessionsInMonth, tierOf, type Lookup } from './model'
import { levelAt, levelOf, REWARDS, timeline, titleOf, unlockedAtLevel, type Activity } from './progress'
import { Town } from './Town'

/* Phố Mực: mỗi phiên tập trung dựng một công trình; điểm, cấp, nhiệm vụ ngày/tuần, phần thưởng. */

const SKY: Record<string, string> = { dawn: '#f1e2d4', day: '#e3ece2', dusk: '#4a4466', night: '#121a2c', rest: '#e6ece2' }
const SEEN = 'fn:town-seen'

/** Lượt ôn thẻ (nhật ký trên máy) — chỉ cần thời điểm */
function useReviewTimes() {
  const [times, setTimes] = useState<number[]>([])
  useEffect(() => {
    let alive = true
    const load = () => logsSince(0).then((l) => alive && setTimes(l.map((r) => r.t)))
    load()
    const off = onLogsChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [])
  return times
}

export function TownPanel() {
  const sessions = useItems('focus')
  const tasks = useItems('task')
  const lists = useItems('tasklist')
  const events = useItems('event')
  const pages = usePages()
  const reviews = useReviewTimes()
  const { prefs } = useFocus()
  const now = useNow(true, 60_000)
  const today = new Date(now)
  const [ym, setYm] = useState<[number, number]>(() => [today.getFullYear(), today.getMonth()])
  const isCurrent = ym[0] === today.getFullYear() && ym[1] === today.getMonth()
  const [selected, setSelected] = useState<string | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('day')

  const activity: Activity = useMemo(() => ({ focus: sessions ?? [], tasks: tasks ?? [], reviews }), [sessions, tasks, reviews])
  const tl = useMemo(() => timeline(activity, now), [activity, now])
  const lv = levelOf(tl.total)
  const look: Lookup = useMemo(() => ({ tasks, lists, events }), [tasks, lists, events])

  const month = useMemo(() => sessionsInMonth(sessions ?? [], ym[0], ym[1]), [sessions, ym])
  const layout = useMemo(() => layoutTown(month, look, (s) => unlockedAtLevel(levelAt(tl.entries, s.end))), [month, look, tl.entries])
  const dormant = isCurrent && isDormant(sessions ?? [], now)
  const parkTrees = useMemo(() => {
    const kinds: PlantKind[] = []
    for (const s of month.slice().sort((a, b) => b.end - a.end)) if (s.result === 'grown' && !kinds.includes(s.plant)) kinds.push(s.plant)
    return kinds.slice(0, 8)
  }, [month])

  // Công trình mới nhất chưa xem → hoạt ảnh giàn giáo (chỉ trong ngày)
  const [freshId, setFreshId] = useState<string | null>(null)
  useEffect(() => {
    if (!isCurrent || !month.length) return
    const last = month.reduce((a, b) => (b.end > a.end ? b : a))
    if (readLocal<string | null>(SEEN, null) === last.id) return
    writeLocal(SEEN, last.id)
    if (Date.now() - last.end > 86_400_000) return
    setFreshId(last.id)
    const t = window.setTimeout(() => setFreshId(null), 3200)
    return () => clearTimeout(t)
  }, [month, isCurrent])

  // điện thoại: bản đồ rộng hơn màn hình → cuộn sẵn vào giữa
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
  }, [layout])

  const tone = toneNow(today.getHours())
  const season = seasonOf(ym[1])
  const sel = selected ? layout.buildings.find((b) => b.session.id === selected) : undefined
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const b of layout.buildings) if (b.kind !== 'ruin') m.set(b.district.key, (m.get(b.district.key) ?? 0) + 1)
    return m
  }, [layout])
  const built = layout.buildings.filter((b) => b.kind !== 'ruin').length
  const ruins = layout.buildings.length - built
  const step = (n: number) => {
    setSelected(null)
    setYm(([y, m]) => {
      const d = new Date(y, m + n, 1)
      return [d.getFullYear(), d.getMonth()]
    })
  }
  const dark = tone === 'night' || tone === 'dusk'

  return (
    <section className="focus-rise rounded-xl border bg-card p-4 shadow-card sm:p-5" aria-labelledby="town-title">
      {/* Đầu: tên phố, cấp, điểm */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 id="town-title" className="font-heading text-lg leading-tight">
            Phố Mực
          </h2>
          <p className="text-xs text-muted-foreground">Mỗi phiên tập trung dựng một công trình trong khu phố của không gian đó.</p>
        </div>
        <div className="flex min-w-56 flex-1 items-center gap-3 sm:max-w-sm" title={`${lv.into}/${lv.need} điểm tới cấp ${lv.level + 1}`}>
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-sm font-semibold text-ink-foreground tabular-nums" aria-label={`Cấp ${lv.level}`}>
            {lv.level}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium">{titleOf(lv.level)}</span>
              <span className="text-muted-foreground tabular-nums">
                {lv.into}/{lv.need} điểm
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={lv.into} aria-valuemax={lv.need} aria-label="Điểm kinh nghiệm tới cấp sau">
              <div className="h-full rounded-full bg-ink transition-[width] duration-700" style={{ width: `${lv.progress * 100}%` }} />
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => step(-1)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Tháng trước">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-24 text-center text-sm font-medium tabular-nums">{isCurrent ? 'Tháng này' : `Tháng ${ym[1] + 1}/${ym[0]}`}</span>
          <button onClick={() => step(1)} disabled={isCurrent} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30" aria-label="Tháng sau">
            <ChevronRight className="size-4" />
          </button>
          <button
            onClick={() => setPrefs({ reduceMotion: !prefs.reduceMotion })}
            aria-pressed={prefs.reduceMotion}
            className={cn('ml-1 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground', prefs.reduceMotion && 'bg-muted text-foreground')}
            title={prefs.reduceMotion ? 'Bật lại chuyển động' : 'Giảm chuyển động'}
            aria-label="Giảm chuyển động"
          >
            {prefs.reduceMotion ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        {/* Bản đồ */}
        <div className="min-w-0">
          <div className="relative overflow-hidden rounded-xl px-2 pt-2 pb-3 sm:px-6" style={{ background: SKY[tone] }}>
            <div className={cn('absolute top-2.5 left-3 z-10 flex items-center gap-2 text-[11px]', dark ? 'text-white/75' : 'text-black/55')}>
              <span>{SEASON_NAMES[season]}</span>
              <span aria-hidden>·</span>
              <span className="tabular-nums">
                {built} công trình{ruins ? ` · ${ruins} đổ nát` : ''}
              </span>
            </div>
            <div ref={scroller} className="thin-scroll -mx-2 overflow-x-auto px-2 pt-5 sm:mx-0 sm:px-0 sm:pt-3">
            <Town
              layout={layout}
              tone={tone}
              season={season}
              level={lv.level}
              dormant={dormant}
              parkTrees={parkTrees}
              selected={selected}
              onSelect={setSelected}
              freshId={freshId}
              still={prefs.reduceMotion}
              className="mx-auto max-h-[68vh] min-w-[34rem] sm:min-w-0"
            />
            </div>
            {!month.length && (
              <p className={cn('absolute inset-x-0 bottom-4 text-center text-sm', dark ? 'text-white/80' : 'text-black/60')}>
                {isCurrent ? 'Phố còn trống — phiên tập trung đầu tiên sẽ dựng ngôi nhà đầu tiên.' : 'Tháng này chưa có công trình nào.'}
              </p>
            )}
            {dormant && (
              <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-lg bg-background/90 px-3 py-2 text-xs shadow-card backdrop-blur">
                <MoonStar className="size-4 shrink-0 text-ink" />
                <span>Phố đang ngủ đông vì mấy hôm nay chưa có phiên nào. Không mất công trình nào — một phiên tập trung sẽ đánh thức phố.</span>
              </div>
            )}
            {sel && <BuildingCard key={sel.session.id} b={sel} look={look} pages={pages} onClose={() => setSelected(null)} />}
          </div>

          {/* Khu phố */}
          {layout.districts.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Các khu phố">
              {layout.districts.map((d) => (
                <li key={d.key} className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs">
                  <span className="size-2 rounded-full" style={{ background: d.color }} />
                  <span className="max-w-40 truncate">{d.name}</span>
                  <span className="text-muted-foreground tabular-nums">{counts.get(d.key) ?? 0}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Nhiệm vụ + phần thưởng: chia tab; màn rộng thì cao đúng bằng bản đồ, danh sách tự cuộn */}
        <div className="relative min-h-0">
          <div className="flex flex-col xl:absolute xl:inset-0">
            <div className="inline-flex shrink-0 self-start rounded-full bg-muted p-0.5 text-xs" role="tablist" aria-label="Nhiệm vụ và phần thưởng">
              {TABS.map((t) => {
                const left = t.id === 'reward' ? 0 : tl.quests.filter((q) => q.period === t.id && !q.done).length
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={cn('rounded-full px-3 py-1 transition-all', tab === t.id ? 'bg-background font-medium shadow-card' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {t.name}
                    {left > 0 && <span className="ml-1 text-muted-foreground tabular-nums">{left}</span>}
                  </button>
                )
              })}
            </div>
            <div className="thin-scroll mt-3 min-h-0 flex-1 overflow-y-auto" role="tabpanel">
              {tab === 'reward' ? (
                <Rewards level={lv.level} />
              ) : (
                <ul className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-1">
                  {tl.quests
                    .filter((q) => q.period === tab)
                    .map((q) => (
                      <li key={q.id} className={cn('rounded-lg border px-3 py-2 transition-colors', q.done ? 'border-transparent bg-muted/60' : 'bg-background')}>
                        <div className="flex items-center gap-2 text-sm">
                          <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', q.done ? 'border-ink bg-ink text-ink-foreground' : 'border-muted-foreground/40')}>
                            {q.done && <Check className="size-3" strokeWidth={3} />}
                          </span>
                          <span className={cn('min-w-0 flex-1 truncate', q.done && 'text-muted-foreground')}>{q.title}</span>
                          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">+{q.xp}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 pl-6">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className={cn('h-full rounded-full', q.done ? 'bg-ink/40' : 'bg-ink/70')} style={{ width: `${(q.now / q.target) * 100}%` }} />
                          </div>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {q.now}/{q.target} {q.unit}
                          </span>
                        </div>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const TABS = [
  { id: 'day', name: 'Hôm nay' },
  { id: 'week', name: 'Tuần này' },
  { id: 'reward', name: 'Phần thưởng' },
] as const

function Rewards({ level }: { level: number }) {
  return (
    <ul className="grid gap-1 md:grid-cols-2 xl:grid-cols-1" aria-label="Phần thưởng theo cấp">
      {REWARDS.map((r) => {
        const got = level >= r.level
        return (
          <li key={r.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm', got ? '' : 'text-muted-foreground')}>
            {got ? <Check className="size-3.5 shrink-0 text-ink" strokeWidth={3} /> : <Lock className="size-3.5 shrink-0" />}
            <span className="min-w-0 flex-1 truncate">{r.name}</span>
            <span className="shrink-0 text-[11px] tabular-nums">cấp {r.level}</span>
          </li>
        )
      })}
    </ul>
  )
}

function BuildingCard({ b, look, pages, onClose }: { b: ReturnType<typeof layoutTown>['buildings'][number]; look: Lookup; pages?: { id: string; title: string; kind: string }[]; onClose: () => void }) {
  const s: FocusSession = b.session
  const task = s.taskId ? look.tasks?.find((t) => t.id === s.taskId) : undefined
  const ev = s.eventId ? look.events?.find((e) => e.id === s.eventId) : undefined
  const page = (s.pageId ?? task?.pageId) ? pages?.find((p) => p.id === (s.pageId ?? task?.pageId)) : undefined
  const min = focusedMinutes(s)
  return (
    <div className="absolute inset-x-3 bottom-3 z-20 rounded-xl border bg-popover p-3 text-popover-foreground shadow-pop sm:right-auto sm:w-80" role="dialog" aria-label={BUILDING_NAMES[b.kind]} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{BUILDING_NAMES[b.kind]}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: b.district.color }} />
            <span className="truncate">{b.district.name}</span>
          </div>
        </div>
        <button onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Đóng">
          <X className="size-4" />
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-y-1 text-xs">
        <dt className="text-muted-foreground">Ngày</dt>
        <dd className="tabular-nums">{new Date(s.start).toLocaleString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</dd>
        <dt className="text-muted-foreground">Thời lượng</dt>
        <dd className="tabular-nums">
          {min} phút{b.kind === 'ruin' ? ' · bỏ dở' : tierOf(min) === 4 ? ' · phiên dài' : ''}
        </dd>
        {(task || s.label) && (
          <>
            <dt className="text-muted-foreground">{task ? 'Việc' : 'Nội dung'}</dt>
            <dd className="truncate">{task?.title ?? s.label}</dd>
          </>
        )}
        {ev && (
          <>
            <dt className="text-muted-foreground">Lịch học</dt>
            <dd className="truncate">{ev.title}</dd>
          </>
        )}
        {s.note && (
          <>
            <dt className="text-muted-foreground">Ghi chú</dt>
            <dd className="line-clamp-3">{s.note}</dd>
          </>
        )}
      </dl>
      {page && (
        <button onClick={() => openPage(page.id)} className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-ink hover:bg-ink-soft">
          <FileText className="size-3.5 shrink-0" />
          <span className="truncate">{pageTitle(page)}</span>
        </button>
      )}
    </div>
  )
}
