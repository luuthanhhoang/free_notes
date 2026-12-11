import { toast as sonnerToast } from './toast'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, restorePage, type PageMeta } from '@/db'

export { useRoute, openPage, goHome, goTrash, goFocus, goTasks, goCalendar, goReview, goRecordings, goRecap, goGoals, navigate, shareUrl, type Route } from './router'
import { openPage } from './router'

/* ---------- Dữ liệu ---------- */

export function usePages(): PageMeta[] | undefined {
  return useLiveQuery(() => db.pages.filter((p) => !p.deleted).toArray(), [])
}

/* ---------- Văn bản ---------- */

/** Bỏ dấu tiếng Việt để tìm kiếm: "Ghi chú" ~ "ghi chu" */
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()

export function relativeTime(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return 'vừa xong'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} phút trước`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} giờ trước`
  const d = Math.round(h / 24)
  if (d < 7) return `${d} ngày trước`
  return new Date(ts).toLocaleDateString('vi-VN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const pageTitle = (p?: { title: string; kind: string } | null) =>
  p?.title?.trim() || (p?.kind === 'notebook' ? 'Sổ tay chưa đặt tên' : p?.kind === 'folder' ? 'Thư mục chưa đặt tên' : 'Trang chưa đặt tên')

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'

/* ---------- Thông báo nhỏ (sonner) ---------- */

export function toast(text: string, action?: { label: string; run: () => void }) {
  sonnerToast(text, action ? { action: { label: action.label, onClick: action.run } } : undefined)
}

/* ---------- Lưu trữ nhẹ ---------- */

/** Đọc giá trị JSON đã lưu. Đối tượng: gộp lên giá trị mặc định (thêm khoá mới không vỡ dữ liệu cũ).
 *  Mảng / số / chuỗi / boolean: trả nguyên giá trị nếu đúng kiểu, sai kiểu thì dùng mặc định.
 *  (Trước đây luôn gộp kiểu đối tượng → mảng thành {0:…,1:…}, số thành {}.) */
export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    if (!v) return fallback
    const parsed: unknown = JSON.parse(v)
    if (Array.isArray(fallback)) return (Array.isArray(parsed) ? parsed : fallback) as T
    if (fallback !== null && typeof fallback === 'object')
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? ({ ...fallback, ...parsed } as T) : fallback
    return typeof parsed === typeof fallback ? (parsed as T) : fallback
  } catch {
    return fallback
  }
}
export function writeLocal(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* bỏ qua */
  }
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => res(input.files?.[0] ?? null)
    input.click()
  })
}

export async function restoreAndOpen(id: string) {
  await restorePage(id)
  openPage(id)
}
