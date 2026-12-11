/* Bàn phím ảo che ô đang gõ.
 * iOS Safari (và Chrome Android từ bản 108 nếu không khai interactive-widget) không thu nhỏ khung bố cục khi bàn phím hiện:
 * chỉ "khung nhìn thấy" (visualViewport) nhỏ lại. App cuộn trong một khung riêng (main), nên trình duyệt không tự đẩy
 * con trỏ lên khỏi bàn phím. Ở đây:
 *  - đo phần bị bàn phím che → biến CSS --keyboard-inset (px) cho thanh / tấm đáy muốn né;
 *  - lúc bàn phím vừa hiện (hoặc focus ô khác khi bàn phím đang mở): con trỏ / ô đang gõ nằm dưới bàn phím thì cuộn khung chứa nó lên;
 *  - trình soạn văn bản (ProseMirror) giữ con trỏ cách mép bàn phím khi gõ xuống dòng: keyboardScrollMargin.
 * Máy tính không có bàn phím ảo: inset = 0, không làm gì. */

let inset = 0

/** Phần màn hình bị bàn phím ảo che, px (0 khi không có) */
export const keyboardInset = () => inset

/** scrollMargin cho ProseMirror: như mặc định (5px), cạnh dưới cộng thêm phần bàn phím che */
export const keyboardScrollMargin = {
  top: 5,
  left: 5,
  right: 5,
  get bottom() {
    return 5 + (inset ? inset + 16 : 0)
  },
}

const editable = (el: Element | null): el is HTMLElement =>
  !!el && ((el as HTMLElement).isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color|file)$/.test((el as HTMLInputElement).type)))

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

/** Cuộn để con trỏ (hoặc ô nhập) nằm trong phần nhìn thấy, phía trên bàn phím */
function reveal() {
  const vv = window.visualViewport
  const el = document.activeElement
  if (!vv || !inset || !editable(el)) return
  let rect: DOMRect | undefined
  if (el.isContentEditable) {
    const sel = document.getSelection()
    if (sel?.rangeCount) {
      const r = sel.getRangeAt(0).cloneRange()
      r.collapse(false)
      rect = r.getClientRects()[0] ?? r.getBoundingClientRect()
    }
  }
  if (!rect || (!rect.height && !rect.top)) rect = el.getBoundingClientRect()
  const bottom = vv.offsetTop + vv.height - 16
  if (rect.bottom <= bottom) return
  scrollParent(el)?.scrollBy({ top: rect.bottom - bottom })
}

export function installKeyboardInset() {
  const vv = window.visualViewport
  if (!vv || !matchMedia('(pointer: coarse)').matches) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const measure = () => {
    const next = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    // < 80px: thanh gợi ý / thu phóng của trình duyệt, không phải bàn phím
    const kb = next >= 80 ? next : 0
    if (kb === inset) return
    const opened = kb > inset
    inset = kb
    document.documentElement.style.setProperty('--keyboard-inset', `${kb}px`)
    if (opened) {
      clearTimeout(timer)
      // chờ bàn phím trượt lên xong và Safari tự cuộn (nếu có) rồi mới chỉnh
      timer = setTimeout(reveal, 250)
    }
  }
  vv.addEventListener('resize', measure)
  vv.addEventListener('scroll', measure)
  // chuyển sang ô khác khi bàn phím đang mở
  document.addEventListener('focusin', () => {
    if (!inset) return
    clearTimeout(timer)
    timer = setTimeout(reveal, 300)
  })
}
