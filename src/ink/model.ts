import type { Paper } from '../db'

/* Các trường mới của sổ viết tay, khai báo bằng cách mở rộng kiểu của src/db.ts
 * (db.ts đang được sửa ở nơi khác). Mọi trường đều tuỳ chọn → dữ liệu cũ vẫn hợp lệ,
 * đồng bộ không đổi vì sổ tay lưu nguyên khối JSON. */

declare module '../db' {
  interface Stroke {
    /** kiểu bút: không có = bút mực (thanh đậm theo lực), ball = bút bi (nét đều), pencil = bút chì (sần, theo độ nghiêng) */
    kind?: PenKind
  }
  interface Recording {
    /** các mốc đánh dấu trong lúc ghi (ms tính từ đầu bản ghi) */
    marks?: number[]
  }
  interface Sheet {
    /** dấu trang: tên hiện trong mục lục */
    bookmark?: string
    /** băng dán che chữ (tự kiểm tra kiến thức) */
    tapes?: Tape[]
    /** vùng liên kết sang trang khác hoặc trang web */
    links?: InkLink[]
  }
  interface NotebookData {
    /** màu giấy của cả sổ */
    tint?: PaperTint
    /** cỡ giấy cho trang mới */
    size?: PaperSize
  }
}

export type PenKind = 'ball' | 'pencil'

/** Mẫu giấy mới (ô ly, khuông nhạc, chấm tam giác) — db.ts chưa liệt kê, nên dùng kiểu mở rộng này */
export type ExtraPaper = 'oly' | 'music' | 'isometric'
export type InkPaper = Paper | ExtraPaper
export const asPaper = (p: InkPaper) => p as Paper

export interface Tape {
  id: string
  x: number
  y: number
  w: number
  h: number
  color: string
  /** đang lật mở (thấy chữ bên dưới) */
  open?: boolean
}

export interface InkLink {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** id trang giấy trong sổ, hoặc URL http(s) */
  target: string
}

export type PaperTint = 'white' | 'cream' | 'gray' | 'dark'
export const PAPER_TINTS: Record<PaperTint, { label: string; bg: string; dark?: boolean }> = {
  white: { label: 'Trắng', bg: '#ffffff' },
  cream: { label: 'Kem', bg: '#f8f1e1' },
  gray: { label: 'Xám nhạt', bg: '#eeeeec' },
  dark: { label: 'Tối', bg: '#24231f', dark: true },
}

export type PaperSize = 'a4' | 'a4-land' | 'letter' | 'letter-land' | 'square'
export const PAPER_SIZES: Record<PaperSize, { w: number; h: number; label: string }> = {
  a4: { w: 794, h: 1123, label: 'A4 dọc' },
  'a4-land': { w: 1123, h: 794, label: 'A4 ngang' },
  letter: { w: 816, h: 1056, label: 'Letter dọc' },
  'letter-land': { w: 1056, h: 816, label: 'Letter ngang' },
  square: { w: 900, h: 900, label: 'Vuông' },
}

export const TAPE_COLORS = ['#f4b8a8', '#a8d8c4', '#b8c8f0', '#f2dc94', '#d4c0ec']
