import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { useMemos, type Memo } from './memos'

/* Ghi âm gắn với một trang văn bản: bản ghi ghi từ trang này, hoặc có khối/mốc nằm trong trang.
 * Mốc (audioStamp) mang memoId + ms → dựng được dòng thời gian kiểu Notability: bấm mốc nghe đúng đoạn. */

export interface Stamp {
  memoId: string
  ms: number
  /** vị trí nút mốc trong tài liệu (để cuộn tới) */
  pos: number
  /** chữ của dòng chứa mốc */
  text: string
}

export interface DocAudio {
  stamps: Stamp[]
  /** bản ghi có khối hoặc mốc trong trang */
  refs: string[]
}

export function scanAudio(doc: PMNode): DocAudio {
  const stamps: Stamp[] = []
  const refs = new Set<string>()
  doc.descendants((node, pos, parent) => {
    if (node.type.name === 'audioBlock' && node.attrs.memoId) refs.add(node.attrs.memoId as string)
    if (node.type.name === 'audioStamp' && node.attrs.memoId) {
      refs.add(node.attrs.memoId as string)
      stamps.push({ memoId: node.attrs.memoId as string, ms: Number(node.attrs.ms) || 0, pos, text: lineText(parent) })
    }
    return true
  })
  return { stamps, refs: [...refs] }
}

const lineText = (p: PMNode | null) =>
  (p?.textBetween(0, p.content.size, ' ', '') ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)

/** Mốc của một bản ghi, theo thời gian */
export const stampsOf = (stamps: Stamp[], memoId: string) => stamps.filter((s) => s.memoId === memoId).sort((a, b) => a.ms - b.ms || a.pos - b.pos)

/** Mốc đang được phát: mốc cuối cùng đã qua (để tô đậm dòng ghi chú tương ứng) */
export function currentStamp(sorted: Pick<Stamp, 'ms'>[], t: number): number {
  let k = -1
  for (let i = 0; i < sorted.length; i++) if (sorted[i].ms <= t + 250) k = i
  return k
}

/** Bản ghi gắn với trang (mới nhất trước), bỏ bản đã xoá */
export function pageMemos(memos: Memo[], pageId: string, refs: string[]): Memo[] {
  const r = new Set(refs)
  return memos.filter((m) => !m.trashedAt && (m.pageId === pageId || r.has(m.id))).sort((a, b) => b.createdAt - a.createdAt)
}

/** Ghi âm của trang đang mở, cập nhật khi nội dung đổi */
export function usePageAudio(ed: Editor | null, pageId: string) {
  const all = useMemos()
  const [scan, setScan] = useState<DocAudio>({ stamps: [], refs: [] })
  useEffect(() => {
    if (!ed) return
    let t: number | undefined
    const run = () => !ed.isDestroyed && setScan(scanAudio(ed.state.doc))
    run()
    const later = () => {
      clearTimeout(t)
      t = window.setTimeout(run, 300)
    }
    ed.on('update', later)
    return () => {
      clearTimeout(t)
      ed.off('update', later)
    }
  }, [ed])
  const memos = useMemo(() => pageMemos(all ?? [], pageId, scan.refs), [all, pageId, scan.refs])
  return { memos, stamps: scan.stamps }
}
