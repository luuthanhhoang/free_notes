import { createContext, useContext } from 'react'
import { FileText, FolderClosed, FolderOpen, NotebookPen } from 'lucide-react'
import type { PageMeta } from '@/db'
import { cn } from '@/lib/utils'

export interface Shell {
  sidebarOpen: boolean
  toggleSidebar: () => void
  openPalette: () => void
  openSettings: (tab?: import('./Settings').SettingsTab) => void
  /** mở thư viện mẫu; parentId = thư mục sẽ chứa trang mới */
  openTemplates: (parentId?: string | null) => void
  isMobile: boolean
}

export const ShellContext = createContext<Shell>({
  sidebarOpen: true,
  toggleSidebar: () => {},
  openPalette: () => {},
  openSettings: () => {},
  openTemplates: () => {},
  isMobile: false,
})
export const useShell = () => useContext(ShellContext)

/** Biểu tượng trang: emoji người dùng chọn, hoặc nét vẽ mặc định theo loại trang */
export function PageIcon({
  meta,
  className,
  size = 16,
  open,
}: {
  meta?: Pick<PageMeta, 'icon' | 'kind'> | null
  className?: string
  size?: number
  /** thư mục đang mở rộng ở thanh bên */
  open?: boolean
}) {
  if (meta?.icon) {
    return (
      <span className={cn('inline-grid shrink-0 place-items-center leading-none', className)} style={{ fontSize: size, width: size + 2, height: size + 2 }}>
        {meta.icon}
      </span>
    )
  }
  const Icon = meta?.kind === 'notebook' ? NotebookPen : meta?.kind === 'folder' ? (open ? FolderOpen : FolderClosed) : FileText
  return <Icon className={cn('shrink-0 text-muted-foreground', className)} size={size} strokeWidth={1.7} />
}
