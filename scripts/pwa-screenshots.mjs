// Chụp ảnh màn hình cho manifest ("screenshots": hộp cài đặt giàu thông tin của Android Chrome).
// Dùng Chrome có sẵn trên máy (không giao diện) qua DevTools Protocol để giả lập đúng cỡ điện thoại,
// hồ sơ trống → thấy đúng trang chào mừng, giao diện sáng.
// Chạy: npm run build && npx vite preview --port 5181 (cửa sổ khác) rồi npm run pwa:screenshots [url]
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const root = path.resolve(import.meta.dirname, '..')
const url = process.argv[2] ?? 'http://localhost:5181/'
const chrome =
  process.env.CHROME_PATH ??
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p))
if (!chrome) throw new Error('Không thấy Chrome. Đặt biến CHROME_PATH.')

// CSS px × mật độ = đúng "sizes" trong public/manifest.webmanifest
const shots = [
  { name: 'home-narrow', w: 390, h: 844, dpr: 3, mobile: true },
  { name: 'home-wide', w: 1280, h: 800, dpr: 2, mobile: false },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PORT = 9333

const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'muc-shot-'))
const proc = spawn(chrome, ['--headless=new', '--no-first-run', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })

try {
  let targets
  for (let i = 0; i < 50 && !targets; i++) {
    await sleep(200)
    targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null)
  }
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
      ws.send(JSON.stringify({ id: n, method, params }))
    })

  await fs.mkdir(path.join(root, 'public/screenshots'), { recursive: true })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  for (const s of shots) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: s.dpr, mobile: s.mobile })
    await send('Emulation.setTouchEmulationEnabled', { enabled: s.mobile, maxTouchPoints: 5 })
    await send('Page.navigate', { url })
    await sleep(6000) // chờ trang chào mừng được tạo và phông chữ tải xong
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    const file = path.join(root, 'public/screenshots', `${s.name}.webp`)
    await sharp(Buffer.from(data, 'base64')).resize(s.w * s.dpr, s.h * s.dpr).webp({ quality: 82 }).toFile(file)
    console.log(`${s.name}: ${s.w * s.dpr}×${s.h * s.dpr}`)
  }
  ws.close()
} finally {
  proc.kill()
  await sleep(300)
  await fs.rm(profile, { recursive: true, force: true }).catch(() => {})
}
