import { memo, useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { A4, createPage, db, type Sheet } from '@/db'

/* pdf.js chỉ được tải khi người dùng thực sự mở/nhập PDF → trang đầu nhẹ */
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null
function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [lib, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      lib.GlobalWorkerOptions.workerSrc = worker.default
      return lib
    })()
  }
  return pdfjsPromise
}

const docs = new Map<string, Promise<PDFDocumentProxy>>()
export function clearPdfCache() {
  docs.clear()
}
/** Mở PDF: lấy trên máy, nếu chưa có (sổ tạo trên thiết bị khác / trang chia sẻ) thì tải từ máy chủ */
export function loadPdf(fileId: string, ownerId?: string) {
  let p = docs.get(fileId)
  if (!p) {
    p = (async () => {
      const [lib, rec] = await Promise.all([pdfjs(), db.files.get(fileId).catch(() => undefined)])
      // bộ máy đồng bộ nạp lười: tệp này nằm trong gói chính (thanh bên nhập PDF)
      const blob = rec?.blob ?? (await (await import('@/sync/engine')).fetchRemoteFile(fileId, ownerId))
      if (!blob) throw new Error('Không tìm thấy tệp PDF')
      const data = new Uint8Array(await blob.arrayBuffer())
      return lib.getDocument({ data }).promise
    })()
    p.catch(() => docs.delete(fileId))
    docs.set(fileId, p)
  }
  return p
}

/** Nhập PDF thành sổ tay: mỗi trang PDF là một trang giấy có thể viết lên */
export async function importPdf(file: File, parentId: string | null = null): Promise<string> {
  const fileId = nanoid(12)
  await db.files.put({ id: fileId, name: file.name, type: file.type || 'application/pdf', size: file.size, blob: file, createdAt: Date.now() })
  try {
    const doc = await loadPdf(fileId)
    const sheets: Sheet[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const vp = page.getViewport({ scale: 1 })
      sheets.push({ id: nanoid(10), width: A4.w, height: Math.round((vp.height * A4.w) / vp.width), strokes: [], pdfPage: i, paper: 'blank' })
    }
    return await createPage('notebook', parentId, {
      title: file.name.replace(/\.pdf$/i, ''),
      notebook: { paper: 'blank', sheets, pdfId: fileId },
    })
  } catch (err) {
    await db.files.delete(fileId)
    docs.delete(fileId)
    throw err
  }
}

/** Nền PDF của một trang — chỉ vẽ khi gần khung nhìn, vẽ lại sắc nét khi thu phóng */
export const PdfLayer = memo(function PdfLayer({
  pdfId,
  pageNum,
  displayWidth,
  ownerId,
}: {
  pdfId: string
  pageNum: number
  displayWidth: number
  ownerId?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '700px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let task: RenderTask | null = null
    let cancelled = false
    // Đợi thu phóng dừng hẳn rồi mới vẽ lại ở độ phân giải mới
    const t = setTimeout(async () => {
      try {
        const doc = await loadPdf(pdfId, ownerId)
        const page = await doc.getPage(pageNum)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
        let scale = (displayWidth / base.width) * dpr
        const max = 14_000_000
        if (base.width * base.height * scale * scale > max) scale = Math.sqrt(max / (base.width * base.height))
        const vp = page.getViewport({ scale })
        const off = document.createElement('canvas')
        off.width = Math.floor(vp.width)
        off.height = Math.floor(vp.height)
        task = page.render({ canvas: off, viewport: vp })
        await task.promise
        const c = ref.current
        if (cancelled || !c) return
        c.width = off.width
        c.height = off.height
        c.getContext('2d')!.drawImage(off, 0, 0)
        setReady(true)
      } catch {
        /* huỷ do cuộn/thu phóng — bình thường */
      }
    }, ready ? 220 : 0)
    return () => {
      cancelled = true
      clearTimeout(t)
      task?.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, displayWidth, pdfId, pageNum])

  return <canvas ref={ref} className={`pdf-layer ${ready ? 'is-ready' : ''}`} aria-hidden />
})
