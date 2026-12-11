import { ArrowRight, Plus, Target } from 'lucide-react'
import { goGoals } from '@/lib/app'
import { cn } from '@/lib/utils'
import { useActiveGoals } from './store'
import { CountdownTile, dueText, PACE_CLS, PACE_TEXT, ProgressBar } from './ui'
import { openGoalDialog } from './open'

/** Trang chủ: mục tiêu đang theo đuổi (ghim trước, hạn gần trước) — mỗi ngày mở app là thấy còn bao lâu */
export default function HomeGoals() {
  const goals = useActiveGoals()
  if (!goals) return <div className="mt-10 h-24" />
  if (!goals.length)
    return (
      <button
        onClick={() => void openGoalDialog()}
        className="group mt-10 flex w-full items-center gap-3 rounded-xl border border-dashed px-3.5 py-3 text-left text-sm transition-colors hover:border-foreground/20 hover:bg-card"
      >
        <Target className="size-4 shrink-0 text-ink" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">Đặt một mục tiêu</span>
          <span className="text-muted-foreground max-sm:hidden"> · kỳ thi, số giờ học, số sách… Mực đếm ngược và nhắc bạn mỗi ngày</span>
        </span>
        <Plus className="size-4 shrink-0 text-muted-foreground" />
      </button>
    )
  const shown = goals.slice(0, 3)
  return (
    <section aria-labelledby="goals" className="mt-10">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="goals" className="text-sm font-medium text-foreground/80">
          Mục tiêu
        </h2>
        <button onClick={() => goGoals()} className="ml-auto flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          {goals.length > shown.length ? `Tất cả ${goals.length}` : 'Xem tất cả'} <ArrowRight className="size-3" />
        </button>
      </div>
      <div className={cn('grid gap-3', shown.length > 1 && 'sm:grid-cols-2', shown.length > 2 && 'lg:grid-cols-3')}>
        {shown.map((v) => (
          <button
            key={v.g.id}
            onClick={() => goGoals(v.g.id)}
            className="flex items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-card transition-colors hover:border-foreground/20"
          >
            <CountdownTile days={v.days} color={v.g.color} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{v.g.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {v.pace && v.progress.value !== null && v.pace.state !== 'on' ? <span className={PACE_CLS[v.pace.state]}>{PACE_TEXT[v.pace.state]}</span> : dueText(v)}
              </span>
              <ProgressBar value={v.progress.value ?? v.pace?.elapsed ?? 0} expected={v.progress.value !== null ? v.pace?.elapsed : null} color={v.g.color} className="mt-2 h-1" />
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
