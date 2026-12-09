import type { Worker } from 'tesseract.js'
import { db, type Sheet, type Stroke } from '@/db'
import { readLocal, writeLocal } from '@/lib/app'
import { boundsOf, drawAll } from './render'

/* Tìm kiếm chữ viết tay: nhận dạng nét mực thành chữ bằng Tesseract.js (miễn phí, chạy trên máy).
 * Chạy nền lúc rảnh, từng trang giấy một; kết quả chỉ dùng cho ô tìm kiếm nên sai vài chữ cũng không sao. */

const PREF = 'fn:ocr'
export const ocrEnabled = () => readLocal(PREF, { on: !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData }).on
export const setOcrEnabled = (on: boolean) => {
  writeLocal(PREF, { on })
  if (on) scheduleOcr(500)
}

const MIN_STROKES = 3
const penStrokes = (s: Sheet) => s.strokes.filter((st) => st.tool === 'pen')
const keyOf = (strokes: Stroke[]) => `${strokes.length}:${strokes[strokes.length - 1]?.id ?? ''}`

let worker: Promise<Worker> | null = null
let idleTimer: number | undefined
function getWorker() {
  clearTimeout(idleTimer)
  worker ??= import('tesseract.js').then(({ createWorker }) => createWorker(['vie', 'eng'], 1, { logger: () => {} }))
  return worker
}
/** Nghỉ 1 phút không dùng → giải phóng bộ nhớ */
function releaseLater() {
  clearTimeout(idleTimer)
  idleTimer = window.setTimeout(async () => {
    const w = worker
    worker = null
    await (await w)?.terminate()
  }, 60_000)
}

/** Vẽ nét bút (mực đen, nền trắng) vừa khít vùng có chữ */
function renderForOcr(strokes: Stroke[]): HTMLCanvasElement | null {
  const b = boundsOf(strokes)
  if (!b) return null
  const pad = 24
  const [x0, y0, x1, y1] = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]
  const w = x1 - x0
  const h = y1 - y0
  const k = Math.min(2, 2000 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.setTransform(k, 0, 0, k, -x0 * k, -y0 * k)
  drawAll(
    ctx,
    strokes.map((s) => ({ ...s, color: '#000' })),
  )
  return c
}

async function recognize(strokes: Stroke[]) {
  const canvas = renderForOcr(strokes)
  if (!canvas) return ''
  const w = await getWorker()
  const { data } = await w.recognize(canvas)
  // Bỏ ký tự rác thường gặp khi nhận dạng chữ tay
  return data.text
    .replace(/[|_~`^]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Nhận dạng một nhóm nét (vd: vùng chọn) thành chữ — dùng cho "Chuyển thành chữ gõ" */
export async function recognizeStrokes(strokes: Stroke[]): Promise<string> {
  try {
    return await recognize(strokes)
  } finally {
    releaseLater()
  }
}

let running = false
let again = false
let timer: number | undefined

/** Hẹn chạy nhận dạng lúc rảnh (gọi sau khi sổ được lưu, hoặc lúc mở ứng dụng) */
export function scheduleOcr(delay = 4000) {
  if (!ocrEnabled()) return
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    const go = () => void run()
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 5000 })
    else go()
  }, delay)
}

async function run() {
  if (running) {
    again = true
    return
  }
  running = true
  try {
    const notebooks = await db.pages.filter((p) => p.kind === 'notebook' && !p.trashed && !p.deleted).toArray()
    for (const p of notebooks) {
      const nb = (await db.contents.get(p.id))?.notebook
      if (!nb) continue
      const live = new Set<string>()
      for (const sheet of nb.sheets) {
        if (!ocrEnabled()) return
        const id = `${p.id}:${sheet.id}`
        live.add(id)
        const strokes = penStrokes(sheet)
        const key = keyOf(strokes)
        const prev = await db.ocr.get(id)
        if (prev?.key === key) continue
        const text = strokes.length >= MIN_STROKES ? await recognize(strokes) : ''
        await db.ocr.put({ id, pageId: p.id, key, text })
        // nhường luồng chính giữa các trang
        await new Promise((r) => setTimeout(r, 300))
      }
      // Trang giấy đã xoá → bỏ chữ cũ
      const stale = (await db.ocr.where('pageId').equals(p.id).primaryKeys()).filter((k) => !live.has(k))
      if (stale.length) await db.ocr.bulkDelete(stale)
    }
  } catch (err) {
    console.warn('Không nhận dạng được chữ viết tay', err)
  } finally {
    running = false
    releaseLater()
    if (again) {
      again = false
      scheduleOcr()
    }
  }
}

/** Chữ (viết tay + hộp chữ) của từng sổ, để ô tìm kiếm dùng */
export async function notebookTexts(): Promise<Map<string, { typed: string; ink: string }>> {
  const out = new Map<string, { typed: string; ink: string }>()
  await db.contents.each((c) => {
    if (!c.notebook) return
    const typed = c.notebook.sheets
      .flatMap((s) => s.items ?? [])
      .map((it) => (it.type === 'text' ? it.text : ''))
      .join(' ')
    out.set(c.id, { typed, ink: '' })
  })
  await db.ocr.each((r) => {
    const cur = out.get(r.pageId)
    if (cur && r.text) cur.ink += ' ' + r.text
  })
  return out
}
