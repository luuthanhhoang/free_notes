import { useSyncExternalStore } from 'react'
import type { ExternalToast } from 'sonner'

/* Thông báo nạp lười: gói sonner (~34 kB) không nằm trong gói chính.
 * Gọi toast() lúc nào cũng được — lời gọi được giữ lại tới khi hộp thông báo (Toaster) đã gắn xong rồi mới hiện.
 * Hộp thông báo gắn sau khi trang tải xong (main.tsx), hoặc ngay khi có thông báo đầu tiên. */

let wanted = false
const subs = new Set<() => void>()
let markReady: () => void = () => {}
const ready = new Promise<void>((r) => (markReady = r))

/** Toaster gọi khi đã gắn (đã đăng ký nhận thông báo của sonner) */
export const toasterMounted = () => markReady()

/** Yêu cầu gắn hộp thông báo (một lần) */
export function requestToaster() {
  if (wanted) return
  wanted = true
  subs.forEach((l) => l())
}

/** true khi cần gắn hộp thông báo */
export function useToasterWanted() {
  return useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => wanted,
  )
}

/** Như `toast` của sonner, nhưng không trả về id (không nơi nào dùng) */
export function toast(message: string, data?: ExternalToast) {
  requestToaster()
  void ready.then(() => import('sonner')).then((m) => m.toast(message, data))
}
