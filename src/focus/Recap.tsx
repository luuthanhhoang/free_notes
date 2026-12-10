import { useState } from 'react'
import { Check, FileText, Layers, Play, X } from 'lucide-react'
import { openPage, pageTitle, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useItems } from '@/lib/planner'
import { Plant, PLANTS } from './Plant'
import { focusByTask } from './stats'
import { tierOf } from './town/model'

const TIER_NAMES = ['', 'một ngôi nhà nhỏ', 'một cửa hàng', 'một trường học', 'một công trình lớn'] as const
import { dismissRecap, finishTask, saveRecapNote, startFocus, useFocus, useRecap, type Recap } from './store'

/** Thẻ “Phiên vừa xong”: ghi lại đã làm được gì, cập nhật việc, gợi ý ôn thẻ trong giờ nghỉ */
type Props = { dueCards: number; onReview: () => void; className?: string }

export function RecapCard(props: Props) {
  const recap = useRecap()
  if (!recap) return null
  return <RecapInner key={recap.sessionId} recap={recap} {...props} />
}

function RecapInner({ recap, dueCards, onReview, className }: Props & { recap: Recap }) {
  const { s } = useFocus()
  const tasks = useItems('task')
  const sessions = useItems('focus')
  const pages = usePages()
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(false)

  const task = recap.taskId ? tasks?.find((t) => t.id === recap.taskId) : undefined
  const done = task ? (focusByTask(sessions ?? []).get(task.id)?.count ?? 0) : 0
  const page = recap.pageId ? pages?.find((p) => p.id === recap.pageId) : undefined
  const enough = !!task?.estimate && done >= task.estimate
  const isBreak = s.phase === 'break'

  const save = async () => {
    await saveRecapNote(note)
    setSaved(true)
  }

  return (
    <div className={cn('focus-rise w-full max-w-lg rounded-xl border bg-background p-4 text-left shadow-card', className)} role="status">
      <div className="flex items-start gap-3">
        <Plant kind={s.plant} p={1} ground={false} tight className="h-11 w-auto shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Phiên vừa xong · {recap.minutes} phút</div>
          <div className="truncate text-xs text-muted-foreground">{task?.title ?? recap.label ?? 'Phiên tập trung'}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">Phố Mực vừa có thêm: {TIER_NAMES[tierOf(recap.minutes)]}</div>
          {recap.unlocked.length > 0 && (
            <div className="mt-1 text-xs text-ink">Mở khoá loài mới: {recap.unlocked.map((k) => PLANTS.find((p) => p.id === k)?.name).join(', ')}</div>
          )}
        </div>
        <button onClick={dismissRecap} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Đóng">
          <X className="size-4" />
        </button>
      </div>

      {/* Ghi chú nhanh */}
      <div className="mt-3 flex gap-1.5">
        <input
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            setSaved(false)
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          onBlur={() => note.trim() && !saved && save()}
          placeholder="Phiên này bạn đã làm được gì?"
          className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
          aria-label="Ghi chú cho phiên vừa xong"
        />
        <Button size="sm" variant={saved ? 'ghost' : 'outline'} className="h-9" onClick={save} disabled={!note.trim() || saved}>
          {saved ? <Check /> : null} {saved ? 'Đã lưu' : 'Lưu'}
        </Button>
      </div>

      {/* Việc đã gắn */}
      {task && task.status !== 'done' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-3 py-2">
          <div className="min-w-0 flex-1 text-xs">
            {task.estimate ? (
              <>
                <div className="flex items-center gap-1" aria-label={`${done} trên ${task.estimate} phiên dự kiến`}>
                  {Array.from({ length: Math.min(task.estimate, 12) }, (_, i) => (
                    <span key={i} className={cn('h-1.5 w-4 rounded-full', i < done ? 'bg-ink' : 'bg-border')} />
                  ))}
                  <span className="ml-1 text-muted-foreground tabular-nums">
                    {done}/{task.estimate} phiên
                  </span>
                </div>
                <div className="mt-1 text-muted-foreground">{enough ? 'Đã đủ số phiên dự kiến — xong việc chưa?' : `Còn ${task.estimate - done} phiên theo dự kiến`}</div>
              </>
            ) : (
              <span className="text-muted-foreground">Đã làm {done} phiên cho việc này</span>
            )}
          </div>
          <Button size="sm" variant={enough ? 'default' : 'outline'} onClick={() => void finishTask(task.id)}>
            <Check /> Xong việc
          </Button>
          {!isBreak && s.phase === 'idle' && !enough && (
            <Button size="sm" variant="ghost" onClick={() => startFocus({ label: task.title, taskId: task.id, pageId: task.pageId ?? null })}>
              <Play className="fill-current" /> Phiên nữa
            </Button>
          )}
        </div>
      )}
      {task?.status === 'done' && <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400">Đã đánh dấu xong “{task.title}”.</p>}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {page && (
          <Button size="sm" variant="ghost" onClick={() => openPage(page.id)}>
            <FileText /> {pageTitle(page)}
          </Button>
        )}
        {dueCards > 0 && (
          <Button size="sm" variant="ghost" onClick={onReview} title="Ôn vài thẻ ghi nhớ trong lúc nghỉ">
            <Layers /> Ôn {dueCards} thẻ {isBreak ? 'trong giờ nghỉ' : 'đến hạn'}
          </Button>
        )}
      </div>
    </div>
  )
}
