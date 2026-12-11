import { toast } from '@/lib/toast'
import { askNotifications } from '@/focus/alerts'
import { isIOS, isStandalone } from './env'

/* Xin quyền thông báo có giải thích, thay vì im lặng khi không được.
 * iOS 16.4+: chỉ app đã "Thêm vào MH chính" mới có thông báo; Safari thường không có API Notification.
 * Nhắc hẹn chỉ chạy khi Mực đang mở (quyết định đã chốt) — nói rõ để người dùng không chờ nhầm. */

export type NotifyState = 'granted' | 'denied' | 'default' | 'needs-install' | 'unsupported'

export function notifyState(): NotifyState {
  if (typeof Notification === 'undefined') return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  return Notification.permission
}

/** Gọi trong lúc người dùng vừa bấm (iOS chỉ cho xin quyền trong cử chỉ người dùng) */
export async function ensureNotifications(): Promise<boolean> {
  const s = notifyState()
  if (s === 'granted') return true
  if (s === 'needs-install') {
    toast('Muốn nhận thông báo nhắc hẹn trên iPhone/iPad?', {
      description: 'Thêm Mực vào Màn hình chính (Chia sẻ → Thêm vào MH chính, cần iOS 16.4 trở lên) rồi mở Mực từ biểu tượng đó. Trong lúc này, Mực vẫn nhắc bằng âm báo khi đang mở.',
      duration: 12_000,
    })
    return false
  }
  if (s === 'unsupported') return false
  if (s === 'denied') {
    toast('Thông báo đang bị chặn', {
      description: isIOS()
        ? 'Mở Cài đặt → Thông báo → Mực để bật lại. Mực vẫn nhắc bằng âm báo khi đang mở.'
        : 'Bật lại trong phần quyền của trang (biểu tượng ổ khoá cạnh địa chỉ) hoặc Cài đặt ứng dụng. Mực vẫn nhắc bằng âm báo khi đang mở.',
      duration: 10_000,
    })
    return false
  }
  try {
    return await askNotifications()
  } catch {
    return false
  }
}
