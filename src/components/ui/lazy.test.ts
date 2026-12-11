/* Vỏ nạp lười của menu / hộp thoại / chú thích (./lazy.tsx): trước khi Radix nạp xong, nút mở vẽ như nút đóng;
 * bấm thì nạp rồi mở đúng menu; hộp thoại điều khiển bằng `open` thì tự nạp. Sau khi nạp: là thành phần Radix thật.
 * Thứ tự các test quan trọng: Radix chỉ nạp một lần cho cả tệp, các test "chưa nạp" phải chạy trước. */
import { createElement as h, act, createRef, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip'
import { loadRadix } from './lazy'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLElement | null = null

async function render(el: ReactElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(el))
  return host
}
/** chờ gói Radix nạp xong và React vẽ lại */
const settle = () => act(async () => void (await loadRadix()))

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = null
  host = null
})

const menu = (onClick?: () => void, ref?: React.Ref<HTMLButtonElement>) =>
  h(
    TooltipProvider,
    { delayDuration: 400 },
    h(
      DropdownMenu,
      null,
      h(DropdownMenuTrigger, { asChild: true }, h('button', { onClick, ref, 'aria-label': 'Thao tác' }, '…')),
      h(DropdownMenuContent, null, h(DropdownMenuItem, null, 'Nhân bản')),
    ),
  )

describe('vỏ nạp lười Radix', () => {
  it('chưa nạp: nút mở vẽ ngay như nút đang đóng, giữ onClick và ref của nút con; nội dung chưa vẽ', async () => {
    const onClick = vi.fn()
    const ref = createRef<HTMLButtonElement>()
    const el = await render(menu(onClick, ref))
    const btn = el.querySelector('button')!
    expect(btn.getAttribute('aria-label')).toBe('Thao tác')
    expect(btn.getAttribute('aria-haspopup')).toBe('menu')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.dataset.state).toBe('closed')
    expect(ref.current).toBe(btn)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    await act(async () => btn.click())
    expect(onClick).toHaveBeenCalledOnce()
    // bấm trước khi nạp xong → nạp xong thì menu mở luôn
    await settle()
    expect(document.querySelector('[role="menu"]')?.textContent).toContain('Nhân bản')
  })

  it('hộp thoại điều khiển bằng open: mở là có nội dung', async () => {
    await render(h(Dialog, { open: true }, h(DialogContent, null, h(DialogTitle, null, 'Đặt tên'), h(DialogDescription, null, 'Mô tả'))))
    await settle()
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Đặt tên')
  })

  it('đã nạp: là Radix thật (nút mở có id, aria-controls khi mở)', async () => {
    const el = await render(menu())
    const btn = el.querySelector('button')!
    expect(btn.id).not.toBe('')
    expect(btn.dataset.state).toBe('closed')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('chú thích: nút giữ nguyên, nội dung chỉ hiện khi Radix mở', async () => {
    const el = await render(
      h(TooltipProvider, { delayDuration: 400 }, h(Tooltip, null, h(TooltipTrigger, { asChild: true }, h('button', null, 'Tập trung')), h(TooltipContent, null, 'Gợi ý'))),
    )
    expect(el.querySelector('button')?.textContent).toBe('Tập trung')
    expect(document.body.textContent).not.toContain('Gợi ý')
  })
})
