import { createContext, useContext } from 'react'
import { FileText, NotebookPen } from 'lucide-react'
import type { PageMeta } from '@/db'
import { cn } from '@/lib/utils'

export interface Shell {
  sidebarOpen: boolean
  toggleSidebar: () => void
  openPalette: () => void
  openSettings: (tab?: import('./Settings').SettingsTab) => void
  isMobile: boolean
}

export const ShellContext = createContext<Shell>({
  sidebarOpen: true,
  toggleSidebar: () => {},
  openPalette: () => {},
  openSettings: () => {},
  isMobile: false,
})
export const useShell = () => useContext(ShellContext)

/** Biểu tượng trang: emoji người dùng chọn, hoặc nét vẽ mặc định theo loại trang */
export function PageIcon({
  meta,
  className,
  size = 16,
}: {
  meta?: Pick<PageMeta, 'icon' | 'kind'> | null
  className?: string
  size?: number
}) {
  if (meta?.icon) {
    return (
      <span className={cn('inline-grid shrink-0 place-items-center leading-none', className)} style={{ fontSize: size, width: size + 2, height: size + 2 }}>
        {meta.icon}
      </span>
    )
  }
  const Icon = meta?.kind === 'notebook' ? NotebookPen : FileText
  return <Icon className={cn('shrink-0 text-muted-foreground', className)} size={size} strokeWidth={1.7} />
}
