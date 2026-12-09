import type { InkPaper } from './model'

/* Mẫu giấy mô tả bằng hình học thuần: một nguồn dùng chung cho
 * trang chính (SVG), ảnh thu nhỏ (canvas) và bản xuất PDF (canvas → ảnh). */

export type PaperTone = 'line' | 'strong' | 'margin' | 'dot' | 'label'

export type PaperItem =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; tone: PaperTone; w: number }
  | { t: 'rect'; x: number; y: number; w: number; h: number; tone: PaperTone; r: number }
  | { t: 'dot'; x: number; y: number; r: number }
  | { t: 'text'; x: number; y: number; text: string; size: number; bold?: boolean }

export const PAPER_COLORS: Record<PaperTone, string> = {
  line: '#c9d3e6',
  strong: '#9eabc4',
  margin: '#f2b8bf',
  dot: '#b9bfcc',
  label: '#8b93a6',
}

export const LINE_GAP = 32
const GRID = 28
const DOT = 26

const DAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật', 'Ghi chú']

const cache = new Map<string, PaperItem[]>()

export function paperGeometry(paper: InkPaper, w: number, h: number): PaperItem[] {
  const key = `${paper}:${w}:${h}`
  const hit = cache.get(key)
  if (hit) return hit
  const out: PaperItem[] = []
  const hline = (y: number, x1 = 0, x2 = w, tone: PaperTone = 'line', lw = 1) =>
    out.push({ t: 'line', x1, y1: y, x2, y2: y, tone, w: lw })
  const vline = (x: number, y1 = 0, y2 = h, tone: PaperTone = 'line', lw = 1) =>
    out.push({ t: 'line', x1: x, y1, x2: x, y2, tone, w: lw })

  switch (paper) {
    case 'lined':
      for (let y = 8 + LINE_GAP - 0.5; y < h; y += LINE_GAP) hline(y)
      vline(92, 0, h, 'margin')
      break
    case 'oly': {
      // Vở ô ly kiểu Việt Nam: ô lớn 32 chia 4 dòng nhỏ, kẻ dọc theo ô lớn, lề đỏ
      const small = 8
      const top = 40
      let row = 0
      for (let y = top; y < h - 8; y += small, row++) hline(y, 0, w, row % 4 === 0 ? 'strong' : 'line', row % 4 === 0 ? 0.9 : 0.6)
      for (let x = 92 + 32; x < w; x += 32) vline(x, top, h - 8, 'line', 0.6)
      vline(92, 0, h, 'margin')
      break
    }
    case 'music': {
      // Khuông nhạc: 5 dòng cách 9, mỗi khuông cách nhau 80
      const gap = 9
      for (let y0 = 72; y0 + gap * 4 < h - 40; y0 += 80) for (let i = 0; i < 5; i++) hline(y0 + i * gap, 48, w - 48, 'strong', 0.8)
      break
    }
    case 'isometric': {
      const dx = 26
      const dy = dx * 0.866
      let r = 0
      for (let y = dy / 2; y < h; y += dy, r++) for (let x = r % 2 ? dx : dx / 2; x < w; x += dx) out.push({ t: 'dot', x, y, r: 1.2 })
      break
    }
    case 'grid':
      for (let y = GRID; y < h; y += GRID) hline(y, 0, w, 'line', 0.8)
      for (let x = GRID; x < w; x += GRID) vline(x, 0, h, 'line', 0.8)
      break
    case 'dotted':
      for (let y = DOT / 2; y < h; y += DOT) for (let x = DOT / 2; x < w; x += DOT) out.push({ t: 'dot', x, y, r: 1.25 })
      break
    case 'cornell': {
      const top = Math.round(h * 0.1)
      const bottom = Math.round(h * 0.8)
      const cue = Math.round(w * 0.29)
      hline(top, 0, w, 'strong', 1.4)
      hline(bottom, 0, w, 'strong', 1.4)
      vline(cue, top, bottom, 'strong', 1.4)
      for (let y = top + LINE_GAP + 8; y < bottom - 6; y += LINE_GAP) hline(y, cue, w)
      for (let y = bottom + LINE_GAP + 16; y < h - 12; y += LINE_GAP) hline(y)
      out.push({ t: 'text', x: 32, y: top - 20, text: 'Chủ đề', size: 13, bold: true })
      out.push({ t: 'text', x: 24, y: top + 26, text: 'Ý chính · câu hỏi', size: 12 })
      out.push({ t: 'text', x: cue + 24, y: top + 26, text: 'Ghi chú', size: 12 })
      out.push({ t: 'text', x: 24, y: bottom + 26, text: 'Tóm tắt', size: 12 })
      break
    }
    case 'weekly': {
      const m = 40
      const head = 104
      out.push({ t: 'text', x: m, y: 64, text: 'Kế hoạch tuần', size: 24, bold: true })
      out.push({ t: 'text', x: w - m - 190, y: 64, text: 'Từ ____ / ____  đến ____ / ____', size: 12 })
      const gap = 14
      const cols = 2
      const rows = 4
      const bw = (w - m * 2 - gap) / cols
      const bh = (h - head - m - gap * (rows - 1)) / rows
      DAYS.forEach((label, i) => {
        const x = m + (i % cols) * (bw + gap)
        const y = head + Math.floor(i / cols) * (bh + gap)
        out.push({ t: 'rect', x, y, w: bw, h: bh, tone: 'strong', r: 10 })
        out.push({ t: 'text', x: x + 14, y: y + 26, text: label, size: 13, bold: true })
        for (let ly = y + 40 + 28; ly < y + bh - 10; ly += 28) hline(ly, x + 14, x + bw - 14)
      })
      break
    }
  }
  cache.set(key, out)
  return out
}

/** Vẽ mẫu giấy lên canvas (đã đặt sẵn tỉ lệ logic → điểm ảnh) */
export function drawPaper(ctx: CanvasRenderingContext2D, paper: InkPaper | undefined, w: number, h: number, minDot = 0) {
  if (!paper || paper === 'blank') return
  ctx.save()
  for (const it of paperGeometry(paper, w, h)) {
    if (it.t === 'line') {
      ctx.strokeStyle = PAPER_COLORS[it.tone]
      ctx.lineWidth = it.w
      ctx.beginPath()
      ctx.moveTo(it.x1, it.y1)
      ctx.lineTo(it.x2, it.y2)
      ctx.stroke()
    } else if (it.t === 'rect') {
      ctx.strokeStyle = PAPER_COLORS[it.tone]
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect(it.x, it.y, it.w, it.h, it.r)
      ctx.stroke()
    } else if (it.t === 'dot') {
      ctx.fillStyle = PAPER_COLORS.dot
      ctx.beginPath()
      ctx.arc(it.x, it.y, Math.max(it.r, minDot), 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.fillStyle = PAPER_COLORS.label
      ctx.font = `${it.bold ? 600 : 400} ${it.size}px "Be Vietnam Pro", system-ui, sans-serif`
      ctx.fillText(it.text, it.x, it.y)
    }
  }
  ctx.restore()
}
