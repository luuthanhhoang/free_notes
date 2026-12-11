#!/usr/bin/env node
/* Ngân sách dung lượng lúc mở app (docs/hieu-nang.md). Chạy sau `vite build` (npm run build tự chạy):
 *   node scripts/check-bundle-size.mjs [thư mục dist]
 *
 * Đo và so với ngưỡng bên dưới:
 *  - gói chính `assets/index-*.js` (chưa nén);
 *  - JS phải tải trước lần vẽ đầu = gói chính + các gói nó nạp tĩnh (modulepreload trong index.html), đã gzip.
 *    Người đã đăng nhập và đã đồng bộ trên máy này cũng chỉ tải chừng đó (Supabase nạp sau lần vẽ đầu);
 *  - CSS chặn lần vẽ đầu (stylesheet trong index.html), đã gzip;
 *  - mọi gói JS đều nằm trong danh sách lưu sẵn của service worker (chạy ngoại tuyến được).
 *
 * Phải build với VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (giả cũng được): thiếu thì client Supabase bị bỏ khỏi
 * bundle và số đo nhỏ hơn thật. Trên CI (biến CI) đó là lỗi; trên máy thì chỉ cảnh báo để `npm run build` vẫn chạy được.
 *
 * Nâng ngưỡng chỉ khi đã cân nhắc: thứ mới có thật sự cần ngay lúc mở không, hay nạp lười được? Ghi lý do vào docs/hieu-nang.md. */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const LIMITS = {
  /** gói chính, kB chưa nén (đợt C: 1.039 → 701; đợt di động: 736 → 506) */
  indexRawKB: 530,
  /** JS trước lần vẽ đầu, kB gzip (đợt C: 321 → 226; đợt di động: 233 → 163) */
  initialGzipKB: 172,
  /** CSS chặn lần vẽ đầu, kB gzip (đợt di động: 35) */
  cssGzipKB: 38,
}

const dist = path.resolve(process.argv[2] ?? 'dist')
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const kb = (n) => n / 1000
const fmt = (n) => `${kb(n).toFixed(1)} kB`
const gzip = (buf) => zlib.gzipSync(buf, { level: 9 }).length

const entry = html.match(/<script type="module"[^>]*src="\/(assets\/index-[^"]+\.js)"/)?.[1]
if (!entry) {
  console.error('Không thấy gói chính assets/index-*.js trong dist/index.html — đã chạy vite build chưa?')
  process.exit(1)
}
const preloads = [...html.matchAll(/<link rel="modulepreload"[^>]*href="\/([^"]+\.js)"/g)].map((m) => m[1])
const files = [entry, ...preloads.filter((f) => f !== entry)]
const styles = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/([^"]+\.css)"/g)].map((m) => m[1])

const assets = fs.readdirSync(path.join(dist, 'assets'))
if (!assets.some((f) => f.startsWith('supabaseClient-'))) {
  const msg = 'Không thấy gói supabaseClient-*.js: build thiếu VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY nên số đo nhỏ hơn thật. Đặt giá trị giả khi build.'
  if (process.env.CI) {
    console.error(msg)
    process.exit(1)
  }
  console.warn(`Cảnh báo: ${msg}\n`)
}

const measure = (list) =>
  list.map((f) => {
    const buf = fs.readFileSync(path.join(dist, f))
    return { f, raw: buf.length, g: gzip(buf) }
  })
const print = (title, rows) => {
  console.log(title)
  for (const r of rows) console.log(`  ${r.f.padEnd(48)} ${fmt(r.raw).padStart(10)}  gzip ${fmt(r.g).padStart(9)}`)
  const raw = rows.reduce((a, r) => a + r.raw, 0)
  const g = rows.reduce((a, r) => a + r.g, 0)
  if (rows.length > 1) console.log(`  ${'tổng'.padEnd(48)} ${fmt(raw).padStart(10)}  gzip ${fmt(g).padStart(9)}`)
  return g
}

const js = measure(files)
const css = measure(styles)
const gz = print('JS tải trước lần vẽ đầu:', js)
const cssGz = print('CSS chặn lần vẽ đầu:', css)
const indexRaw = js[0].raw

const fails = []
if (kb(indexRaw) > LIMITS.indexRawKB) fails.push(`gói chính ${fmt(indexRaw)} > ngưỡng ${LIMITS.indexRawKB} kB`)
if (kb(gz) > LIMITS.initialGzipKB) fails.push(`JS lúc mở (gzip) ${fmt(gz)} > ngưỡng ${LIMITS.initialGzipKB} kB`)
if (kb(cssGz) > LIMITS.cssGzipKB) fails.push(`CSS lúc mở (gzip) ${fmt(cssGz)} > ngưỡng ${LIMITS.cssGzipKB} kB`)

// Ngoại tuyến: mọi gói JS (kể cả gói lười) phải nằm trong danh sách lưu sẵn của service worker
const swPath = path.join(dist, 'sw.js')
if (fs.existsSync(swPath)) {
  const sw = fs.readFileSync(swPath, 'utf8')
  const missing = assets.filter((f) => f.endsWith('.js') && !sw.includes(`assets/${f}`))
  if (missing.length) fails.push(`service worker không lưu sẵn ${missing.length} gói JS (mở ngoại tuyến sẽ lỗi): ${missing.slice(0, 5).join(', ')}`)
} else fails.push('không thấy dist/sw.js (vite-plugin-pwa không chạy?)')

if (fails.length) {
  console.error('\nVượt ngân sách:\n  - ' + fails.join('\n  - '))
  console.error('Tách phần mới thành gói lười (React.lazy / import()) hoặc, nếu thật sự cần, nâng ngưỡng trong scripts/check-bundle-size.mjs và ghi lý do vào docs/hieu-nang.md.')
  process.exit(1)
}
console.log(
  `\nĐạt: gói chính ${fmt(indexRaw)} ≤ ${LIMITS.indexRawKB} kB, JS lúc mở ${fmt(gz)} gzip ≤ ${LIMITS.initialGzipKB} kB, CSS ${fmt(cssGz)} gzip ≤ ${LIMITS.cssGzipKB} kB, service worker lưu sẵn đủ gói.`,
)
