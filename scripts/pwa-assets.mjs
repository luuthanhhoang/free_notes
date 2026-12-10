// Sinh toàn bộ ảnh cho "Thêm vào màn hình chính": icon (any + maskable), apple-touch-icon,
// icon lối tắt, màn hình khởi động iOS (sáng + tối) và chèn thẻ <link> vào index.html.
// Chạy: npm run pwa:assets   (chỉ cần chạy lại khi đổi logo, màu nền hoặc danh sách thiết bị)
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const root = path.resolve(import.meta.dirname, '..')
const pub = path.join(root, 'public')

// Màu lấy từ src/index.css (oklch → sRGB)
const C = {
  bg: '#fcfbf9', // --background (sáng)
  bgDark: '#12110f', // --background (tối)
  tile: '#5b4abb', // --ink: ô tím mực, giống logo trong thanh bên (src/components/Sidebar.tsx)
  stroke: '#ffffff',
}

// Nét mực của logo (hệ toạ độ 64×64, cùng hình với logo trong app)
const GLYPH = `<path d="M18 44c6-2 10-10 14-18 3-6 7-9 11-8 3 1 3 5 0 9-4 6-11 11-17 14" fill="none" stroke="${C.stroke}" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>`

/** Logo: nền than + nét mực. `glyph` = tỉ lệ nét so với khung (nhỏ hơn cho vùng an toàn của maskable) */
function logo({ rounded = false, glyph = 1, ring = false } = {}) {
  const s = glyph
  const t = 32 - 32 * s
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  ${rounded ? `<rect width="64" height="64" rx="16" fill="${C.tile}"/>` : `<rect width="64" height="64" fill="${C.tile}"/>`}
  ${ring ? `<rect x="0.25" y="0.25" width="63.5" height="63.5" rx="15.8" fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="0.5"/>` : ''}
  <g transform="translate(${t} ${t}) scale(${s})">${GLYPH}</g>
</svg>`
}

const png = (svg, size) => sharp(Buffer.from(svg), { density: 72 * Math.ceil(size / 64) }).resize(size, size).png({ compressionLevel: 9, palette: true })

async function lucide(name) {
  const src = await fs.readFile(path.join(root, `node_modules/lucide-react/dist/esm/icons/${name}.mjs`), 'utf8')
  const nodes = [...src.matchAll(/\[\s*"(\w+)",\s*\{([^}]*)\}\s*\]/g)].map(([, tag, attrs]) => {
    const a = [...attrs.matchAll(/(\w+):\s*"([^"]*)"/g)].filter(([, k]) => k !== 'key').map(([, k, v]) => `${k}="${v}"`)
    return `<${tag} ${a.join(' ')}/>`
  })
  if (!nodes.length) throw new Error(`Không đọc được icon lucide ${name}`)
  return nodes.join('')
}

function shortcutIcon(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${C.tile}"/>
  <g transform="translate(26 26) scale(1.8333)" fill="none" stroke="${C.stroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`
}

// Cỡ màn hình CSS (dọc) × mật độ điểm ảnh của các iPhone/iPad còn phổ biến
const DEVICES = [
  // iPad
  [1032, 1376, 2], // iPad Pro 13" (M4)
  [1024, 1366, 2], // iPad Pro 12.9", iPad Air 13"
  [834, 1210, 2], // iPad Pro 11" (M4)
  [834, 1194, 2], // iPad Pro 11", iPad Air 11" (M2)
  [820, 1180, 2], // iPad Air 10.9", iPad 10.9" / 11"
  [834, 1112, 2], // iPad Air 10.5"
  [810, 1080, 2], // iPad 10.2"
  [768, 1024, 2], // iPad 9.7", iPad mini 5
  [744, 1133, 2], // iPad mini 6/7
  // iPhone
  [440, 956, 3], // 16/17 Pro Max
  [420, 912, 3], // iPhone Air
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [430, 932, 3], // 14/15 Pro Max, 15/16 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [390, 844, 3], // 12, 13, 14, 16e
  [375, 812, 3], // X, XS, 11 Pro, 12/13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [414, 736, 3], // 6/7/8 Plus
  [375, 667, 2], // 6/7/8, SE 2/3
  [320, 568, 2], // SE (1)
]

