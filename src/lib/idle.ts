/** Chạy sau khi trang tải xong (sự kiện load), chờ thêm `delay` ms, rồi đợi trình duyệt rảnh — cho những việc không cần cho lần vẽ đầu,
 *  để chúng không tranh băng thông / CPU với gói chính trên mạng chậm. Trả về hàm huỷ. */
export function afterLoad(fn: () => void, timeout = 3000, delay = 0): () => void {
  let cancel = () => {}
  let done = false
  const idle = () => {
    if (done) return
    if (delay) {
      const id = setTimeout(() => {
        delay = 0
        idle()
      }, delay)
      cancel = () => clearTimeout(id)
      return
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(fn, { timeout })
      cancel = () => window.cancelIdleCallback(id)
    } else {
      // Safari chưa có requestIdleCallback
      const id = setTimeout(fn, 300)
      cancel = () => clearTimeout(id)
    }
  }
  if (document.readyState === 'complete') idle()
  else {
    window.addEventListener('load', idle, { once: true })
    cancel = () => window.removeEventListener('load', idle)
  }
  return () => {
    done = true
    cancel()
  }
}
