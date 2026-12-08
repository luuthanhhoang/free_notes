import { useEffect, useState } from 'react'
import { toast as sonnerToast } from 'sonner'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, restorePage, type PageMeta } from '@/db'

/* ---------- Định tuyến bằng hash (chạy được trên mọi hosting tĩnh) ---------- */

export type Route = { name: 'home' } | { name: 'page'; id: string } | { name: 'trash' }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  if (h.startsWith('p/')) return { name: 'page', id: h.slice(2) }
  if (h === 'trash') return { name: 'trash' }
  return { name: 'home' }
}

export function useRoute(): Route {
  const [r, setR] = useState(parseHash)
  useEffect(() => {
    const on = () => setR(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r
}

export const openPage = (id: string) => {
  location.hash = `/p/${id}`
}
export const goHome = () => {
  location.hash = '/'
}
export const goTrash = () => {
  location.hash = '/trash'
}

/* ---------- Dữ liệu ---------- */

export function usePages(): PageMeta[] | undefined {
  return useLiveQuery(() => db.pages.toArray(), [])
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
  p?.title?.trim() || (p?.kind === 'notebook' ? 'Sổ tay chưa đặt tên' : 'Trang chưa đặt tên')

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'

/* ---------- Thông báo nhỏ (sonner) ---------- */

export function toast(text: string, action?: { label: string; run: () => void }) {
  sonnerToast(text, action ? { action: { label: action.label, onClick: action.run } } : undefined)
}

/* ---------- Lưu trữ nhẹ ---------- */

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? { ...fallback, ...JSON.parse(v) } : fallback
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
