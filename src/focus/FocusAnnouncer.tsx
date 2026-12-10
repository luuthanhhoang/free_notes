import { useEffect, useRef, useState } from 'react'
import { remaining, useFocus, useNow } from './store'

/* Vùng thông báo cho trình đọc màn hình (VoiceOver) về hẹn giờ tập trung — vừa phải:
 * chỉ báo khi bắt đầu / tạm dừng / tiếp tục / sang giờ nghỉ / kết thúc, và khi còn 5 phút, 1 phút.
 * Không đọc từng giây (ô đồng hồ hiển thị để aria-live="off"). */
export function FocusAnnouncer() {
  const { s } = useFocus()
  const active = s.phase !== 'idle'
  const now = useNow(active && !s.pausedAt && s.mode === 'timer', 5000)
  const [msg, setMsg] = useState('')
  const prev = useRef({ phase: s.phase, paused: !!s.pausedAt, mark: 0 })

  useEffect(() => {
    const p = prev.current
    const paused = !!s.pausedAt
    let m = ''
    if (p.phase !== s.phase) {
      if (s.phase === 'focus') m = s.mode === 'timer' ? `Bắt đầu tập trung ${Math.round(s.planned / 60_000)} phút.` : 'Bắt đầu bấm giờ tập trung.'
      else if (s.phase === 'break') m = `Hết phiên tập trung. Nghỉ ${Math.round(s.planned / 60_000)} phút.`
      else m = p.phase === 'break' ? 'Hết giờ nghỉ.' : 'Đã kết thúc phiên tập trung.'
      p.mark = 0
    } else if (p.paused !== paused) m = paused ? 'Đã tạm dừng.' : 'Tiếp tục.'
    p.phase = s.phase
    p.paused = paused
    if (m) setMsg(m)
  }, [s.phase, s.pausedAt, s.mode, s.planned])

  useEffect(() => {
    if (!active || s.pausedAt || s.mode !== 'timer') return
    const left = remaining(s, now)
    const mark = left <= 60_000 ? 1 : left <= 5 * 60_000 ? 5 : 0
    if (mark && mark !== prev.current.mark && s.planned > mark * 60_000) {
      prev.current.mark = mark
      setMsg(`Còn ${mark} phút ${s.phase === 'break' ? 'nghỉ' : 'tập trung'}.`)
    }
  }, [now, active, s])

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {msg}
    </div>
  )
}
