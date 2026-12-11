import { useSyncExternalStore } from 'react'
import { onDatabaseChange } from '@/db'
import { onCardsChanged } from '@/lib/flashcards'

/* Số thẻ cần ôn hôm nay cho thanh bên / Tập trung / Hôm nay. Tách khỏi ./store để thanh bên không kéo cả
 * bộ máy Ôn tập (FSRS, xếp lượt, ghi gộp) vào gói chính: lượt đếm nạp ./store khi chạy lần đầu (sau lần vẽ đầu). */

/* Một lượt đếm dùng chung cho mọi nơi hiện số (thanh bên, Tập trung, Hôm nay): trước đây mỗi nơi tự đọc lại
 * mọi trang — mở app là đọc cả kho thẻ hai, ba lần cùng lúc. Lượt đang chạy thì gộp yêu cầu mới vào một lượt sau. */
let dueValue = 0
let dueRunning = false
let dueAgain = false
const dueSubs = new Set<() => void>()
function refreshDue() {
  if (dueRunning) {
    dueAgain = true
    return
  }
  dueRunning = true
  import('./store')
    .then((m) => m.dueCounts())
    .then((c) => {
      const n = c.fresh + c.learning + c.review
      if (n !== dueValue) {
        dueValue = n
        dueSubs.forEach((l) => l())
      }
    })
    .catch(() => {})
    .finally(() => {
      dueRunning = false
      if (dueAgain) {
        dueAgain = false
        refreshDue()
      }
    })
}
let offDueWatch: (() => void) | null = null
function subscribeDue(l: () => void) {
  dueSubs.add(l)
  if (!offDueWatch) {
    const off = onCardsChanged(refreshDue)
    const t = window.setInterval(refreshDue, 5 * 60_000)
    const onVis = () => document.visibilityState === 'visible' && refreshDue()
    document.addEventListener('visibilitychange', onVis)
    offDueWatch = () => {
      off()
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }
  // như trước: nơi nào mới hiện số thì đếm lại (gộp nếu nhiều nơi cùng lúc)
  refreshDue()
  return () => {
    dueSubs.delete(l)
    if (!dueSubs.size) {
      offDueWatch?.()
      offDueWatch = null
    }
  }
}
onDatabaseChange(() => {
  dueValue = 0
  dueSubs.forEach((l) => l())
})

/** Tổng số lượt cần ôn hôm nay (mới + đang học + ôn), tự cập nhật */
export function useDueCount() {
  return useSyncExternalStore(subscribeDue, () => dueValue)
}

