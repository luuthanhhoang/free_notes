import { useState } from 'react'
import { Bell, BookOpen, CalendarPlus, FileText, GraduationCap, MapPin, NotebookPen, Play, Repeat as RepeatIcon, Trash2 } from 'lucide-react'
import { toast, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { startFocus } from '@/focus/store'
import { notificationsAllowed } from '@/focus/alerts'
import { ensureNotifications } from '@/pwa/notify'
import { addDays, dayKey, LIST_COLORS, pad, patchItem, putItem, removeItem, restoreItem, WEEKDAYS, type EventType, type Repeat, type StudyEvent } from '@/lib/planner'
import { calendarIcs } from '@/lib/schedule'
import { Chip, PageChip, PagePicker } from './shared'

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
const TYPES: { id: EventType; label: string; Icon: typeof BookOpen }[] = [
  { id: 'class', label: 'Buổi học', Icon: BookOpen },
  { id: 'exam', label: 'Thi / kiểm tra', Icon: GraduationCap },
  { id: 'study', label: 'Tự học', Icon: NotebookPen },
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-md">
        <DialogTitle className="sr-only">{isNew ? 'Thêm lịch học' : 'Sửa lịch học'}</DialogTitle>
        <DialogDescription className="sr-only">Đặt thời gian, lặp lại và nhắc hẹn cho buổi học</DialogDescription>
        <div className="flex items-center gap-3 px-5 pt-5">
          <span className="size-3.5 shrink-0 rounded-full" style={{ background: color }} />
          <input
            autoFocus={isNew}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            placeholder={type === 'exam' ? 'Thi môn gì? vd: Cuối kỳ Vật lý' : 'Học gì? vd: Giải tích 2'}
            className="min-w-0 flex-1 bg-transparent font-heading text-xl font-semibold outline-none placeholder:text-muted-foreground/60"
          />
        </div>
        <div className="space-y-3.5 px-5 pt-4 pb-4">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Loại">
            {TYPES.map(({ id, label, Icon }) => (
              <Chip
                key={id}
                active={type === id}
                onClick={() => {
                  setType(id)
                  if (id === 'exam' && isNew) {
                    setRepeat('none')
                    setRemind(1440)
                    if (minutes < 90) setMinutes(120)
                  }
                }}
              >
                <Icon className="size-3.5" /> {label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm" />
            <input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm" />
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="h-8 rounded-md border bg-background px-2 text-sm">
              {[...new Set([...DURATIONS, minutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                <option key={m} value={m}>
                  {m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`}
                </option>
              ))}
            </select>
          </div>

          <Row icon={<RepeatIcon />}>
            <div className="flex flex-wrap gap-1.5">
              {REPEATS.map((r) => (
                <Chip key={r.id} active={repeat === r.id} onClick={() => setRepeat(r.id)}>
                  {r.label}
                </Chip>
              ))}
            </div>
            {repeat === 'weekly' && (
              <div className="mt-2 flex gap-1">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button
                    key={d}
                    onClick={() => setDays((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}
                    className={cn('grid size-8 place-items-center rounded-full border text-xs', days.includes(d) ? 'border-ink bg-ink text-ink-foreground' : 'hover:bg-accent')}
                  >
                    {WEEKDAYS[d]}
                  </button>
                ))}
              </div>
            )}
            {repeat !== 'none' && (
              <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                Đến ngày
                <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs text-foreground" />
                {!until && <span>(không giới hạn)</span>}
              </label>
            )}
            {repeat !== 'none' && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {UNTILS.map((u) => {
                  const [y, m, d] = date.split('-').map(Number)
                  const k = dayKey(addDays(new Date(y, m - 1, d), u.w * 7 - 1))
                  return (
                    <Chip key={u.w} active={until === k} onClick={() => setUntil(until === k ? '' : k)}>
                      {u.label}
                    </Chip>
                  )
                })}
              </div>
            )}
          </Row>

          <Row icon={<Bell />}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Nhắc trước</span>
              {REMINDS.map((r) => (
                <Chip key={String(r.v)} active={remind === r.v} onClick={() => setRemind(r.v)}>
                  {r.label}
                </Chip>
              ))}
            </div>
          </Row>

          <Row icon={<MapPin />}>
            <input
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder={type === 'exam' ? 'Phòng thi, số báo danh…' : 'Phòng học, toà nhà, link học online…'}
              className="h-8 w-full rounded-md border bg-background px-2 text-sm"
            />
          </Row>

          <Row icon={<FileText />}>
            <div className="flex items-center gap-1.5">
              {page && <PageChip page={page} className="text-xs" />}
              <PagePicker value={pageId} onChange={setPageId}>
                <Button variant="ghost" size="xs">
                  {page ? 'Đổi trang' : 'Gắn trang ghi chú của môn'}
                </Button>
              </PagePicker>
            </div>
          </Row>

          <div className="flex gap-1.5 pl-7">
            {LIST_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={cn('size-5 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110', color === c && 'ring-2 ring-ring')}
                style={{ background: c }}
                aria-label={`Màu ${c}`}
              />
            ))}
          </div>

          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={type === 'exam' ? 'Phạm vi thi, cần mang gì…' : 'Cần chuẩn bị gì, ghi chú thêm…'}
            className="field-sizing-content min-h-10 w-full resize-none rounded-lg bg-muted/50 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="flex items-center gap-1.5 border-t px-5 py-3">
          {!isNew &&
            (draft.repeat && draft.repeat !== 'none' && draft.occurrence ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                    <Trash2 /> Xoá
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
                <Trash2 /> Xoá
              </Button>
            ))}
          <Button variant="ghost" size="sm" onClick={() => downloadIcs({ id: draft.id ?? 'new', ...build() })} title="Tải tệp .ics để thêm vào lịch điện thoại — nhắc cả khi không mở Mực">
            <CalendarPlus /> <span className="max-sm:hidden">Thêm vào lịch máy</span>
          </Button>
          <div className="ml-auto flex gap-1.5">
            {!isNew && (
              <Button variant="outline" size="sm" onClick={studyNow} title="Bắt đầu phiên tập trung bằng thời lượng buổi học">
                <Play className="fill-current" /> Học ngay
              </Button>
            )}
            <Button size="sm" onClick={save}>
              {isNew ? 'Thêm' : 'Lưu'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="pt-1.5 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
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
