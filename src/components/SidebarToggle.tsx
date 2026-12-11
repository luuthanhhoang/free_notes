import { ChevronLeft, PanelLeft } from 'lucide-react'
import { useRoute } from '@/lib/app'
import { canGoBack, goBack } from '@/lib/router'
import { isStandalone, isTouch } from '@/pwa/env'
import { Button } from '@/components/ui/button'
import { useShell } from './shell'

/* Tách khỏi Topbar: trang chủ (ScrollPage) chỉ cần hai nút này, không cần cả thanh trên (chia sẻ, menu trang…) */

/** Khi mở từ màn hình chính không có nút Back của trình duyệt → tự có nút quay lại */
function BackButton() {
  const route = useRoute()
  if (route.name === 'home' || !isStandalone() || !isTouch()) return null
  return (
    <Button variant="ghost" size="icon-sm" onClick={goBack} aria-label={canGoBack() ? 'Quay lại' : 'Về trang chủ'}>
      <ChevronLeft />
    </Button>
  )
}

export function SidebarToggle() {
  const { sidebarOpen, toggleSidebar, isMobile } = useShell()
  return (
    <>
      <BackButton />
      {(!sidebarOpen || isMobile) && (
        <Button variant="ghost" size="icon-sm" onClick={toggleSidebar} aria-label="Mở thanh bên">
          <PanelLeft />
        </Button>
      )}
    </>
  )
}
