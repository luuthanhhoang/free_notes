import type { Goal } from './model'
import type { GoalDraft } from './store'

/** Mở hộp thoại tạo / sửa mục tiêu từ bất cứ đâu (mã nạp lười, không vào gói chính).
 *  `draft` điền sẵn khi tạo — vd từ một kỳ thi trên lịch, từ một không gian. */
export async function openGoalDialog(opts: { goal?: Goal; draft?: Partial<GoalDraft>; dueMode?: 'date' | 'event' | 'none'; onCreated?: (id: string) => void } = {}) {
  const [{ mountOverlay }, { GoalDialog }, { createElement }] = await Promise.all([import('@/lib/overlay'), import('./GoalDialog'), import('react')])
  await mountOverlay((close) => createElement(GoalDialog, { ...opts, onClosed: close }))
}
