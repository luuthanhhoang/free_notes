import { useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { todayKey, type Task } from '@/lib/planner'
import { ensureNotifications, notifyState } from '@/pwa/notify'

/* Lời mời bật thông báo ngay trong app — chỉ hiện khi có việc có giờ sắp tới mà chưa có quyền.
 * Không có quyền thì Mực vẫn nhắc bằng toast + âm báo khi đang mở. */

const KEY = 'fn:notify-invite-off'

export function NotifyInvite({ tasks }: { tasks: Task[] }) {
  const [state, setState] = useState(notifyState)
  const [off, setOff] = useState(() => localStorage.getItem(KEY) === '1')
  const today = todayKey()
  const hasTimed = tasks.some((t) => t.status !== 'done' && t.due && t.due >= today && t.dueTime && t.remind !== -1)
  if (off || !hasTimed || (state !== 'default' && state !== 'needs-install')) return null
  return (
    <div className="planner-in mt-3 flex items-center gap-3 rounded-2xl border bg-ink-soft/60 px-4 py-3">
      <BellRing className="size-4 shrink-0 text-ink" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">Bật thông báo để được nhắc đúng giờ.</span>{' '}
        <span className="text-muted-foreground">Nhắc chạy khi Mực đang mở; nếu không bật, Mực vẫn báo trong app.</span>
      </p>
      <Button size="sm" onClick={async () => (await ensureNotifications(), setState(notifyState()))}>
        Bật
      </Button>
      <button
        onClick={() => (localStorage.setItem(KEY, '1'), setOff(true))}
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Ẩn lời mời"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
