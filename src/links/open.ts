import type { PickMode } from './LinkPicker'

/** Mở bộ chọn liên kết từ bất cứ đâu (menu ⋯, khu Thẻ ôn tập) — mã nạp lười */
export async function openLinkPicker(mode: PickMode, id: string) {
  const [{ mountOverlay }, { default: LinkPicker }, { createElement }] = await Promise.all([import('@/lib/overlay'), import('./LinkPicker'), import('react')])
  await mountOverlay((close) => createElement(LinkPicker, { mode, id, onClose: close }))
}
