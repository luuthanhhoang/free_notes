import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SidebarToggle } from '@/components/Topbar'

/** Trang cuộn có thanh trên dính: nội dung trôi bên dưới lớp mờ, hiện vạch ngăn khi đã cuộn
 *  (không còn cảnh chữ bị "cắt" dưới một dải trống cùng màu nền). */
export function ScrollPage({ children, header }: { children: ReactNode; header?: ReactNode }) {
  const [scrolled, setScrolled] = useState(false)
  return (
    <div className="thin-scroll h-full overflow-y-auto" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}>
      <header
        className={cn(
          'sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md transition-colors duration-200',
          scrolled ? 'border-border' : 'border-transparent',
        )}
      >
        <SidebarToggle />
        {header}
      </header>
      {children}
    </div>
  )
}
