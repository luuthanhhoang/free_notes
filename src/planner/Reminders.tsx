import { useEffect } from 'react'
import { toast as sonner } from 'sonner'
import { chime, notify } from '@/focus/alerts'
import { getFocus, startFocus } from '@/focus/store'
import { openPage, readLocal, writeLocal } from '@/lib/app'
import { getItems, hhmm, occurrences, parseDay } from '@/lib/planner'

/* Nhắc hẹn: chạy nền mỗi 20 giây khi Mực đang mở (tab hoặc ứng dụng PWA).
 * Lịch học → nhắc trước N phút; việc có giờ hạn → nhắc theo cài đặt của việc.
 * Mở Mực trễ tối đa 15 phút sau giờ nhắc vẫn được nhắc bù. */

const FIRED = 'fn:reminded'
const LATE = 15 * 60_000

export function Reminders() {
  useEffect(() => {
    const check = async () => {
      const now = Date.now()
      const fired = readLocal<Record<string, number>>(FIRED, {})
      const fire = (key: string, at: number) => {
        if (fired[key]) return false
        if (now < at || now - at > LATE) return false
        fired[key] = now
        return true
      }

      for (const e of await getItems('event')) {
        if (e.remind === null || e.remind === undefined) continue
        for (const at of occurrences(e, now - LATE - 3_600_000, now + 3 * 3_600_000)) {
          if (!fire(`e:${e.id}:${at}`, at - e.remind * 60_000)) continue
          const left = Math.round((at - now) / 60000)
          const soon = left > 0 ? `Bắt đầu lúc ${hhmm(at)} (còn ${left} phút)` : left === 0 ? `Bắt đầu ngay bây giờ (${hhmm(at)})` : `Đã bắt đầu lúc ${hhmm(at)}`
          chime('remind')
          notify(`📚 ${e.title}`, soon, { tag: `e:${e.id}` })
          sonner(`📚 ${e.title}`, {
            description: soon,
            duration: 20_000,
            action:
              getFocus().phase === 'idle'
                ? { label: 'Học ngay', onClick: () => startFocus({ minutes: e.minutes, label: e.title, pageId: e.pageId ?? null, eventId: e.id, mode: 'timer' }) }
                : e.pageId
                  ? { label: 'Mở ghi chú', onClick: () => openPage(e.pageId!) }
                  : undefined,
          })
        }
      }

      for (const t of await getItems('task')) {
        if (t.status === 'done' || !t.due || !t.dueTime || t.remind === null || t.remind === undefined) continue
        const [h, m] = t.dueTime.split(':').map(Number)
        const due = parseDay(t.due)
        due.setHours(h, m, 0, 0)
        if (!fire(`t:${t.id}:${due.getTime()}`, due.getTime() - t.remind * 60_000)) continue
        const left = Math.round((due.getTime() - now) / 60000)
        const body = left > 0 ? `Hạn lúc ${t.dueTime} (còn ${left >= 60 ? `${Math.round(left / 60)} giờ` : `${left} phút`})` : `Đến hạn ${t.dueTime}`
        chime('remind')
        notify(`✅ ${t.title}`, body, { tag: `t:${t.id}` })
        sonner(`✅ ${t.title}`, {
          description: body,
          duration: 20_000,
          action: getFocus().phase === 'idle' ? { label: 'Tập trung', onClick: () => startFocus({ label: t.title, taskId: t.id, pageId: t.pageId ?? null }) } : undefined,
        })
      }

      // Dọn khoá cũ hơn 2 ngày
      for (const [k, v] of Object.entries(fired)) if (now - v > 2 * 86_400_000) delete fired[k]
      writeLocal(FIRED, fired)
    }
    const first = window.setTimeout(check, 3000)
    const t = window.setInterval(check, 20_000)
    const onVis = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      clearTimeout(first)
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])
  return null
}
