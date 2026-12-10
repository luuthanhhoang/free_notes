// Đo hiệu năng Mực: Lighthouse (di động, 4G chậm) + thời gian mở với dữ liệu lớn.
// Không phải phụ thuộc của dự án: chép vào thư mục tạm, `npm i lighthouse@12`, rồi
// node measure.mjs <baseUrl> <out.json> [số lần] — biến ONLY=lh|data, PAGES="Trang chủ,Lịch" để đo một phần. Xem docs/hieu-nang.md
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import lighthouse from 'lighthouse'
import * as chromeLauncher from 'chrome-launcher'
import puppeteer from 'puppeteer-core'

const base = process.argv[2] ?? 'http://localhost:5291'
const out = process.argv[3] ?? 'perf.json'
const RUNS = +(process.argv[4] ?? 3)
const only = process.env.ONLY // 'lh' | 'data'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muc-perf-'))
const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-first-run', `--user-data-dir=${dir}`, '--window-size=412,915'] })
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}`, defaultViewport: null })
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }

async function coldReset(page) {
  // Bỏ SW + cache HTTP nhưng giữ IndexedDB (người dùng quay lại, cache trống)
  const c = await page.createCDPSession()
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
    for (const k of await caches.keys()) await caches.delete(k)
  }).catch(() => {})
  await c.send('Network.clearBrowserCache')
  await c.detach()
}

const page = await browser.newPage()
await page.goto(base + '/', { waitUntil: 'networkidle0' })
await page.waitForSelector('[role=treeitem]', { timeout: 30000 })
const seedDoc = await page.evaluate(() => location.pathname)

// ---- dữ liệu lớn: ghi thẳng IndexedDB (kho khách 'muc-notes') ----
await page.evaluate(async () => {
  const idb = await new Promise((res, rej) => { const r = indexedDB.open('muc-notes'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const now = Date.now()
  const id = (p, i) => `${p}${String(i).padStart(5, '0')}`
  const meta = (pid, kind, title, parentId = null) => ({ id: pid, parentId, kind, title, icon: '', order: now, createdAt: now, updatedAt: now, favorite: 0, trashed: 0 })
  const txt = (i) => `Đoạn ${i}: ghi chú học tập về chủ đề số ${i % 37}, có vài từ khoá như quang hợp, đạo hàm và thì hiện tại hoàn thành.`
  const pages = [], contents = [], items = []
  // 1) trang 2.000 khối
  const blocks = []
  for (let i = 0; i < 2000; i++) {
    const m = i % 10
    if (m === 0) blocks.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: `Mục ${i / 10}` }] })
    else if (m === 5) blocks.push({ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: txt(i) }] }] }] })
    else if (m === 7) blocks.push({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: i % 3 === 0 }, content: [{ type: 'paragraph', content: [{ type: 'text', text: txt(i) }] }] }] })
    else blocks.push({ type: 'paragraph', content: [{ type: 'text', text: txt(i) }, { type: 'text', marks: [{ type: 'bold' }], text: ' quan trọng' }] })
  }
  pages.push(meta('perfbig', 'doc', 'Trang lớn 2000 khối'))
  contents.push({ id: 'perfbig', doc: { type: 'doc', content: blocks } })
  // 2) sổ viết tay 40 trang, mỗi trang 80 nét × 40 điểm
  const sheets = []
  for (let s = 0; s < 40; s++) {
    const strokes = []
    for (let k = 0; k < 80; k++) {
      const pts = []; const y = 60 + (k % 20) * 50, x0 = 40 + Math.floor(k / 20) * 180
      for (let j = 0; j < 40; j++) pts.push([x0 + j * 4, y + Math.sin(j / 3) * 8, 0.5])
      strokes.push({ id: `s${s}_${k}`, tool: 'pen', color: '#1a1a1a', size: 2.4, points: pts, sim: true })
    }
    sheets.push({ id: `sheet${s}`, width: 794, height: 1123, strokes, paper: 'lined' })
  }
  pages.push(meta('perfink', 'notebook', 'Sổ 40 trang'))
  contents.push({ id: 'perfink', notebook: { paper: 'lined', sheets } })
  // 3) 1.000 việc
  const today = new Date(); const key = (d) => d.toISOString().slice(0, 10)
  for (let i = 0; i < 1000; i++) {
    const d = new Date(today.getTime() + ((i % 60) - 20) * 86400000)
    items.push({ id: id('perftask', i), kind: 'task', deleted: 0, data: { title: `Việc ${i}: ôn chương ${i % 12}`, status: i % 4 === 0 ? 'done' : 'todo', due: i % 3 ? key(d) : null, priority: ['none', 'low', 'medium', 'high'][i % 4], tags: i % 5 ? [] : ['ontap'], order: i, createdAt: now - i * 1000 } })
  }
  // 4) 5.000 thẻ trong 50 trang × 100 thẻ
  pages.push(meta('perfcards', 'folder', 'Bộ thẻ lớn'))
  contents.push({ id: 'perfcards' })
  for (let p = 0; p < 50; p++) {
    const pid = id('perfcard', p)
    const content = []
    for (let c = 0; c < 100; c++) {
      const n = p * 100 + c
      const card = n % 3 ? { id: `c${n}`, due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0 } : { id: `c${n}`, due: Date.now() - 86400000, ivl: 3, ease: 2.5, reps: 2, lapses: 0, stab: 3, diff: 5, last: Date.now() - 4 * 86400000, state: 2 }
      content.push({ type: 'details', attrs: { card }, content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: `Từ ${n}: apple ${n}` }] },
        { type: 'detailsContent', content: [{ type: 'paragraph', content: [{ type: 'text', text: `quả táo số ${n}` }] }] },
      ] })
    }
    pages.push(meta(pid, 'doc', `Thẻ ${p}`, 'perfcards'))
    contents.push({ id: pid, doc: { type: 'doc', content } })
  }
  await new Promise((res, rej) => {
    const tx = idb.transaction(['pages', 'contents', 'items'], 'readwrite')
    for (const p of pages) tx.objectStore('pages').put(p)
    for (const c of contents) tx.objectStore('contents').put(c)
    for (const it of items) tx.objectStore('items').put(it)
    tx.oncomplete = res; tx.onerror = () => rej(tx.error)
  })
  idb.close()
})

const results = { base, date: new Date().toISOString(), lighthouse: {}, data: {} }

// ---- Lighthouse ----
const targets = { 'Trang chủ': '/', 'Trang văn bản': seedDoc, 'Việc cần làm': '/tasks', 'Lịch': '/calendar', 'Tập trung': '/focus' }
if (only !== 'data') for (const [name, p] of Object.entries(targets).filter(([n]) => !process.env.PAGES || process.env.PAGES.split(',').includes(n))) {
  const runs = []
  for (let r = 0; r < RUNS; r++) {
    await coldReset(page)
    const res = await lighthouse(base + p, { port: chrome.port, output: 'json', onlyCategories: ['performance'], disableStorageReset: true, logLevel: 'error' })
    const a = res.lhr.audits
    runs.push({ score: Math.round(res.lhr.categories.performance.score * 100), fcp: a['first-contentful-paint'].numericValue, lcp: a['largest-contentful-paint'].numericValue, tbt: a['total-blocking-time'].numericValue, si: a['speed-index'].numericValue, cls: a['cumulative-layout-shift'].numericValue, jsKB: (a['resource-summary']?.details?.items?.find((i) => i.resourceType === 'script')?.transferSize ?? 0) / 1024 })
  }
  const m = {}
  for (const k of Object.keys(runs[0])) m[k] = median(runs.map((x) => x[k]))
  results.lighthouse[name] = m
  console.log(name, JSON.stringify(m))
}

// ---- Dữ liệu lớn: CPU chậm 4x (máy tầm trung), mạng không giới hạn, SW + cache ấm ----
async function timed(url, cond, label) {
  const runs = []
  for (let r = 0; r < RUNS; r++) {
    const p = await browser.newPage()
    await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
    const cdp = await p.createCDPSession()
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await p.evaluateOnNewDocument(() => {
      window.__lt = 0
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += Math.max(0, e.duration - 50) }).observe({ type: 'longtask', buffered: true })
    })
    await p.goto(base + url, { waitUntil: 'domcontentloaded' })
    const t = await p.waitForFunction(cond, { timeout: 120000, polling: 'raf' }).then(() => p.evaluate(() => performance.now()))
    await new Promise((r) => setTimeout(r, 3000))
    const lt = await p.evaluate(() => window.__lt)
    const nodes = await p.evaluate(() => document.getElementsByTagName('*').length)
    runs.push({ ms: t, blockingMs: lt, domNodes: nodes })
    await p.close()
  }
  const m = {}
  for (const k of Object.keys(runs[0])) m[k] = Math.round(median(runs.map((x) => x[k])))
  results.data[label] = m
  console.log(label, JSON.stringify(m))
}
if (only !== 'lh') {
  // làm ấm SW
  await page.goto(base + '/', { waitUntil: 'networkidle0' }); await new Promise((r) => setTimeout(r, 4000))
  await timed('/', () => document.querySelector('[role=treeitem]'), 'Trang chủ (có dữ liệu lớn)')
  await timed('/', () => [...document.querySelectorAll('aside button')].some((b) => /Ôn tập\s*99\+/.test(b.textContent)), 'Số thẻ đến hạn ở thanh bên (5.000 thẻ)')
  await timed('/p/perfbig', () => document.querySelector('.ProseMirror')?.childElementCount >= 2000, 'Mở trang 2.000 khối')
  await timed('/p/perfink', () => document.querySelectorAll('[data-sheet]').length >= 40, 'Mở sổ viết tay 40 trang')
  await timed('/tasks', () => document.body.textContent.includes('Việc 999') || document.body.textContent.includes('Việc 1:'), 'Việc cần làm (1.000 việc)')
  await timed('/review', () => /5\.?000|99\+/.test(document.querySelector('main')?.textContent ?? '') , 'Ôn tập (5.000 thẻ)')
}
fs.writeFileSync(out, JSON.stringify(results, null, 2))
await browser.disconnect()
await chrome.kill()
