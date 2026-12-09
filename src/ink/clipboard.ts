import { useSyncExternalStore } from 'react'
import { nanoid } from 'nanoid'
import type { SheetItem, Stroke } from '@/db'

/* Bộ nhớ tạm cho vùng chọn trong sổ (nét + hộp chữ + ảnh).
 * Nội dung giữ trong bộ nhớ; bộ nhớ tạm của hệ thống chỉ nhận một "dấu" chữ.
 * Khi dán, nếu bộ nhớ tạm hệ thống không còn đúng dấu đó (người dùng đã chép thứ khác)
 * thì ưu tiên thứ khác — giống cách các ứng dụng ghi chú lớn vẫn làm. */

export interface InkClip {
  strokes: Stroke[]
  items: SheetItem[]
  sheetId: string
  stamp: string
}

let clip: InkClip | null = null
const listeners = new Set<() => void>()

export function setInkClip(strokes: Stroke[], items: SheetItem[], sheetId: string): string {
  const stamp = `Mực · ${strokes.length + items.length} đối tượng · ${nanoid(6)}`
  clip = { strokes, items, sheetId, stamp }
  listeners.forEach((l) => l())
  return stamp
}

export const getInkClip = () => clip

export function useInkClip() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => clip,
  )
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** Bản sao mới (id mới) để dán; cùng trang thì lệch một chút cho dễ thấy */
export function cloneClip(c: InkClip, offset: number) {
  return {
    strokes: c.strokes.map((s) => ({
      ...s,
      id: nanoid(10),
      points: s.points.map((p) => [r2(p[0] + offset), r2(p[1] + offset), p[2]]),
    })),
    items: c.items.map((it) => ({ ...it, id: nanoid(10), x: r2(it.x + offset), y: r2(it.y + offset) })),
  }
}
