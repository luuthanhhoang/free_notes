import { onLocalDocWrite } from '@/db'

/* Phần nhẹ của tầng Yjs — nằm trong gói chính, KHÔNG import `yjs` hay ProseMirror.
 * Phần nặng (src/sync/ydoc.ts, src/sync/yengine.ts) chỉ nạp lười khi thật sự cần. Xem docs/yjs.md. */

export const Y_FIELD = 'default'

/** Công tắc quay lui: localStorage['fn:yjs-off'] = '1' hoặc VITE_YJS_OFF=1 → trình soạn lưu JSON như cũ */
export function yjsEnabled() {
  if (import.meta.env.VITE_YJS_OFF === '1') return false
  try {
    return localStorage.getItem('fn:yjs-off') !== '1'
  } catch {
    return true
  }
}

/** Trạng thái máy chủ cho Yjs trong phiên đồng bộ hiện tại */
export const yServer = {
  /** máy chủ chưa có bảng page_updates (chưa chạy migration) */
  missing: false,
  /** page_contents chưa có cột y_rev */
  revMissing: false,
  /** đã kiểm tra bảng page_updates trong phiên này */
  probed: false,
  reset() {
    this.missing = false
    this.revMissing = false
    this.probed = false
  },
}
/** Có đồng bộ Yjs qua máy chủ không */
export const ySyncOn = () => yjsEnabled() && !yServer.missing

/* Báo bộ máy đồng bộ có update cục bộ mới (để đẩy sớm) */
const localListeners = new Set<() => void>()
export const onLocalYUpdate = (l: () => void) => (localListeners.add(l), () => void localListeners.delete(l))
export const emitLocalYUpdate = () => localListeners.forEach((f) => f())

/* Trang cần gắn lại trình soạn (Y.Doc bị thay hẳn sau xung đột seed) */
const resetListeners = new Set<(pageId: string) => void>()
export const onYReset = (l: (pageId: string) => void) => (resetListeners.add(l), () => void resetListeners.delete(l))
export const emitYReset = (pageId: string) => resetListeners.forEach((f) => f(pageId))

/** Nạp lười tầng Yjs */
export const loadYdoc = () => import('./ydoc')

// Lưới an toàn: ai đó ghi thẳng `doc` JSON → đưa vào Y.Doc (nạp tầng Yjs lúc đó)
onLocalDocWrite((pageId, store) => {
  if (yjsEnabled()) void loadYdoc().then((m) => m.reconcileLocal(pageId, store))
})
