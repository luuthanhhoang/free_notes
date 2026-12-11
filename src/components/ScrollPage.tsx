import type { ReactNode } from 'react'
import { SidebarToggle } from '@/components/SidebarToggle'

/** Trang cuộn không có thanh trên: trang chủ, thùng rác… không có gì để đặt lên đó.
 *  Nút mở thanh bên / quay lại (chỉ hiện khi cần: thanh bên đang thu, điện thoại, app ngoài màn hình chính)
 *  nổi ở góc, có nền mờ riêng; khi không có nút nào thì không có gì cả — không còn dải trống hay vạch ngăn. */
export function ScrollPage({ children }: { children: ReactNode }) {
  return (
    <div className="thin-scroll h-full overflow-y-auto">
      <div className="pointer-events-none sticky top-0 z-20 h-0">
        <div className="pointer-events-auto absolute top-2 left-3 flex gap-0.5 rounded-lg bg-background/80 backdrop-blur-md empty:hidden">
          <SidebarToggle />
        </div>
      </div>
      {/* chừa chỗ cho nút nổi trên màn hẹp; màn rộng thì nội dung đã có lề trên đủ lớn */}
      <div className="pt-10 lg:pt-0">{children}</div>
    </div>
  )
}
