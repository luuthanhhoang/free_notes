import { addDays, DAY, pad, parseDay, startOfDay, startOfWeek, type StudyEvent, type Task } from './planner'

/* Logic thuần cho Lịch học: xếp khối trùng giờ, tìm giờ trống, dời chuỗi lặp, lưới tháng, .ics */

const MIN = 60_000

/* ---------- Khối trên lưới giờ ---------- */

export interface Span {
  start: number
  end: number
}

/** Xếp các khối trùng giờ thành nhiều cột cạnh nhau. Trả về col/cols cho từng phần tử (cùng thứ tự đã sắp). */
export function layoutColumns<T extends Span>(list: T[]): { item: T; col: number; cols: number }[] {
  const sorted = list.slice().sort((a, b) => a.start - b.start || b.end - a.end)
  const out: { item: T; col: number; cols: number }[] = []
  let cluster: { item: T; col: number }[] = []
  let clusterEnd = -Infinity
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1))
    for (const c of cluster) out.push({ ...c, cols })
    cluster = []
  }
  for (const item of sorted) {
    if (cluster.length && item.start >= clusterEnd) {
      flush()
      clusterEnd = -Infinity
    }
    const used = new Set(cluster.filter((c) => c.item.end > item.start).map((c) => c.col))
    let col = 0
    while (used.has(col)) col++
    cluster.push({ item, col })
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  if (cluster.length) flush()
  return out
}

/** Làm tròn phút theo bước (mặc định 15) */
export const snap = (minutes: number, step = 15) => Math.round(minutes / step) * step

/** Thời điểm bắt đầu của việc có giờ (ms), null nếu không có giờ */
/** Thời lượng việc trên lịch: phút đã đặt, hoặc số phiên ước tính × 25, mặc định 30 */
export function taskMinutes(t: Pick<Task, 'minutes' | 'estimate'>): number {
  return t.minutes || (t.estimate ? t.estimate * 25 : 30)
}

