import { useEffect, useRef } from 'react'
import { classifyTap } from './gestures'

/* Cử chỉ ngón tay trên bàn viết (iPad):
 *  - chụm/mở hai ngón: phóng to, thu nhỏ — xem trước bằng CSS transform (mượt 120Hz),
 *    nhả tay mới vẽ lại canvas ở độ phân giải mới
 *  - chạm hai ngón: hoàn tác · chạm ba ngón: làm lại
 *  - chạm đúp một ngón: đổi qua lại công cụ (thay cho chạm đúp thân Apple Pencil)
 * Bút (touchType 'stylus') không bao giờ được tính là ngón tay. */

export interface PinchResult {
  /** hệ số phóng so với lúc bắt đầu chụm */
  scale: number
  /** tâm hai ngón lúc bắt đầu và lúc nhả (toạ độ màn hình) */
  from: { x: number; y: number }
  to: { x: number; y: number }
}

interface Options {
  deskRef: React.RefObject<HTMLElement | null>
  contentRef: React.RefObject<HTMLElement | null>
  /** giới hạn hệ số phóng của lần chụm này (theo mức phóng hiện tại) */
  clampScale: (s: number) => number
  onPinchEnd: (r: PinchResult) => void
  onUndo: () => void
  onRedo: () => void
  /** trả về false khi chạm đúp không nên đổi công cụ (vd: ngón tay đang dùng để vẽ) */
  onDoubleTap?: () => boolean | void
  enabled: boolean
}

/** Trang đang dùng ngón tay cho việc khác (kéo/xoay thước) → bàn viết không chụm/hoàn tác */
export const gestureClaim = { active: false }

const isStylus = (t: Touch) => (t as Touch & { touchType?: string }).touchType === 'stylus'

export function useDeskGestures(opts: Options) {
  const o = useRef(opts)
  o.current = opts

  useEffect(() => {
    const desk = opts.deskRef.current
    if (!desk || !opts.enabled) return
    const fingers = new Map<number, { x0: number; y0: number; x: number; y: number }>()
    let g: { start: number; max: number; travel: number; pinched: boolean } | null = null
    let pinch: { d0: number; m0: { x: number; y: number }; ox: number; oy: number; s: number; m: { x: number; y: number } } | null = null
    let lastTap = { t: 0, x: 0, y: 0 }

    const pts = () => [...fingers.values()]
    const mid = () => {
      const [a, b] = pts()
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const spread = () => {
      const [a, b] = pts()
      return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
    }
    const setTransform = (v: string) => {
      const c = o.current.contentRef.current
      if (c) c.style.transform = v
    }
    const startPinch = () => {
      const c = o.current.contentRef.current
      if (!c) return
      const r = c.getBoundingClientRect()
      const m0 = mid()
      pinch = { d0: spread(), m0, ox: m0.x - r.left, oy: m0.y - r.top, s: 1, m: m0 }
      c.style.willChange = 'transform'
    }
    const endPinch = (commit: boolean) => {
      const p = pinch
      pinch = null
      const c = o.current.contentRef.current
      if (c) c.style.willChange = ''
      if (!p) return
      const moved = Math.abs(p.s - 1) > 0.015 || Math.hypot(p.m.x - p.m0.x, p.m.y - p.m0.y) > 4
      if (commit && moved) {
        if (g) g.pinched = true
        // transform được gỡ khi bản phóng mới đã dựng xong (tránh nháy)
        o.current.onPinchEnd({ scale: p.s, from: p.m0, to: p.m })
      } else setTransform('')
    }

    const onStart = (e: TouchEvent) => {
      if (gestureClaim.active) {
        endPinch(false)
        g = null
        fingers.clear()
        return
      }
      for (const t of Array.from(e.changedTouches)) {
        if (isStylus(t)) continue
        fingers.set(t.identifier, { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY })
      }
      if (!fingers.size) return
      if (!g) g = { start: e.timeStamp, max: 0, travel: 0, pinched: false }
      g.max = Math.max(g.max, fingers.size)
      if (fingers.size === 2) {
        e.preventDefault() // chặn cuộn/phóng cả trang của Safari, tự xử lý
        startPinch()
      } else if (fingers.size > 2) {
        e.preventDefault()
        endPinch(false)
      }
    }
    const onMove = (e: TouchEvent) => {
      let any = false
      for (const t of Array.from(e.changedTouches)) {
        const f = fingers.get(t.identifier)
        if (!f) continue
        any = true
        f.x = t.clientX
        f.y = t.clientY
        if (g) g.travel = Math.max(g.travel, Math.hypot(f.x - f.x0, f.y - f.y0))
      }
      if (!any || fingers.size < 2) return
      if (gestureClaim.active) {
        // ngón tay vừa được trang nhận để kéo thước → bỏ cử chỉ của bàn viết
        endPinch(false)
        g = null
        fingers.clear()
        return
      }
      if (e.cancelable) e.preventDefault()
      if (!pinch || fingers.size !== 2) return
      const s = o.current.clampScale(spread() / pinch.d0)
      const m = mid()
      pinch.s = s
      pinch.m = m
      const tx = m.x - pinch.m0.x + pinch.ox * (1 - s)
      const ty = m.y - pinch.m0.y + pinch.oy * (1 - s)
      setTransform(`translate3d(${tx}px, ${ty}px, 0) scale(${s})`)
    }
    const onEnd = (e: TouchEvent) => {
      let any = false
      for (const t of Array.from(e.changedTouches)) if (fingers.delete(t.identifier)) any = true
      if (!any) return
      if (pinch && fingers.size < 2) endPinch(e.type === 'touchend')
      if (fingers.size || !g) return
      const gest = g
      g = null
      if (gest.pinched || e.type === 'touchcancel') return
      const info = { fingers: gest.max, duration: e.timeStamp - gest.start, travel: gest.travel }
      const kind = classifyTap(info)
      if (kind === 'undo') o.current.onUndo()
      else if (kind === 'redo') o.current.onRedo()
      else if (gest.max === 1 && info.duration < 260 && info.travel < 10) {
        const t = e.changedTouches[0]
        const now = e.timeStamp
        if (now - lastTap.t < 320 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 36) {
          lastTap = { t: 0, x: 0, y: 0 }
          o.current.onDoubleTap?.()
        } else lastTap = { t: now, x: t.clientX, y: t.clientY }
      }
    }
    // Safari: sự kiện riêng cho chụm hai ngón — chặn để cả ứng dụng không bị phóng to
    const stopGesture = (e: Event) => e.preventDefault()

    desk.addEventListener('touchstart', onStart, { passive: false })
    desk.addEventListener('touchmove', onMove, { passive: false })
    desk.addEventListener('touchend', onEnd)
    desk.addEventListener('touchcancel', onEnd)
    desk.addEventListener('gesturestart', stopGesture)
    desk.addEventListener('gesturechange', stopGesture)
    return () => {
      desk.removeEventListener('touchstart', onStart)
      desk.removeEventListener('touchmove', onMove)
      desk.removeEventListener('touchend', onEnd)
      desk.removeEventListener('touchcancel', onEnd)
      desk.removeEventListener('gesturestart', stopGesture)
      desk.removeEventListener('gesturechange', stopGesture)
      setTransform('')
    }
  }, [opts.enabled, opts.deskRef, opts.contentRef])
}