async function splash(w, h, dark) {
  const icon = Math.round(Math.min(w, h) * (Math.min(w, h) > 1400 ? 0.17 : 0.24))
  const tile = await png(logo({ rounded: true, ring: dark }), icon).toBuffer()
  return sharp({ create: { width: w, height: h, channels: 3, background: dark ? C.bgDark : C.bg } })
    .composite([{ input: tile, left: Math.round((w - icon) / 2), top: Math.round((h - icon) / 2 - h * 0.02) }])
    .png({ compressionLevel: 9, palette: true })
}

async function main() {
  const icons = path.join(pub, 'icons')
  const splashDir = path.join(pub, 'splash')
  await fs.rm(splashDir, { recursive: true, force: true })
  await fs.mkdir(icons, { recursive: true })
  await fs.mkdir(splashDir, { recursive: true })

  // Favicon (SVG) + icon cài đặt
  await fs.writeFile(path.join(pub, 'favicon.svg'), logo({ rounded: true }).replace(/\n\s*/g, ''))
  await png(logo({ rounded: true }), 32).toFile(path.join(pub, 'favicon-32.png'))
  for (const size of [192, 512]) {
    await png(logo({ rounded: true }), size).toFile(path.join(icons, `icon-${size}.png`))
    // maskable: nền tràn viền, nét nằm trong vùng an toàn (vòng tròn 80%)
    await png(logo({ glyph: 0.78 }), size).toFile(path.join(icons, `maskable-${size}.png`))
  }
  // iOS tự bo góc → ảnh vuông, không trong suốt
  await png(logo({ glyph: 0.86 }), 180).toFile(path.join(pub, 'apple-touch-icon.png'))

  // Icon lối tắt (Android nhấn giữ icon app)
  const shortcuts = { 'shortcut-page': 'file-plus-corner', 'shortcut-notebook': 'notebook-pen', 'shortcut-focus': 'sprout', 'shortcut-review': 'layers', 'shortcut-capture': 'zap' }
  for (const [file, name] of Object.entries(shortcuts)) {
    await sharp(Buffer.from(shortcutIcon(await lucide(name))), { density: 144 }).resize(96, 96).png({ compressionLevel: 9 }).toFile(path.join(icons, `${file}.png`))
  }

  // Màn hình khởi động iOS: mỗi thiết bị × dọc/ngang × sáng/tối
  const links = []
  for (const [cw, ch, dpr] of DEVICES) {
    for (const landscape of [false, true]) {
      const w = (landscape ? ch : cw) * dpr
      const hh = (landscape ? cw : ch) * dpr
      for (const dark of [false, true]) {
        const file = `splash-${w}x${hh}${dark ? '-dark' : ''}.png`
        await (await splash(w, hh, dark)).toFile(path.join(splashDir, file))
        const media = `(device-width: ${cw}px) and (device-height: ${ch}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: ${landscape ? 'landscape' : 'portrait'}) and (prefers-color-scheme: ${dark ? 'dark' : 'light'})`
        links.push(`    <link rel="apple-touch-startup-image" media="${media}" href="/splash/${file}" />`)
      }
    }
  }

  const htmlPath = path.join(root, 'index.html')
  const html = await fs.readFile(htmlPath, 'utf8')
  const block = `<!-- splash:start (tự sinh bởi scripts/pwa-assets.mjs, đừng sửa tay) -->\n${links.join('\n')}\n    <!-- splash:end -->`
  const next = html.replace(/<!-- splash:start[\s\S]*?<!-- splash:end -->/, block)
  if (next === html && !html.includes(block)) throw new Error('index.html thiếu cặp chú thích splash:start / splash:end')
  await fs.writeFile(htmlPath, next)
  console.log(`Xong: icon, ${links.length} ảnh khởi động.`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
