import { registerSW } from 'virtual:pwa-register'
import { toast } from '@/lib/toast'
import { navigate } from '@/lib/router'
import { isIOS, isStandalone } from './env'

/* Mọi thứ để Mực chạy như app thật khi mở từ màn hình chính:
 * báo bản mới thay vì đổi ngầm, giữ dữ liệu bền, mở liên kết ngoài bằng trình duyệt hệ thống. */

const HOUR = 60 * 60 * 1000

/** Lưu nốt những gì đang gõ dở (trang văn bản & sổ viết tay đều lưu khi nghe "beforeunload") rồi mới tải lại */
async function flushThenReload(update: (reload?: boolean) => Promise<void>) {
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  window.dispatchEvent(new Event('beforeunload'))
  await new Promise((r) => setTimeout(r, 600))
  await update(true)
  // Phòng khi service worker không tự tải lại (đã kích hoạt từ trước)
  setTimeout(() => location.reload(), 1500)
}

function setupUpdates() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let shown = false
  const update = registerSW({
    onNeedRefresh() {
      if (shown) return
      shown = true
      toast('Có bản mới của Mực', {
        description: 'Ghi chú của bạn được giữ nguyên.',
        duration: Infinity,
        id: 'pwa-update',
        action: { label: 'Tải lại', onClick: () => void flushThenReload(update) },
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
  void persistStorage()
}
