/* Trạng thái đồng bộ dùng chung — tách khỏi ./engine để thanh bên / huy hiệu đồng bộ / AuthProvider không kéo cả
 * bộ máy đồng bộ vào gói chính (engine nạp lười, cùng lúc với Supabase). */

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error'
export interface SyncState {
  status: SyncStatus
  pending: number
  lastSyncedAt: number
  error: string
}

let state: SyncState = { status: 'off', pending: 0, lastSyncedAt: 0, error: '' }
const stateListeners = new Set<() => void>()
export const setSyncState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch }
  stateListeners.forEach((l) => l())
}
export const getSyncState = () => state
export const subscribeSync = (l: () => void) => {
  stateListeners.add(l)
  return () => {
    stateListeners.delete(l)
  }
}

/** Xong lần đồng bộ đầu của tài khoản đang mở (hoặc thôi đồng bộ). Live binding: đọc lại mỗi lần cần chờ. */
export let firstSync: Promise<void> = Promise.resolve()
let resolveFirst: (() => void) | null = null
/** Đồng bộ sắp bắt đầu: ai chờ lần đồng bộ đầu thì chờ tới khi endFirstSync(). Đang chờ rồi thì giữ lời hứa cũ. */
export function beginFirstSync() {
  if (!resolveFirst) firstSync = new Promise((r) => (resolveFirst = r))
}
export function endFirstSync() {
  resolveFirst?.()
  resolveFirst = null
}
