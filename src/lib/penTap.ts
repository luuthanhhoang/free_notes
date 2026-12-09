/* Lưới an toàn cho Apple Pencil trên Safari iPadOS.
 * Safari đôi khi không phát "click" sau một cú chạm bút (vd: phần tử đổi giao diện khi bút lơ lửng,
 * hay cú chạm hơi trượt). Nếu bút chạm-nhấc gọn trên cùng một nút mà không có click nào theo sau,
 * tự bấm hộ nút đó — đúng một lần, không bao giờ bấm đôi. */

const CLICKABLE =
  'button, a[href], label, summary, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], input[type="checkbox"], input[type="radio"]'

let installed = false

export function installPenTapFallback() {
  if (installed || typeof window === 'undefined') return
  installed = true
  let down: { id: number; el: HTMLElement; x: number; y: number; t: number } | null = null
  let timer = 0
  let clicked = false

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'pen') return
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(CLICKABLE)
      // vùng viết (canvas) không phải nút: không can thiệp
      down = el && !el.closest('.ink-live') ? { id: e.pointerId, el, x: e.clientX, y: e.clientY, t: e.timeStamp } : null
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      const d = down
      down = null
      if (!d || e.pointerId !== d.id) return
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || e.timeStamp - d.t > 600) return
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(CLICKABLE)
      if (el !== d.el) return
      clicked = false
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (clicked || !d.el.isConnected || (d.el as HTMLButtonElement).disabled) return
        d.el.click()
      }, 280)
    },
    true,
  )
  window.addEventListener('click', () => (clicked = true), true)
}
