#!/usr/bin/env node
/* Giữ gói lúc mở app không phình lại (docs/hieu-nang.md).
 * Chạy sau `vite build`: node scripts/check-bundle-size.mjs [thư mục dist]
 *
 * Đo hai thứ, so với ngưỡng bên dưới:
 *  - gói chính `assets/index-*.js` (chưa nén)
 *  - toàn bộ JS phải tải trước lần vẽ đầu = gói chính + các gói nó nạp tĩnh (modulepreload trong index.html), đã gzip
 *
 * Lưu ý: phải build với VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY (giả cũng được) — thiếu thì client Supabase
 * bị bỏ khỏi bundle và số đo nhỏ hơn thật. Script báo lỗi nếu không thấy gói supabaseClient.
 *
 * Nâng ngưỡng chỉ khi đã cân nhắc: thứ mới có thật sự cần ngay lúc mở không, hay nạp lười được? */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const LIMITS = {
  /** gói chính, kB chưa nén (đợt C: 1.039 → 701) */
  indexRawKB: 760,
  /** JS trước lần vẽ đầu, kB gzip (đợt C: 321 → 226) */
  initialGzipKB: 245,
}

const dist = path.resolve(process.argv[2] ?? 'dist')
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const kb = (n) => n / 1000
const fmt = (n) => `${kb(n).toFixed(1)} kB`

const entry = html.match(/<script type="module"[^>]*src="\/(assets\/index-[^"]+\.js)"/)?.[1]
if (!entry) {
  console.error('Không thấy gói chính assets/index-*.js trong dist/index.html — đã chạy vite build chưa?')
  process.exit(1)
}
const preloads = [...html.matchAll(/<link rel="modulepreload"[^>]*href="\/([^"]+\.js)"/g)].map((m) => m[1])
const files = [entry, ...preloads.filter((f) => f !== entry)]

if (!fs.readdirSync(path.join(dist, 'assets')).some((f) => f.startsWith('supabaseClient-'))) {
  console.error('Không thấy gói supabaseClient-*.js: build thiếu VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY nên số đo sai. Đặt giá trị giả khi build.')
  process.exit(1)
}

let raw = 0
let gz = 0
const rows = files.map((f) => {
  const buf = fs.readFileSync(path.join(dist, f))
  const g = zlib.gzipSync(buf, { level: 9 }).length
  raw += buf.length
  gz += g
  return { f, raw: buf.length, g }
})
const indexRaw = rows[0].raw

console.log('JS tải trước lần vẽ đầu:')
for (const r of rows) console.log(`  ${r.f.padEnd(48)} ${fmt(r.raw).padStart(10)}  gzip ${fmt(r.g).padStart(9)}`)
console.log(`  ${'tổng'.padEnd(48)} ${fmt(raw).padStart(10)}  gzip ${fmt(gz).padStart(9)}`)

const fails = []
if (kb(indexRaw) > LIMITS.indexRawKB) fails.push(`gói chính ${fmt(indexRaw)} > ngưỡng ${LIMITS.indexRawKB} kB`)
if (kb(gz) > LIMITS.initialGzipKB) fails.push(`JS lúc mở (gzip) ${fmt(gz)} > ngưỡng ${LIMITS.initialGzipKB} kB`)
if (fails.length) {
  console.error('\nVượt ngưỡng kích thước gói:\n  - ' + fails.join('\n  - '))
  console.error('Tách phần mới thành gói lười (React.lazy / import()) hoặc, nếu thật sự cần, nâng ngưỡng trong scripts/check-bundle-size.mjs và ghi lý do vào docs/hieu-nang.md.')
  process.exit(1)
}
console.log(`\nĐạt: gói chính ${fmt(indexRaw)} ≤ ${LIMITS.indexRawKB} kB, JS lúc mở ${fmt(gz)} gzip ≤ ${LIMITS.initialGzipKB} kB`)
