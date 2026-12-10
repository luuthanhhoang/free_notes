import { useCallback, useEffect, useRef, useState } from 'react'

/* Kéo thả sắp xếp dùng Pointer Events — chạy cả chuột lẫn cảm ứng (HTML5 drag không chạy trên iPhone/iPad).
 * - Chuột / bút: kéo quá 5px là bắt đầu.
 * - Cảm ứng: nhấn giữ ~350ms rồi kéo (vuốt ngay thì vẫn cuộn trang bình thường).
 * Vùng thả: phần tử có data-drop-group="<khoá>"; mỗi dòng có data-drag-id="<id>". */

export interface DropAt {
  group: string
  /** thả vào trước dòng này; null = cuối nhóm */
  beforeId: string | null
}

const HOLD = 350

export function useSortable(onDrop: (id: string, at: DropAt) => void) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<DropAt | null>(null)
  const cb = useRef(onDrop)
  cb.current = onDrop
  const cleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0 || cleanup.current) return
    const target = e.target as HTMLElement
    const handle = target.closest('[data-drag-handle]')
    if (!handle && target.closest('button, input, textarea, select, a, [role="checkbox"], [data-no-drag]')) return
    const el = e.currentTarget
    const touch = e.pointerType === 'touch'
    const x0 = e.clientX
    const y0 = e.clientY
    let x = x0
    let y = y0
    let active = false
    let ghost: HTMLElement | null = null
    let at: DropAt | null = null
    let raf = 0
    let timer = 0
    const scroller = el.closest<HTMLElement>('[data-drag-scroll]')

    const hit = () => {
      const under = document.elementFromPoint(x, y) as HTMLElement | null
      const groupEl = under?.closest<HTMLElement>('[data-drop-group]')
      if (!groupEl) return null
      const rows = [...groupEl.querySelectorAll<HTMLElement>('[data-drag-id]')].filter((r) => r.closest('[data-drop-group]') === groupEl)
      let beforeId: string | null = null
      for (const r of rows) {
        const b = r.getBoundingClientRect()
        if (y < b.top + b.height / 2) {
          beforeId = r.dataset.dragId!
          break
        }
      }
      return { group: groupEl.dataset.dropGroup!, beforeId }
    }

    const tick = () => {
      if (!active) return
      if (ghost) ghost.style.transform = `translate(${x - x0}px, ${y - y0}px) rotate(1.2deg) scale(1.02)`
      const next = hit()
      if (next?.group !== at?.group || next?.beforeId !== at?.beforeId) {
        at = next
        setOver(next)
      }
      // tự cuộn khi kéo sát mép
      if (scroller) {
        const r = scroller.getBoundingClientRect()
        const edge = 56
        if (y < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - y) / 4)
        else if (y > r.bottom - edge) scroller.scrollTop += Math.ceil((y - (r.bottom - edge)) / 4)
      }
      raf = requestAnimationFrame(tick)
    }

    const start = () => {
      active = true
      const rect = el.getBoundingClientRect()
      ghost = el.cloneNode(true) as HTMLElement
      Object.assign(ghost.style, {
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        margin: '0',
        zIndex: '1000',
        pointerEvents: 'none',
        transition: 'transform 60ms linear',
      })
      ghost.classList.add('drag-ghost')
      document.body.appendChild(ghost)
      document.body.classList.add('is-dragging')
      if (touch) navigator.vibrate?.(8)
      setDragId(id)
      raf = requestAnimationFrame(tick)
    }

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      x = ev.clientX
      y = ev.clientY
      if (active) return
      const d = Math.hypot(x - x0, y - y0)
      if (touch) {
        if (d > 8) end(false)
      } else if (d > 5) start()
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      end(ev.type === 'pointerup')
    }
    // Khi đang kéo bằng tay: chặn cuộn trang
    const touchMove = (ev: TouchEvent) => {
      if (active) ev.preventDefault()
    }
    const swallowClick = (ev: MouseEvent) => {
      ev.stopPropagation()
      ev.preventDefault()
    }
    const ctx = (ev: Event) => active && ev.preventDefault()

    function end(drop: boolean) {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('touchmove', touchMove)
      window.removeEventListener('contextmenu', ctx)
      cleanup.current = null
      if (!active) return
      ghost?.remove()
      document.body.classList.remove('is-dragging')
      // nhả chuột sau khi kéo sẽ sinh “click” → nuốt đi để không mở chi tiết việc
      window.addEventListener('click', swallowClick, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallowClick, { capture: true }), 50)
      setDragId(null)
      setOver(null)
      active = false
      if (drop) at = hit()
      if (drop && at) cb.current(id, at)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('touchmove', touchMove, { passive: false })
    window.addEventListener('contextmenu', ctx)
    if (touch || handle) timer = window.setTimeout(start, touch && !handle ? HOLD : 0)
    cleanup.current = () => end(false)
  }, [])

  return { dragId, over, onPointerDown }
}
