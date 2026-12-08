import { BlendMode, LineCapStyle, PDFDocument, degrees, rgb, type PDFImage, type PDFPage } from 'pdf-lib'
import { db, type NotebookData, type Paper } from '@/db'
import { fetchRemoteFile } from '@/sync/engine'
import { drawPaper } from './paper'
import { HIGHLIGHT_ALPHA, shapeWidth, strokeSvg } from './render'

/* Xuất sổ tay ra PDF:
 * - Trang PDF gốc được chép nguyên (giữ chữ dạng vector, chọn/tìm được).
 * - Nét mực ghi thành đường vector → phóng to bao nhiêu cũng sắc nét.
 * - Mẫu giấy vẽ một lần thành ảnh rồi dùng lại cho mọi trang cùng loại.
 * Mọi thứ chạy trong trình duyệt, không gửi đi đâu. */

const PT_PER_PX = 0.75 // 96 px CSS = 72 pt

function hexToRgb(hex: string) {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.replace(/./g, (c) => c + c)
  const n = parseInt(h.slice(0, 6), 16) || 0
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

async function paperImage(doc: PDFDocument, paper: Paper, w: number, h: number) {
  const scale = 2
  const c = document.createElement('canvas')
  c.width = w * scale
  c.height = h * scale
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.scale(scale, scale)
  drawPaper(ctx, paper, w, h)
  // JPEG được nhúng nguyên byte (PNG thì pdf-lib phải giải mã bằng JS — chậm hơn nhiều)
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), 'image/jpeg', 0.9))
  return doc.embedJpg(await blob.arrayBuffer())
}

export async function exportNotebookPdf(nb: NotebookData, title: string, onProgress?: (done: number, total: number) => void) {
  const out = await PDFDocument.create()
  out.setTitle(title)
  out.setCreator('Mực')
  out.setProducer('Mực — sổ ghi chú miễn phí')

  let src: PDFDocument | null = null
  if (nb.pdfId) {
    const rec = await db.files.get(nb.pdfId).catch(() => undefined)
    const blob = rec?.blob ?? (await fetchRemoteFile(nb.pdfId))
    if (blob) src = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true })
  }

  const papers = new Map<string, PDFImage>()
  const total = nb.sheets.length

  for (let i = 0; i < total; i++) {
    const sheet = nb.sheets[i]
    let page: PDFPage
    if (src && sheet.pdfPage && sheet.pdfPage <= src.getPageCount()) {
      const srcPage = src.getPage(sheet.pdfPage - 1)
      const angle = ((srcPage.getRotation().angle % 360) + 360) % 360
      if (angle === 0) {
        const [copied] = await out.copyPages(src, [sheet.pdfPage - 1])
        page = out.addPage(copied)
      } else {
        // Trang xoay: nhúng rồi vẽ lại thẳng đứng để toạ độ nét mực khớp với hiển thị
        const emb = await out.embedPage(srcPage)
        const { width: W, height: H } = emb
        const swap = angle === 90 || angle === 270
        page = out.addPage(swap ? [H, W] : [W, H])
        const at = angle === 90 ? { x: 0, y: W } : angle === 180 ? { x: W, y: H } : { x: H, y: 0 }
        page.drawPage(emb, { ...at, rotate: degrees(-angle) })
      }
    } else {
      page = out.addPage([sheet.width * PT_PER_PX, sheet.height * PT_PER_PX])
      const paper = sheet.paper ?? nb.paper
      if (paper && paper !== 'blank') {
        const key = `${paper}:${sheet.width}:${sheet.height}`
        let img = papers.get(key)
        if (!img) {
          img = await paperImage(out, paper, sheet.width, sheet.height)
          papers.set(key, img)
        }
        page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
      }
    }

    const { width: pw, height: ph } = page.getSize()
    const k = pw / sheet.width
    const ordered = [
      ...sheet.strokes.filter((s) => s.tool === 'highlighter'),
      ...sheet.strokes.filter((s) => s.tool !== 'highlighter'),
    ]
    for (const s of ordered) {
      const hl = s.tool === 'highlighter'
      const color = hexToRgb(s.color)
      const common = { x: 0, y: ph, scale: k, opacity: hl ? HIGHLIGHT_ALPHA : 1, borderOpacity: hl ? HIGHLIGHT_ALPHA : 1, blendMode: hl ? BlendMode.Multiply : undefined }
      if (s.shape) {
        page.drawSvgPath(strokeSvg(s), { ...common, borderColor: color, borderWidth: shapeWidth(s), borderLineCap: LineCapStyle.Round })
      } else {
        page.drawSvgPath(strokeSvg(s), { ...common, color })
      }
    }
    onProgress?.(i + 1, total)
    // Nhường luồng chính để giao diện không đứng hình với sổ dài
    if (i % 8 === 7) await new Promise((r) => setTimeout(r))
  }

  const bytes = await out.save()
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
