import { Cloud, CloudOff, RefreshCw } from 'lucide-react'
import { useSync } from '@/sync/auth'
import { cn } from '@/lib/utils'

/* Tách khỏi Settings để thanh bên dùng mà không kéo cả hộp Cài đặt vào gói chính */

export function SyncBadge({ compact }: { compact?: boolean }) {
  const s = useSync()
  const map = {
    off: { Icon: CloudOff, label: 'Chỉ trên máy', cls: 'text-muted-foreground' },
    idle: { Icon: Cloud, label: s.pending ? 'Chờ đồng bộ' : 'Đã đồng bộ', cls: 'text-emerald-600 dark:text-emerald-400' },
    syncing: { Icon: RefreshCw, label: 'Đang đồng bộ', cls: 'text-ink' },
    offline: { Icon: CloudOff, label: 'Ngoại tuyến', cls: 'text-amber-600 dark:text-amber-400' },
    error: { Icon: CloudOff, label: 'Lỗi đồng bộ', cls: 'text-destructive' },
  }[s.status]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', map.cls)} title={map.label}>
      <map.Icon className={cn('size-3.5', s.status === 'syncing' && 'animate-spin')} />
      {!compact && map.label}
    </span>
  )
}
