import { useSyncExternalStore } from 'react'
import { nanoid } from 'nanoid'
import type { SheetItem, Stroke } from '../db'
import { boundsOf } from './render'
import { itemsBounds } from './items'
import { readLocal, writeLocal } from '@/lib/app'

/* Nhãn dán: lưu vùng chọn (nét + hộp chữ + ảnh) để chèn lại ở trang/sổ khác.
 * Lưu trên máy này (localStorage), toạ độ đưa về gốc (0,0). */

export interface StickerData {
  id: string
  strokes: Stroke[]
  items: SheetItem[]
  w: number
  h: number
  createdAt: number
}

const KEY = 'fn:stickers'
const MAX = 40
let cache: StickerData[] | null = null
const listeners = new Set<() => void>()
const all = () => (cache ??= readLocal<StickerData[]>(KEY, []))
const save = (next: StickerData[]) => {
  cache = next
  writeLocal(KEY, next)
  listeners.forEach((l) => l())
}

const r2 = (v: number) => Math.round(v * 100) / 100

export function addSticker(strokes: Stroke[], items: SheetItem[]): boolean {
  const a = boundsOf(strokes)
  const b = itemsBounds(items)
  const box = a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : (a ?? b)
  if (!box) return false
  const [x0, y0, x1, y1] = box
  const st: StickerData = {
    id: nanoid(8),
    strokes: strokes.map((s) => ({ ...s, at: undefined, points: s.points.map((p) => [r2(p[0] - x0), r2(p[1] - y0), p[2]]) })),
    items: items.map((it) => ({ ...it, x: r2(it.x - x0), y: r2(it.y - y0) })),
    w: r2(x1 - x0),
    h: r2(y1 - y0),
    createdAt: Date.now(),
  }
  save([st, ...all()].slice(0, MAX))
  return true
}

export function removeSticker(id: string) {
  save(all().filter((s) => s.id !== id))
}
export function restoreSticker(st: StickerData) {
  save([st, ...all().filter((s) => s.id !== st.id)])
}

export function useStickers() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    all,
  )
}

/** Bản sao (id mới) đặt tâm tại (cx, cy), nằm gọn trong trang */
export function placeSticker(st: StickerData, cx: number, cy: number, pageW: number, pageH: number) {
  const ox = Math.max(8, Math.min(pageW - st.w - 8, cx - st.w / 2))
  const oy = Math.max(8, Math.min(pageH - st.h - 8, cy - st.h / 2))
  return {
    strokes: st.strokes.map((s) => ({ ...s, id: nanoid(10), at: Date.now(), points: s.points.map((p) => [r2(p[0] + ox), r2(p[1] + oy), p[2]]) })),
    items: st.items.map((it) => ({ ...it, id: nanoid(10), x: r2(it.x + ox), y: r2(it.y + oy) })),
  }
}
