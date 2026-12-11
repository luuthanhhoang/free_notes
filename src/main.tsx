import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/lib/theme'
import './index.css'
import './pwa/pwa.css'
import '@/pwa/launch'
import { setupPwa } from '@/pwa/setup'
import App from './App'
import { requestToaster, useToasterWanted } from '@/lib/toast'
import { afterLoad } from '@/lib/idle'
import { loadRadix } from '@/components/ui/lazy'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/sync/auth'
import { installPenTapFallback } from '@/lib/penTap'
import { installKeyboardInset } from '@/lib/keyboard'
import { installErrorLog } from '@/lib/errorLog'
import { toast } from '@/lib/app'

// Nhật ký lỗi trong app (Cài đặt → Đồng bộ & dữ liệu) + thông báo nhẹ khi phải sửa nội dung trang
installErrorLog((text) => toast(text))
installPenTapFallback()
installKeyboardInset()
setupPwa()

// Hộp thông báo (sonner) nạp lười: gắn sau khi trang tải xong, hoặc ngay khi có thông báo đầu tiên
const Toaster = lazy(() => import('@/components/ui/sonner').then((m) => ({ default: m.Toaster })))
function LazyToaster() {
  const wanted = useToasterWanted()
  useEffect(() => afterLoad(requestToaster), [])
  // menu / hộp thoại / chú thích: nạp sẵn ngay sau khi trang tải xong để lần bấm đầu đã có
  useEffect(() => afterLoad(() => void loadRadix(), 500), [])
  if (!wanted) return null
  return (
    <Suspense fallback={null}>
      <Toaster
        position="bottom-center"
        containerAriaLabel="Thông báo"
        offset={96}
        mobileOffset={{ bottom: 'max(16px, env(safe-area-inset-bottom))', left: 'max(16px, env(safe-area-inset-left))', right: 'max(16px, env(safe-area-inset-right))' }}
      />
    </Suspense>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider delayDuration={400}>
        <AuthProvider>
          <App />
        </AuthProvider>
        <LazyToaster />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)
