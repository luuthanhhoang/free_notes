import { useSyncExternalStore } from 'react'

/* Định tuyến bằng đường dẫn thật (/p/abc, /s/abc) — Vercel trả index.html cho mọi đường dẫn */

export type Route =
  | { name: 'home' }
  | { name: 'page'; id: string }
  | { name: 'trash' }
  | { name: 'login' }
  | { name: 'signup' }
  | { name: 'forgot' }
  | { name: 'reset' }
  | { name: 'share'; id: string }
  | { name: 'focus' }
  | { name: 'tasks'; list?: string }
  | { name: 'calendar' }
  | { name: 'review'; deck?: string; view?: 'browse' | 'stats' }
  | { name: 'recordings'; tab: 'memos' | 'practice' }
  | { name: 'subject'; id: string }
  | { name: 'recap'; period: 'day' | 'week' }
  | { name: 'goals'; id?: string }

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function parse(path: string): Route {
  const p = path.replace(/\/+$/, '') || '/'
  let m: RegExpMatchArray | null
  if ((m = p.match(/^\/p\/([\w-]+)$/))) return { name: 'page', id: m[1] }
  if ((m = p.match(/^\/s\/([\w-]+)$/))) return { name: 'share', id: m[1] }
  if ((m = p.match(/^\/subject\/([\w-]+)$/))) return { name: 'subject', id: m[1] }
  if (p === '/recap') return { name: 'recap', period: 'day' }
  if (p === '/recap/week') return { name: 'recap', period: 'week' }
  if (p === '/goals') return { name: 'goals' }
  if ((m = p.match(/^\/goals\/([\w-]+)$/))) return { name: 'goals', id: m[1] }
  if (p === '/trash') return { name: 'trash' }
  if (p === '/focus') return { name: 'focus' }
  if (p === '/tasks') return { name: 'tasks' }
  if ((m = p.match(/^\/tasks\/([\w-]+)$/))) return { name: 'tasks', list: m[1] }
  if (p === '/calendar') return { name: 'calendar' }
  if (p === '/review') return { name: 'review' }
  if (p === '/review/browse' || p === '/review/stats') return { name: 'review', view: p.slice(8) as 'browse' | 'stats' }
  if ((m = p.match(/^\/review\/([^/]+)$/))) return { name: 'review', deck: safeDecode(m[1]) }
  if (p === '/recordings') return { name: 'recordings', tab: 'memos' }
  if (p === '/recordings/practice') return { name: 'recordings', tab: 'practice' }
  if (p === '/login') return { name: 'login' }
  if (p === '/signup') return { name: 'signup' }
  if (p === '/forgot') return { name: 'forgot' }
  if (p === '/reset-password') return { name: 'reset' }
  return { name: 'home' }
}

// Liên kết kiểu cũ (#/p/abc) → đường dẫn mới
if (typeof location !== 'undefined' && location.hash.startsWith('#/')) {
  history.replaceState(null, '', location.hash.slice(1))
}
// Trang Thư viện đã bỏ → về trang chủ
if (typeof location !== 'undefined' && /^\/library\/?$/.test(location.pathname)) history.replaceState(null, '', '/')

let current = parse(location.pathname)
const listeners = new Set<() => void>()
// Vị trí trong lịch sử của riêng Mực: app mở từ màn hình chính không có nút Back của trình duyệt
let depth = typeof history.state?.d === 'number' ? (history.state.d as number) : 0
const emit = () => {
  current = parse(location.pathname)
  listeners.forEach((l) => l())
}
window.addEventListener('popstate', (e) => {
  depth = typeof e.state?.d === 'number' ? e.state.d : 0
  emit()
})

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  if (path === location.pathname + location.search) return
  if (opts.replace) history.replaceState({ d: depth }, '', path)
  else history.pushState({ d: ++depth }, '', path)
  emit()
}

/** Có trang trước trong Mực để quay lại không */
export const canGoBack = () => depth > 0
/** Quay lại trang trước; mở thẳng vào một trang con (lối tắt, liên kết) thì về trang chủ */
export function goBack() {
  if (depth > 0) history.back()
  else navigate('/', { replace: true })
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

export const openPage = (id: string) => navigate(`/p/${id}`)
export const goHome = () => navigate('/')
export const goTrash = () => navigate('/trash')
export const goFocus = () => navigate('/focus')
export const goTasks = (list?: string) => navigate(list ? `/tasks/${list}` : '/tasks')
/** Lịch; có ngày (YYYY-MM-DD) thì mở đúng ngày đó, có việc thì làm nổi khối của việc */
export const goCalendar = (day?: unknown, task?: string) =>
  navigate(typeof day === 'string' ? `/calendar?d=${day}${task ? `&t=${encodeURIComponent(task)}` : ''}` : '/calendar')
/** Ôn tập: tổng quan, một bộ thẻ (vào thẳng phiên ôn), duyệt thẻ, thống kê */
export const goReview = (deck?: string, query = '') => navigate(deck ? `/review/${encodeURIComponent(deck)}${query}` : '/review')
export const goRecordings = () => navigate('/recordings')
/** Tổng kết ngày / tuần */
export const goRecap = (period: 'day' | 'week' = 'day', opts: { replace?: boolean } = {}) => navigate(period === 'week' ? '/recap/week' : '/recap', opts)
/** Mục tiêu: danh sách, hoặc một mục tiêu */
export const goGoals = (id?: string) => navigate(id ? `/goals/${id}` : '/goals')
export const shareUrl = (id: string) => `${location.origin}/s/${id}`
