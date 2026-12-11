import { useEffect } from 'react'
import { toast as sonner } from '@/lib/toast'
import { chime, notify } from '@/focus/alerts'
import { getFocus, startFocus } from '@/focus/store'
import { goGoals, goTasks, openPage, readLocal, toast, writeLocal } from '@/lib/app'
import { db } from '@/db'
import { getItems, hhmm, patchItem, todayKey, type Task } from '@/lib/planner'
import { overdueText, pickReminders } from '@/lib/reminders'
import { ensureNotifications, notifyState } from '@/pwa/notify'
import { toggleTask } from './shared'

/* Nhắc hẹn: chạy nền mỗi 20 giây khi Mực đang mở (tab hoặc ứng dụng PWA).
 * Chọn gì để nhắc nằm ở lib/reminders (có test). Ở đây chỉ hiển thị:
 * luôn có toast trong app; có quyền hệ thống thì thêm thông báo khi Mực đang ở nền. */

const FIRED = 'fn:reminded'

async function moveToToday(list: Task[]) {
  const today = todayKey()
  await Promise.all(list.map((t) => patchItem('task', t.id, { due: today, ...(t.dueTime && t.dueTime < hhmm(Date.now()) ? { dueTime: null } : {}) })))
  toast(`Đã dời ${list.length} việc sang hôm nay.`)
}

export function Reminders() {
  useEffect(() => {
    const check = async () => {
      const now = Date.now()
      const fired = readLocal<Record<string, number>>(FIRED, {})

      const picked = pickReminders(await getItems('event'), await getItems('task'), now, fired)
      const invite = notifyState() === 'default' || notifyState() === 'needs-install'
      // Chưa có quyền hệ thống: nút trên toast mời bật luôn
      const enable = invite ? { label: 'Bật thông báo', onClick: () => void ensureNotifications() } : undefined

      for (const { key, e, at } of picked.events) {
        fired[key] = now
        const left = Math.round((at - now) / 60000)
        const soon =
          left >= 1440 ? `Ngày mai lúc ${hhmm(at)}` : left > 0 ? `Bắt đầu lúc ${hhmm(at)} (còn ${left >= 60 ? `${Math.round(left / 60)} giờ` : `${left} phút`})` : left === 0 ? `Bắt đầu ngay bây giờ (${hhmm(at)})` : `Đã bắt đầu lúc ${hhmm(at)}`
        chime('remind')
        notify(e.title, soon, { tag: `e:${e.id}` })
        sonner(e.title, {
          description: soon,
          duration: 20_000,
          action:
            getFocus().phase === 'idle'
              ? { label: 'Học ngay', onClick: () => startFocus({ minutes: e.minutes, label: e.title, pageId: e.pageId ?? null, eventId: e.id, mode: 'timer' }) }
              : e.pageId
                ? { label: 'Mở ghi chú', onClick: () => openPage(e.pageId!) }
                : undefined,
          cancel: enable,
        })
      }

      for (const { key, t, at, before } of picked.tasks) {
        fired[key] = now
        const left = Math.round((at - now) / 60000)
        const body = before > 0 && left > 0 ? `Hạn lúc ${t.dueTime} (còn ${left >= 60 ? `${Math.round(left / 60)} giờ` : `${left} phút`})` : `Đến hạn ${t.dueTime}`
        chime('remind')
        notify(t.title, body, { tag: `t:${t.id}` })
        sonner(t.title, {
          description: body,
          duration: 20_000,
          action: getFocus().phase === 'idle' ? { label: 'Tập trung', onClick: () => startFocus({ label: t.title, taskId: t.id, pageId: t.pageId ?? null }) } : undefined,
          cancel: enable ?? { label: 'Xong', onClick: () => void toggleTask(t) },
        })
      }

      if (picked.overdue.length) {
        for (const k of picked.overdueKeys) fired[k] = now
        const { title, body } = overdueText(picked.overdue)
        // nhắc nhẹ: không chuông, một thông báo gộp
        notify(title, body, { tag: 'overdue' })
        sonner(title, {
          description: body,
          duration: 15_000,
          action: { label: 'Dời sang hôm nay', onClick: () => void moveToToday(picked.overdue) },
          cancel: enable ?? { label: 'Xem', onClick: () => goTasks() },
        })
      }

      // Mục tiêu: nhắc đếm ngược ở các mốc 30 / 7 / 3 / 1 ngày và đúng ngày
      const { goalReminders, countdownLabel } = await import('@/goals/model')
      const goals = (await db.items.where('kind').equals('goal').toArray()).filter((r) => !r.deleted).map((r) => ({ ...(r.data as object), id: r.id }) as import('@/goals/model').Goal)
      for (const { key, g, days } of goalReminders(goals, await getItems('event'), now, fired)) {
        fired[key] = now
        const title = days === 0 ? `Hôm nay: ${g.title}` : `${countdownLabel(days)} tới “${g.title}”`
        const body = days === 0 ? 'Đến ngày rồi. Cố lên!' : g.why ? g.why : 'Mở mục tiêu để xem cần làm gì mỗi ngày.'
        notify(title, body, { tag: `g:${g.id}` })
        sonner(title, {
          description: body,
          duration: 15_000,
          action: { label: 'Xem mục tiêu', onClick: () => goGoals(g.id) },
          cancel: enable,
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
