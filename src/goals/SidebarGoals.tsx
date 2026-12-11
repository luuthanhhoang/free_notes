import { Target } from 'lucide-react'
import { goGoals } from '@/lib/app'
import { cn } from '@/lib/utils'
import { countdownLabel } from './model'
import { useActiveGoals } from './store'
import { ProgressRing } from './ui'

/** Thanh bên: nút "Mục tiêu" + các mục tiêu đã ghim (đếm ngược, vòng tiến độ) — luôn trong tầm mắt */
export function SidebarGoals({ activeId, onList }: { activeId: string | null; onList: boolean }) {
  const goals = useActiveGoals()
  const pinned = (goals ?? []).filter((v) => v.g.pinned).slice(0, 4)
  const nearest = goals?.find((v) => v.days !== null && v.days >= 0)
  return (
    <>
      <button
        onClick={() => goGoals()}
        className={cn(
          'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-foreground',
          onList && 'bg-sidebar-accent text-foreground',
        )}
      >
        <span className="text-muted-foreground">
          <Target className="size-4" />
        </span>
        Mục tiêu
        {!pinned.length && nearest && nearest.days !== null && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{nearest.days === 0 ? 'Hôm nay' : `${nearest.days} ngày`}</span>}
      </button>
      {pinned.length > 0 && (
        <ul className="mb-1 ml-[1.05rem] border-l border-sidebar-border pl-1.5" aria-label="Mục tiêu đã ghim">
          {pinned.map((v) => {
            const urgent = v.days !== null && v.days <= 3
            return (
              <li key={v.g.id}>
                <button
                  onClick={() => goGoals(v.g.id)}
                  title={`${v.g.title}${v.days !== null ? ' · ' + countdownLabel(v.days) : ''}${v.progress.value !== null ? ' · ' + v.progress.label : ''}`}
                  className={cn(
                    'flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-[13px] text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-foreground',
                    activeId === v.g.id && 'bg-sidebar-accent text-foreground',
                  )}
                >
                  <ProgressRing value={v.progress.value ?? v.pace?.elapsed ?? null} color={v.g.color} size={15} stroke={2.2} className="text-foreground" />
                  <span className="min-w-0 flex-1 truncate text-left">{v.g.title}</span>
                  {v.days !== null && (
                    <span
                      className={cn('shrink-0 text-[11px] tabular-nums', urgent ? 'rounded-full px-1.5 font-semibold text-white' : 'text-muted-foreground')}
                      style={urgent ? { background: v.g.color } : undefined}
                    >
                      {v.days < 0 ? `quá ${-v.days} ngày` : v.days === 0 ? 'Hôm nay' : `${v.days} ngày`}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
