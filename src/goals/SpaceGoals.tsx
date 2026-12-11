import { ArrowRight, Target } from 'lucide-react'
import { goGoals } from '@/lib/app'
import { cn } from '@/lib/utils'
import { useActiveGoals } from './store'
import { CountdownTile, dueText, PACE_CLS, PACE_TEXT, ProgressBar } from './ui'

/** Trang không gian: mục tiêu gắn với không gian này (ẩn khi chưa có — nút "Đặt mục tiêu" nằm ở hàng thao tác nhanh) */
export function SpaceGoals({ folderId }: { folderId: string }) {
  const goals = useActiveGoals()?.filter((v) => v.g.folderId === folderId)
  if (!goals?.length) return null
  return (
    <section className="rounded-xl border bg-card p-3 shadow-card md:col-span-2">
      <div className="mb-2 flex items-center gap-2 px-1">
        <Target className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-medium">Mục tiêu</h2>
        <button onClick={() => goGoals()} className="ml-auto flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          Tất cả mục tiêu <ArrowRight className="size-3" />
        </button>
      </div>
      <div className={cn('grid gap-2', goals.length > 1 && 'sm:grid-cols-2')}>
        {goals.map((v) => (
          <button key={v.g.id} onClick={() => goGoals(v.g.id)} className="flex items-center gap-3 rounded-lg px-1.5 py-1.5 text-left hover:bg-accent/50">
            <CountdownTile days={v.days} color={v.g.color} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{v.g.title}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate">{v.progress.value !== null ? v.progress.label : dueText(v)}</span>
                {v.pace && v.progress.value !== null && <span className={cn('ml-auto shrink-0', PACE_CLS[v.pace.state])}>{PACE_TEXT[v.pace.state]}</span>}
              </span>
              {v.progress.value !== null && <ProgressBar value={v.progress.value} expected={v.pace?.elapsed} color={v.g.color} className="mt-1.5 h-1" />}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
