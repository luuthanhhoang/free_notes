import type { FocusSession } from '@/lib/planner'

/** Số phút tập trung thật của một phiên (tách khỏi ./stats để môn học / thanh bên không kéo cả thống kê vào gói chính) */
export const sessionMinutes = (s: Pick<FocusSession, 'start' | 'end' | 'focused'>) =>
  Math.max(0, Math.round((s.focused ?? s.end - s.start) / 60_000))
