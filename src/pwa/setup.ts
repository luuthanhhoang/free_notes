import { registerSW } from 'virtual:pwa-register'
import { toast } from '@/lib/toast'
import { navigate } from '@/lib/router'
import { isIOS, isStandalone } from './env'

/* Mọi thứ để Mực chạy như app thật khi mở từ màn hình chính:
 * báo bản mới thay vì đổi ngầm, giữ dữ liệu bền, mở liên kết ngoài bằng trình duyệt hệ thống. */

const HOUR = 60 * 60 * 1000
/** Mở app (hoặc quay lại sau một lúc) mà chưa kịp gõ gì: có bản mới trong khoảng này thì đổi luôn */
const FRESH_MS = 20_000
/** Rời app lâu hơn ngần này rồi quay lại cũng tính như mở mới */
const AWAY_MS = 5 * 60 * 1000

/** Lưu nốt những gì đang gõ dở (trang văn bản & sổ viết tay đều lưu khi nghe "beforeunload") rồi mới tải lại */
async function flushThenReload(update: (reload?: boolean) => Promise<void>) {
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  window.dispatchEvent(new Event('beforeunload'))
  await new Promise((r) => setTimeout(r, 600))
  await update(true)
  // Phòng khi service worker không tự tải lại (đã kích hoạt từ trước)
  setTimeout(() => location.reload(), 1500)
}

/* Cập nhật bản mới (docs/pwa-man-hinh-chinh.md):
 * Trước đây bản mới chỉ được dùng khi bấm "Tải lại" trên thông báo — trên điện thoại, tab và app từ màn hình chính
 * hầu như không bao giờ đóng hẳn, nên bỏ qua thông báo là kẹt ở bản cũ vô thời hạn.
 * Giờ bản mới tự vào ở lúc không làm gián đoạn:
 *  - vừa mở app / quay lại sau ≥ 5 phút và chưa gõ, chạm gì → đổi ngay (tải lại gần như không thấy);
 *  - rời app (chuyển app, khoá máy, chuyển tab) → lưu nốt rồi đổi trong nền;
 *  - đang dùng → vẫn hiện thông báo "Tải lại" như cũ, không ép tải lại giữa chừng. */
function setupUpdates() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let waiting = false
  let applying = false
  let shown = false
  let freshUntil = Date.now() + FRESH_MS
  let hiddenAt = 0

  const apply = () => {
    if (applying) return
    applying = true
    void flushThenReload(update)
  }

  // Người dùng bắt đầu làm gì đó → hết "vừa mở", không tự tải lại nữa
  const touched = () => (freshUntil = 0)
  for (const ev of ['keydown', 'pointerdown', 'input'] as const) window.addEventListener(ev, touched, { capture: true, passive: true })

  const update = registerSW({
    onNeedRefresh() {
      waiting = true
      if (Date.now() < freshUntil || document.visibilityState === 'hidden') return apply()
      if (shown) return
      shown = true
      toast('Có bản mới của Mực', {
        description: 'Ghi chú của bạn được giữ nguyên. Mực cũng tự cập nhật khi bạn rời app.',
        duration: Infinity,
        id: 'pwa-update',
        action: { label: 'Tải lại', onClick: apply },
        cancel: { label: 'Để sau', onClick: () => {} },
        onDismiss: () => {
          shown = false
        },
      })
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return
      // App mở từ màn hình chính có thể chạy cả ngày: tự kiểm tra bản mới mỗi giờ và mỗi lần quay lại
      const check = () => {
        if (navigator.onLine && document.visibilityState === 'visible') reg.update().catch(() => {})
      }
      setInterval(check, HOUR)
      document.addEventListener('visibilitychange', check)
    },
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      if (waiting) apply()
    } else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) {
      freshUntil = Date.now() + FRESH_MS
    }
  })
}

/** Sau khi triển khai bản mới, trang cũ còn mở có thể đòi một gói lười đã bị xoá khỏi máy chủ
 * ("Failed to fetch dynamically imported module") → tải lại để lấy bản mới, tối đa một lần mỗi phút. */
function setupStaleChunkReload() {
  window.addEventListener('vite:preloadError', (e) => {
    const KEY = 'fn:chunk-reload'
    const last = Number(sessionStorage.getItem(KEY) || 0)
    if (Date.now() - last < 60_000) return
    sessionStorage.setItem(KEY, String(Date.now()))
    e.preventDefault()
    window.dispatchEvent(new Event('beforeunload'))
    setTimeout(() => location.reload(), 300)
  })
}

/** Xin trình duyệt giữ IndexedDB, không tự xoá khi máy thiếu dung lượng.
 * Chrome/Safari quyết định ngầm (app đã cài gần như luôn được); Firefox sẽ hỏi nên chỉ gọi khi đã cài. */
async function persistStorage() {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return
    if (/Firefox/.test(navigator.userAgent) && !isStandalone()) return
    await navigator.storage.persist()
  } catch {
    /* không hỗ trợ — bỏ qua */
  }
}

/** Trong cửa sổ app không có thanh địa chỉ: liên kết ngoài phải mở bằng trình duyệt hệ thống,
 * liên kết nội bộ (/p/…, /focus) đi bằng router thay vì tải lại cả trang. */
function setupLinks() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || a.hasAttribute('download') || a.closest('[contenteditable="true"]')) return
    let url: URL
    try {
      url = new URL(a.href, location.href)
    } catch {
      return
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return
    if (url.origin === location.origin) {
      if (a.target && a.target !== '_self') return
      if (url.pathname.startsWith('/assets/') || /\.\w+$/.test(url.pathname)) return
      e.preventDefault()
      navigate(url.pathname + url.search)
    } else if (isStandalone() && !a.target) {
      e.preventDefault()
      window.open(url.href, '_blank', 'noopener,noreferrer')
    }
  })
}

/** iOS: chặn tự phóng to khi chạm ô nhập có chữ < 16px. iOS vẫn cho người dùng chụm để phóng
 * (bỏ qua maximum-scale với cử chỉ tay), nên không mất khả năng phóng to; Android không cần. */
function preventInputZoom() {
  if (!isIOS()) return
  const m = document.querySelector('meta[name="viewport"]')
  const c = m?.getAttribute('content') ?? ''
  if (m && !c.includes('maximum-scale')) m.setAttribute('content', `${c}, maximum-scale=1`)
}

export function setupPwa() {
  const root = document.documentElement
  if (isStandalone()) root.dataset.standalone = ''
  if (isIOS()) root.dataset.ios = ''
  preventInputZoom()
  setupLinks()
  setupUpdates()
  setupStaleChunkReload()
  void persistStorage()
}