export function taskStart(t: Pick<Task, 'due' | 'dueTime'>): number | null {
  if (!t.due || !t.dueTime) return null
  const [h, m] = t.dueTime.split(':').map(Number)
  const d = parseDay(t.due)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

/* ---------- Tìm giờ trống (time-blocking) ---------- */

/**
 * Khoảng trống đầu tiên dài `minutes` phút, bắt đầu không sớm hơn `from`,
 * trong khung giờ [dayStartH, dayEndH) mỗi ngày, tối đa `days` ngày. Bắt đầu làm tròn lên 15 phút.
 */
export function findFreeSlot(busy: Span[], from: number, minutes: number, opts: { dayStartH?: number; dayEndH?: number; days?: number } = {}): number | null {
  const { dayStartH = 7, dayEndH = 22, days = 7 } = opts
  const len = minutes * MIN
  const sorted = busy.filter((b) => b.end > from).sort((a, b) => a.start - b.start)
  const step = 15 * MIN
  for (let i = 0; i < days; i++) {
    const day = addDays(startOfDay(from), i)
    const open = new Date(day).setHours(dayStartH, 0, 0, 0)
    const close = new Date(day).setHours(dayEndH, 0, 0, 0)
    let t = Math.max(open, Math.ceil(from / step) * step)
    while (t + len <= close) {
      const hit = sorted.find((b) => b.start < t + len && b.end > t)
      if (!hit) return t
      t = Math.ceil(hit.end / step) * step
    }
  }
  return null
}

/* ---------- Dời sự kiện ---------- */

/**
 * Dời cả chuỗi buổi học `delta` ms (kéo một buổi sang giờ/ngày khác → “tất cả các buổi”).
 * Lặp theo tuần: các thứ đã chọn cũng dời theo số ngày. Các buổi đã bỏ dời theo.
 */
export function shiftSeries(e: StudyEvent, delta: number): Partial<StudyEvent> {
  const start = e.start + delta
  const dayShift = Math.round((startOfDay(start).getTime() - startOfDay(e.start).getTime()) / DAY)
  const patch: Partial<StudyEvent> = { start }
  if (e.repeat === 'weekly' && e.days?.length && dayShift) patch.days = [...new Set(e.days.map((d) => (((d + dayShift) % 7) + 7) % 7))].sort()
  if (e.skip?.length) patch.skip = e.skip.map((s) => s + delta)
  return patch
}

/** Tách một buổi khỏi chuỗi: bỏ buổi gốc, trả về bản một-lần ở thời điểm mới */
export function detachOccurrence(e: StudyEvent, occurrence: number, newStart: number, minutes = e.minutes): { patch: Partial<StudyEvent>; single: Omit<StudyEvent, 'id'> } {
  const { id: _id, ...rest } = e
  return {
    patch: { skip: [...(e.skip ?? []), occurrence] },
    single: { ...rest, start: newStart, minutes, repeat: 'none', days: undefined, until: null, skip: undefined },
  }
}

/* ---------- Lưới tháng ---------- */

/** 6 tuần × 7 ngày, bắt đầu từ thứ Hai của tuần chứa ngày 1 */
export function monthGrid(anchor: number | Date): Date[] {
  const a = new Date(anchor)
  const first = startOfWeek(new Date(a.getFullYear(), a.getMonth(), 1))
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

/** Số ngày còn lại tới một thời điểm (theo lịch, không theo giờ) */
export const daysUntil = (t: number, now: number) => Math.round((startOfDay(t).getTime() - startOfDay(now).getTime()) / DAY)

/* ---------- .ics ---------- */

const icsUtc = (t: number) => {
  const d = new Date(t)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
}
const esc = (s: string) => s.replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n')
const unesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([\\;,])/g, '$1')
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export function eventToIcs(e: StudyEvent, now = Date.now()) {
  const lines = ['BEGIN:VEVENT', `UID:${e.id}@muc`, `DTSTAMP:${icsUtc(now)}`, `DTSTART:${icsUtc(e.start)}`, `DTEND:${icsUtc(e.start + e.minutes * MIN)}`, `SUMMARY:${esc(e.title)}`]
  if (e.place) lines.push(`LOCATION:${esc(e.place)}`)
  if (e.notes) lines.push(`DESCRIPTION:${esc(e.notes)}`)
  if (e.type === 'exam') lines.push('CATEGORIES:EXAM')
  if (e.repeat !== 'none') {
    const until = e.until ? `;UNTIL=${icsUtc(e.until)}` : ''
    if (e.repeat === 'daily') lines.push(`RRULE:FREQ=DAILY${until}`)
    else if (e.repeat === 'weekdays') lines.push(`RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR${until}`)
    else lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${(e.days?.length ? e.days : [new Date(e.start).getDay()]).map((d) => BYDAY[d]).join(',')}${until}`)
  }
  for (const s of e.skip ?? []) lines.push(`EXDATE:${icsUtc(s)}`)
  if (e.remind !== null && e.remind !== undefined) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM')
  lines.push('END:VEVENT')
  return lines
}

export function calendarIcs(events: StudyEvent[], now = Date.now()) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Muc//Lich hoc//VI', 'CALSCALE:GREGORIAN', ...events.flatMap((e) => eventToIcs(e, now)), 'END:VCALENDAR'].join('\r\n')
}

/** Đọc thời điểm .ics: 20261209T080000Z (UTC), 20261209T080000 (giờ máy / TZID coi như giờ máy), 20261209 (cả ngày) */
export function parseIcsDate(v: string): { t: number; allDay: boolean } | null {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (h === undefined) return { t: new Date(+y, +mo - 1, +d).getTime(), allDay: true }
  const t = z ? Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0)) : new Date(+y, +mo - 1, +d, +h, +mi, +(s ?? 0)).getTime()
  return { t, allDay: false }
}

const parseDuration = (v: string) => {
  const m = v.match(/^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/)
  if (!m) return null
  return (+(m[1] ?? 0) * 7 * 24 + +(m[2] ?? 0) * 24 + +(m[3] ?? 0)) * 60 + +(m[4] ?? 0)
}

export interface IcsImport {
  uid: string
  event: Omit<StudyEvent, 'id' | 'color'>
}

/**
 * Đọc tệp .ics (Google Calendar, lịch trường, Outlook…) thành các buổi học.
 * Hỗ trợ: sự kiện một lần, RRULE DAILY / WEEKLY (BYDAY, INTERVAL=1, UNTIL, COUNT), EXDATE, LOCATION, DESCRIPTION, VALARM.
 * Quy tắc khác (MONTHLY…) chỉ lấy lần đầu. Sự kiện cả ngày → 8:00, 60 phút.
 */
export function parseIcs(text: string): IcsImport[] {
  // gộp dòng gập (RFC 5545: dòng tiếp theo bắt đầu bằng khoảng trắng)
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const out: IcsImport[] = []
  let cur: Record<string, { params: string; value: string }[]> | null = null
  let inAlarm = false
  let alarmMin: number | null = null
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line === 'BEGIN:VEVENT') {
      cur = {}
      alarmMin = null
      continue
    }
    if (!cur) continue
    if (line === 'BEGIN:VALARM') {
      inAlarm = true
      continue
    }
    if (line === 'END:VALARM') {
      inAlarm = false
      continue
    }
    if (line === 'END:VEVENT') {
      const ev = buildEvent(cur, alarmMin)
      if (ev) out.push(ev)
      cur = null
      continue
    }
    const i = line.indexOf(':')
    if (i < 0) continue
    const head = line.slice(0, i)
    const value = line.slice(i + 1)
    const [name, ...params] = head.split(';')
    if (inAlarm) {
      if (name.toUpperCase() === 'TRIGGER') {
        const d = parseDuration(value)
        if (d !== null && alarmMin === null) alarmMin = d
      }
      continue
    }
    const key = name.toUpperCase()
    ;(cur[key] ??= []).push({ params: params.join(';').toUpperCase(), value })
  }
  return out
}

function buildEvent(p: Record<string, { params: string; value: string }[]>, alarmMin: number | null): IcsImport | null {
  const get = (k: string) => p[k]?.[0]?.value
  const startV = get('DTSTART')
  if (!startV) return null
  if (p['STATUS']?.[0]?.value.toUpperCase() === 'CANCELLED') return null
  const st = parseIcsDate(startV)
  if (!st) return null
  let start = st.t
  let minutes = 60
  if (st.allDay) start = new Date(start).setHours(8, 0, 0, 0)
  else {
    const endV = get('DTEND')
    const durV = get('DURATION')
    const en = endV ? parseIcsDate(endV) : null
    if (en) minutes = Math.max(5, Math.round((en.t - st.t) / MIN))
    else if (durV) minutes = Math.max(5, parseDuration(durV) ?? 60)
  }
  const summary = unesc(get('SUMMARY') ?? '').trim() || 'Buổi học'
  const ev: IcsImport['event'] = {
    title: summary,
    start,
    minutes,
    repeat: 'none',
    remind: alarmMin,
  }
  const place = get('LOCATION')
  if (place) ev.place = unesc(place).trim()
  const desc = get('DESCRIPTION')
  if (desc) ev.notes = unesc(desc).trim()
  if (/exam|thi|kiểm tra/i.test(get('CATEGORIES') ?? '') || /^(thi|kiểm tra)\b/i.test(summary)) ev.type = 'exam'

  const rrule = get('RRULE')
  if (rrule) {
    const r = Object.fromEntries(rrule.split(';').map((kv) => kv.split('=') as [string, string]).map(([k, v]) => [k.toUpperCase(), v]))
    const interval = Number(r.INTERVAL ?? 1)
    if (interval === 1 && (r.FREQ === 'DAILY' || r.FREQ === 'WEEKLY')) {
      if (r.FREQ === 'DAILY') ev.repeat = 'daily'
      else {
        const days = (r.BYDAY ?? '')
          .split(',')
          .map((d: string) => BYDAY.indexOf(d.slice(-2).toUpperCase()))
          .filter((d: number) => d >= 0)
        if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) ev.repeat = 'weekdays'
        else {
          ev.repeat = 'weekly'
          ev.days = days.length ? [...new Set<number>(days)].sort() : [new Date(start).getDay()]
        }
      }
      if (r.UNTIL) {
        const u = parseIcsDate(r.UNTIL)
        if (u) ev.until = startOfDay(u.t).getTime()
      } else if (r.COUNT) {
        ev.until = startOfDay(lastByCount(ev as StudyEvent, Number(r.COUNT))).getTime()
      }
    }
  }
  const ex = (p['EXDATE'] ?? []).flatMap((x) => x.value.split(',')).map((v) => parseIcsDate(v))
  if (ex.length && ev.repeat !== 'none') {
    const first = new Date(start)
    ev.skip = ex.filter(Boolean).map((x) => {
      // EXDATE có thể chỉ là ngày → đặt đúng giờ bắt đầu của buổi
      const d = new Date(x!.t)
      if (x!.allDay) d.setHours(first.getHours(), first.getMinutes(), 0, 0)
      return d.getTime()
    })
  }
  const uid = get('UID') ?? `${summary}-${start}`
  return { uid, event: ev }
}

/** Ngày của lần thứ `count` (COUNT trong RRULE) */
function lastByCount(e: StudyEvent, count: number): number {
  let d = new Date(e.start)
  let n = 0
  for (let i = 0; i < 3660; i++) {
    const wd = d.getDay()
    const ok = e.repeat === 'daily' || (e.repeat === 'weekdays' && wd >= 1 && wd <= 5) || (e.repeat === 'weekly' && (e.days ?? []).includes(wd))
    if (ok && ++n >= count) return d.getTime()
    d = addDays(d, 1)
  }
  return d.getTime()
}

/** id ổn định từ UID để nhập lại cùng tệp thì cập nhật thay vì nhân đôi */
export function idFromUid(uid: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x1234567
  for (let i = 0; i < uid.length; i++) {
    const c = uid.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2 ^ c, 2654435761)
  }
  return 'ics-' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)
}
