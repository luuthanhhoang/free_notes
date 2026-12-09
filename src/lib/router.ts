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
  | { name: 'library' }

function parse(path: string): Route {
  const p = path.replace(/\/+$/, '') || '/'
  let m: RegExpMatchArray | null
  if ((m = p.match(/^\/p\/([\w-]+)$/))) return { name: 'page', id: m[1] }
  if ((m = p.match(/^\/s\/([\w-]+)$/))) return { name: 'share', id: m[1] }
  if (p === '/trash') return { name: 'trash' }
  if (p === '/focus') return { name: 'focus' }
  if (p === '/tasks') return { name: 'tasks' }
  if ((m = p.match(/^\/tasks\/([\w-]+)$/))) return { name: 'tasks', list: m[1] }
  if (p === '/calendar') return { name: 'calendar' }
  if (p === '/library') return { name: 'library' }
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

let current = parse(location.pathname)
const listeners = new Set<() => void>()
const emit = () => {
  current = parse(location.pathname)
  listeners.forEach((l) => l())
}
window.addEventListener('popstate', emit)

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  if (path === location.pathname + location.search) return
  if (opts.replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  emit()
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
export const goCalendar = () => navigate('/calendar')
export const goLibrary = () => navigate('/library')
export const shareUrl = (id: string) => `${location.origin}/s/${id}`
