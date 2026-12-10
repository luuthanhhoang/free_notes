import type { AskAction } from './prompts'

export interface AskOpen {
  text: string
  title?: string
  task?: string
  action?: AskAction
  /** nguồn nội dung, hiện trong hộp thoại: "Đoạn đã chọn", "Cả trang"… */
  source?: string
}

/** Mở hộp thoại "Hỏi ChatGPT / Claude" (nạp lười) */
export async function openAsk(o: AskOpen) {
  const [{ mountOverlay }, { AskDialog }, { createElement }] = await Promise.all([import('@/lib/overlay'), import('./AskDialog'), import('react')])
  await mountOverlay((close) => createElement(AskDialog, { ...o, onClosed: close }))
}
