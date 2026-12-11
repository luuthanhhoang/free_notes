import { useState } from 'react'
import { Bell, BookOpen, CalendarPlus, Clock, FileText, GraduationCap, MapPin, NotebookPen, Play, Repeat as RepeatIcon, Target, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db'
import { goGoals, toast, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { startFocus } from '@/focus/store'
import { notificationsAllowed } from '@/focus/alerts'
import { ensureNotifications } from '@/pwa/notify'
import { addDays, dayKey, LIST_COLORS, pad, patchItem, putItem, removeItem, restoreItem, WEEKDAYS, type EventType, type Repeat, type StudyEvent } from '@/lib/planner'
import { calendarIcs } from '@/lib/schedule'
import { Chip, PageChip, PagePicker } from './shared'
import { SHEET, WhenPanel } from './WhenPicker'

export type EventDraft = Partial<StudyEvent> & { start: number; minutes: number; occurrence?: number }

const REPEATS: { id: Repeat; label: string }[] = [
  { id: 'none', label: 'Một lần' },
  { id: 'daily', label: 'Hằng ngày' },
  { id: 'weekdays', label: 'T2 – T6' },
  { id: 'weekly', label: 'Hằng tuần' },
]
const REMINDS: { v: number | null; label: string }[] = [
  { v: null, label: 'Không' },
  { v: 0, label: 'Đúng giờ' },
  { v: 5, label: '5 phút' },
  { v: 15, label: '15 phút' },
  { v: 30, label: '30 phút' },
  { v: 60, label: '1 giờ' },
]
const DURATIONS = [30, 45, 60, 90, 120, 180]
const TYPES: { id: EventType; label: string; short: string; Icon: typeof BookOpen }[] = [
  { id: 'class', label: 'Buổi học', short: 'Buổi học', Icon: BookOpen },
  { id: 'exam', label: 'Thi / kiểm tra', short: 'Thi', Icon: GraduationCap },
  { id: 'study', label: 'Tự học', short: 'Tự học', Icon: NotebookPen },
]
/** Kết thúc chuỗi lặp nhanh: n tuần kể từ ngày bắt đầu */
const UNTILS = [
  { w: 4, label: '4 tuần' },
  { w: 10, label: '10 tuần' },
  { w: 15, label: 'Hết học kỳ (15 tuần)' },
]

export function EventDialog({ draft, onClose }: { draft: EventDraft; onClose: () => void }) {
  const pages = usePages()
  const isNew = !draft.id
  const first = new Date(draft.start)
  const [title, setTitle] = useState(draft.title ?? '')
  const [date, setDate] = useState(dayKey(draft.occurrence && draft.repeat === 'none' ? draft.occurrence : draft.start))
  const [time, setTime] = useState(`${pad(first.getHours())}:${pad(first.getMinutes())}`)
  const [minutes, setMinutes] = useState(draft.minutes)
  const [repeat, setRepeat] = useState<Repeat>(draft.repeat ?? 'none')
  const [days, setDays] = useState<number[]>(draft.days ?? [first.getDay()])
  const [until, setUntil] = useState(draft.until ? dayKey(draft.until) : '')
  const [remind, setRemind] = useState<number | null>(draft.remind === undefined ? 10 : draft.remind)
  const [color, setColor] = useState(draft.color ?? LIST_COLORS[0])
  const [pageId, setPageId] = useState<string | null>(draft.pageId ?? null)
  const [notes, setNotes] = useState(draft.notes ?? '')
  const [type, setType] = useState<EventType>(draft.type ?? 'class')
  const [place, setPlace] = useState(draft.place ?? '')
  const page = pageId ? pages?.find((p) => p.id === pageId) : null

  const build = (): Omit<StudyEvent, 'id'> => {
    const [y, m, d] = date.split('-').map(Number)
    const [hh, mm] = time.split(':').map(Number)
    return {
      title: title.trim() || 'Buổi học',
      start: new Date(y, m - 1, d, hh, mm).getTime(),
      minutes,
      repeat,
      days: repeat === 'weekly' ? (days.length ? days : [new Date(y, m - 1, d).getDay()]) : undefined,
      until: until ? new Date(until + 'T23:59').getTime() : null,
      remind,
      color,
      pageId,
      notes: notes.trim() || undefined,
      skip: draft.skip,
      type: type === 'class' ? undefined : type,
      place: place.trim() || undefined,
    }
  }

  const save = async () => {
    const data = build()
    // Xin quyền ngay trong cú bấm (iOS từ chối nếu gọi sau khi đã chờ ghi dữ liệu)
    if (remind !== null && !notificationsAllowed()) void ensureNotifications()
    if (isNew) await putItem('event', data)
    else await patchItem('event', draft.id!, data)
    toast(isNew ? (type === 'exam' ? 'Đã thêm lịch thi.' : 'Đã thêm lịch học.') : 'Đã lưu thay đổi.')
    onClose()
  }

  const removeAll = async () => {
    const old = draft as StudyEvent
    await removeItem(draft.id!)
    toast(`Đã xoá “${old.title}”.`, { label: 'Hoàn tác', run: () => restoreItem('event', old) })
    onClose()
  }
  const skipThis = async () => {
    await patchItem('event', draft.id!, { skip: [...(draft.skip ?? []), draft.occurrence!] })
    toast('Đã bỏ buổi này.')
    onClose()
  }

  const studyNow = () => {
    startFocus({ minutes, label: title.trim() || 'Buổi học', pageId, eventId: draft.id ?? null, mode: 'timer' })
    onClose()
  }

  const endAt = (() => {
    const [hh, mm] = time.split(':').map(Number)
    const e = hh * 60 + mm + minutes
    return `${pad(Math.floor(e / 60) % 24)}:${pad(e % 60)}`
  })()
  const [y0, m0, d0] = date.split('-').map(Number)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn('max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl', SHEET)}>
        <DialogTitle className="sr-only">{isNew ? 'Thêm lịch học' : 'Sửa lịch học'}</DialogTitle>
        <DialogDescription className="sr-only">Đặt thời gian, lặp lại và nhắc hẹn cho buổi học</DialogDescription>

        <div className="space-y-4 px-5 pt-5 pr-12 sm:px-7 sm:pt-7">
          <div className="flex rounded-xl bg-muted p-1 sm:inline-flex" role="radiogroup" aria-label="Loại">
            {TYPES.map(({ id, label, short, Icon }) => (
              <button
                key={id}
                role="radio"
                aria-checked={type === id}
                onClick={() => {
                  setType(id)
                  if (id === 'exam' && isNew) {
                    setRepeat('none')
                    setRemind(1440)
                    if (minutes < 90) setMinutes(120)
                  }
                }}
                className={cn(
                  'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground sm:flex-none',
                  type === id && 'bg-background font-medium text-foreground shadow-card',
                )}
              >
                <Icon className="size-3.5" />
                <span className="sm:hidden">{short}</span>
                <span className="max-sm:hidden">{label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Popover>
              <PopoverTrigger asChild>
                <button className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-accent" aria-label="Đổi màu" title="Đổi màu">
                  <span className="size-4 rounded-full" style={{ background: color }} />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-2">
                <div className="grid grid-cols-4 gap-1.5">
                  {LIST_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setColor(c)}
                      className={cn('size-7 rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110', color === c && 'ring-2 ring-ring')}
                      style={{ background: c }}
                      aria-label={`Màu ${c}`}
                    />
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <input aria-label="Tên buổi học"
              autoFocus={isNew}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              placeholder={type === 'exam' ? 'Thi môn gì? vd: Cuối kỳ Vật lý' : type === 'study' ? 'Tự học gì? vd: Ôn chương 3' : 'Học gì? vd: Giải tích 2'}
              className="min-w-0 flex-1 bg-transparent font-heading text-2xl font-semibold outline-none placeholder:text-muted-foreground/50"
            />
          </div>
        </div>

        <div className="space-y-6 px-5 pt-6 pb-6 sm:px-7">
          <Section label="Thời gian" icon={<Clock />} aside={<span className="tabular-nums">{time} – {endAt}</span>}>
            <WhenPanel wide due={date} time={time} allowClear={false} allowNoTime={false} onChange={(x) => (x.due && setDate(x.due), x.time && setTime(x.time))} />
            <div className="mt-4">
              <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Thời lượng</div>
              <div className="flex flex-wrap gap-1.5">
                {[...new Set([...DURATIONS, minutes])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>
                      {m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60}′` : ''}` : `${m} phút`}
                    </Chip>
                  ))}
              </div>
            </div>
          </Section>

          <Section label="Lặp lại" icon={<RepeatIcon />}>
            <div className="flex flex-wrap gap-1.5">
              {REPEATS.map((r) => (
                <Chip key={r.id} active={repeat === r.id} onClick={() => setRepeat(r.id)}>
                  {r.label}
                </Chip>
              ))}
            </div>
            {repeat !== 'none' && (
              <div className="planner-in mt-3 space-y-3 rounded-xl bg-muted/50 p-3">
                {repeat === 'weekly' && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Vào các thứ</div>
                    <div className="flex flex-wrap gap-1.5">
                      {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                        <button
                          key={d}
                          onClick={() => setDays((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}
                          className={cn('grid size-9 place-items-center rounded-full border bg-background text-xs', days.includes(d) ? 'border-ink bg-ink text-ink-foreground' : 'hover:bg-accent')}
                        >
                          {WEEKDAYS[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Kết thúc</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip active={!until} onClick={() => setUntil('')}>
                      Không giới hạn
                    </Chip>
                    {UNTILS.map((u) => {
                      const k = dayKey(addDays(new Date(y0, m0 - 1, d0), u.w * 7 - 1))
                      return (
                        <Chip key={u.w} active={until === k} onClick={() => setUntil(until === k ? '' : k)}>
                          {u.label}
                        </Chip>
                      )
                    })}
                    <input
                      type="date"
                      value={until}
                      onChange={(e) => setUntil(e.target.value)}
                      className="h-7 rounded-full border bg-background px-2.5 text-xs"
                      aria-label="Đến ngày"
                    />
                  </div>
                </div>
              </div>
            )}
          </Section>

          <Section label="Nhắc trước" icon={<Bell />}>
            <div className="flex flex-wrap gap-1.5">
              {[...REMINDS, ...(type === 'exam' || remind === 1440 ? [{ v: 1440, label: '1 ngày' }] : [])].map((r) => (
                <Chip key={String(r.v)} active={remind === r.v} onClick={() => setRemind(r.v)}>
                  {r.label}
                </Chip>
              ))}
            </div>
          </Section>

          <div className="grid gap-6 sm:grid-cols-2">
            <Section label={type === 'exam' ? 'Phòng thi' : 'Địa điểm'} icon={<MapPin />}>
              <input aria-label={type === 'exam' ? 'Phòng thi' : 'Địa điểm'}
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                placeholder={type === 'exam' ? 'Phòng, số báo danh…' : 'Phòng học, toà nhà, link…'}
                className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </Section>
            <Section label="Trang ghi chú" icon={<FileText />}>
              <div className="flex h-9 items-center gap-1.5">
                {page && <PageChip page={page} className="min-w-0 text-xs" />}
                <PagePicker value={pageId} onChange={setPageId}>
                  <Button variant="outline" size="sm" className={cn(!page && 'w-full justify-start text-muted-foreground')}>
                    {page ? 'Đổi' : 'Gắn trang của không gian…'}
                  </Button>
                </PagePicker>
              </div>
            </Section>
          </div>

          <Section label="Ghi chú" icon={<NotebookPen />}>
            <textarea aria-label="Ghi chú"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={type === 'exam' ? 'Phạm vi thi, cần mang gì…' : 'Cần chuẩn bị gì, ghi chú thêm…'}
              className="field-sizing-content min-h-16 w-full resize-none rounded-lg bg-muted/50 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Section>
        </div>

        <div className="sticky bottom-0 flex items-center gap-1.5 border-t bg-popover px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7">
          {!isNew &&
            (draft.repeat && draft.repeat !== 'none' && draft.occurrence ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                    <Trash2 /> <span className="max-sm:sr-only">Xoá</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={skipThis}>Chỉ buổi này</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={removeAll}>
                    Tất cả các buổi
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={removeAll}>
                <Trash2 /> <span className="max-sm:sr-only">Xoá</span>
              </Button>
            ))}
          <Button variant="ghost" size="sm" onClick={() => downloadIcs({ id: draft.id ?? 'new', ...build() })} title="Tải tệp .ics để thêm vào lịch điện thoại — nhắc cả khi không mở Mực">
            <CalendarPlus /> <span className="max-sm:hidden">Thêm vào lịch máy</span>
          </Button>
          <div className="ml-auto flex gap-1.5">
            {!isNew && type === 'exam' && <ExamGoalButton eventId={draft.id!} title={title.trim() || draft.title || 'Kỳ thi'} color={color} onDone={onClose} />}
            {!isNew && (
              <Button variant="outline" size="sm" onClick={studyNow} title="Bắt đầu phiên tập trung bằng thời lượng buổi học">
                <Play className="fill-current" /> Học ngay
              </Button>
            )}
            <Button size="sm" onClick={save} className="min-w-20">
              {isNew ? (type === 'exam' ? 'Thêm lịch thi' : 'Thêm') : 'Lưu'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Section({ label, icon, aside, children }: { label: string; icon: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2 text-[13px] font-medium [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        {label}
        {aside && <span className="ml-auto text-xs font-normal text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/* ---------- Xuất .ics: lịch điện thoại / Google Calendar nhắc cả khi không mở Mực ---------- */

export function downloadIcs(...events: StudyEvent[]) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([calendarIcs(events)], { type: 'text/calendar;charset=utf-8' }))
  a.download = events.length === 1 ? `${events[0].title || 'lich-hoc'}.ics` : 'lich-hoc-muc.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Kỳ thi ↔ mục tiêu: đã có mục tiêu gắn kỳ thi thì mở nó, chưa có thì đặt (ngày đích đi theo kỳ thi) */
function ExamGoalButton({ eventId, title, color, onDone }: { eventId: string; title: string; color: string; onDone: () => void }) {
  const goal = useLiveQuery(
    async () => (await db.items.where('kind').equals('goal').toArray()).find((r) => !r.deleted && r.data.eventId === eventId && r.data.status === 'active')?.id ?? null,
    [eventId],
  )
  if (goal === undefined) return null
  return (
    <Button
      variant="outline"
      size="sm"
      title={goal ? 'Mở mục tiêu gắn với kỳ thi này' : 'Đặt mục tiêu ôn thi: đếm ngược tới kỳ thi, chia cột mốc, tính giờ học'}
      onClick={() => {
        onDone()
        if (goal) goGoals(goal)
        else void import('@/goals/open').then((m) => m.openGoalDialog({ draft: { title: `Ôn thi ${title.replace(/^thi\s+/i, '')}`, eventId, measure: 'milestones', color } }))
      }}
    >
      <Target /> <span className="max-sm:hidden">{goal ? 'Mục tiêu' : 'Đặt mục tiêu'}</span>
    </Button>
  )
}
