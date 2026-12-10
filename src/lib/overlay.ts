import type { ReactNode } from 'react'

/* Hộp thoại mở từ bất cứ đâu (menu, thanh công cụ trình soạn) mà không cần sửa App:
 * gắn một gốc React riêng vào body, gỡ khi đóng. Mã của hộp thoại được nạp lười. */
export async function mountOverlay(render: (close: () => void) => ReactNode) {
  const { createRoot } = await import('react-dom/client')
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    // chờ hiệu ứng đóng của hộp thoại
    setTimeout(() => {
      root.unmount()
      el.remove()
    }, 220)
  }
  root.render(render(close))
}
