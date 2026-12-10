/* Âm thanh nền tự tổng hợp bằng Web Audio — không tải tệp nào, chạy ngoại tuyến.
 * Mỗi kiểu là một đồ thị nhỏ: nguồn nhiễu → bộ lọc → (điều biến chậm) → âm lượng. */

export type Ambient = 'off' | 'rain' | 'waves' | 'stream' | 'fire' | 'night' | 'brown'

export const AMBIENTS: { id: Ambient; name: string }[] = [
  { id: 'off', name: 'Tắt' },
  { id: 'rain', name: 'Mưa' },
  { id: 'waves', name: 'Sóng biển' },
  { id: 'stream', name: 'Suối' },
  { id: 'fire', name: 'Lửa trại' },
  { id: 'night', name: 'Đêm hè' },
  { id: 'brown', name: 'Tiếng ồn nâu' },
]

let ctx: AudioContext | null = null
let master: GainNode | null = null
let current: { kind: Ambient; stop: () => void } | null = null
let volume = 0.5

function audio() {
  ctx ??= new AudioContext()
  if (!master) {
    master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return { ctx, master }
}

/** Bộ đệm nhiễu 4 giây lặp lại: trắng, hồng hoặc nâu */
function noise(c: AudioContext, color: 'white' | 'pink' | 'brown') {
  const len = c.sampleRate * 4
  const buf = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let last = 0
    let b0 = 0,
      b1 = 0,
      b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      if (color === 'white') d[i] = w * 0.5
      else if (color === 'brown') {
        last = (last + 0.02 * w) / 1.02
        d[i] = last * 3.5
      } else {
        b0 = 0.99765 * b0 + w * 0.099046
        b1 = 0.963 * b1 + w * 0.2965164
        b2 = 0.57 * b2 + w * 1.0526913
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11
      }
    }
  }
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = true
  return src
}

function filter(c: AudioContext, type: BiquadFilterType, freq: number, q = 0.7) {
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  return f
}

/** Điều biến chậm một tham số (sóng vỗ, gió) */
function lfo(c: AudioContext, target: AudioParam, rate: number, depth: number) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.frequency.value = rate
  g.gain.value = depth
  o.connect(g).connect(target)
  o.start()
  return o
}

type Build = (c: AudioContext, out: AudioNode) => () => void

const BUILDERS: Record<Exclude<Ambient, 'off'>, Build> = {
  rain(c, out) {
    const n = noise(c, 'pink')
    const hp = filter(c, 'highpass', 400)
    const lp = filter(c, 'lowpass', 5000)
    const g = c.createGain()
    g.gain.value = 0.9
    n.connect(hp).connect(lp).connect(g).connect(out)
    n.start()
    // giọt mưa lách tách: tiếng nổ ngắn ngẫu nhiên
    const drops = noise(c, 'white')
    const bp = filter(c, 'bandpass', 3200, 2)
    const dg = c.createGain()
    dg.gain.value = 0
    drops.connect(bp).connect(dg).connect(out)
    drops.start()
    let alive = true
    const drip = () => {
      if (!alive) return
      const t = c.currentTime
      dg.gain.setValueAtTime(0.0001, t)
      dg.gain.exponentialRampToValueAtTime(0.25 + Math.random() * 0.3, t + 0.005)
      dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
      bp.frequency.setValueAtTime(2000 + Math.random() * 3000, t)
      timer = window.setTimeout(drip, 40 + Math.random() * 220)
    }
    let timer = window.setTimeout(drip, 100)
    return () => {
      alive = false
      clearTimeout(timer)
      n.stop()
      drops.stop()
    }
  },
  waves(c, out) {
    const n = noise(c, 'brown')
    const lp = filter(c, 'lowpass', 700)
    const g = c.createGain()
    g.gain.value = 0.5
    n.connect(lp).connect(g).connect(out)
    n.start()
    // sóng dâng rồi rút ~ mỗi 9 giây
    const a = lfo(c, g.gain, 0.11, 0.42)
    const b = lfo(c, lp.frequency, 0.11, 450)
    return () => {
      n.stop()
      a.stop()
      b.stop()
    }
  },
  stream(c, out) {
    const n = noise(c, 'white')
    const bp = filter(c, 'bandpass', 1400, 0.6)
    const lp = filter(c, 'lowpass', 3500)
    const g = c.createGain()
    g.gain.value = 0.55
    n.connect(bp).connect(lp).connect(g).connect(out)
    n.start()
    const a = lfo(c, bp.frequency, 0.7, 500)
    const b = lfo(c, g.gain, 1.3, 0.12)
    return () => {
      n.stop()
      a.stop()
      b.stop()
    }
  },
  fire(c, out) {
    const n = noise(c, 'brown')
    const lp = filter(c, 'lowpass', 500)
    const g = c.createGain()
    g.gain.value = 0.7
    n.connect(lp).connect(g).connect(out)
    n.start()
    const a = lfo(c, g.gain, 0.3, 0.2)
    // tiếng củi nổ lép bép
    const cr = noise(c, 'white')
    const hp = filter(c, 'highpass', 1800)
    const cg = c.createGain()
    cg.gain.value = 0
    cr.connect(hp).connect(cg).connect(out)
    cr.start()
    let alive = true
    let timer = 0
    const pop = () => {
      if (!alive) return
      const t = c.currentTime
      const burst = Math.random() < 0.3 ? 3 : 1
      for (let i = 0; i < burst; i++) {
        const s = t + i * 0.03
        cg.gain.setValueAtTime(0.0001, s)
        cg.gain.exponentialRampToValueAtTime(0.4 + Math.random() * 0.5, s + 0.002)
        cg.gain.exponentialRampToValueAtTime(0.0001, s + 0.025)
      }
      timer = window.setTimeout(pop, 120 + Math.random() * 900)
    }
    timer = window.setTimeout(pop, 300)
    return () => {
      alive = false
      clearTimeout(timer)
      n.stop()
      cr.stop()
      a.stop()
    }
  },
  night(c, out) {
    // nền gió nhẹ
    const n = noise(c, 'pink')
    const lp = filter(c, 'lowpass', 900)
    const g = c.createGain()
    g.gain.value = 0.25
    n.connect(lp).connect(g).connect(out)
    n.start()
    // dế kêu: sóng sin cao bật tắt theo nhịp
    const o = c.createOscillator()
    o.frequency.value = 4400
    const cg = c.createGain()
    cg.gain.value = 0
    const pan = c.createStereoPanner()
    pan.pan.value = 0.4
    o.connect(cg).connect(pan).connect(out)
    o.start()
    let alive = true
    let timer = 0
    const chirp = () => {
      if (!alive) return
      const t = c.currentTime
      for (let i = 0; i < 3; i++) {
        const s = t + i * 0.06
        cg.gain.setValueAtTime(0.0001, s)
        cg.gain.exponentialRampToValueAtTime(0.035, s + 0.01)
        cg.gain.exponentialRampToValueAtTime(0.0001, s + 0.045)
      }
      pan.pan.setValueAtTime(Math.random() * 1.2 - 0.6, t)
      timer = window.setTimeout(chirp, 600 + Math.random() * 900)
    }
    timer = window.setTimeout(chirp, 200)
    return () => {
      alive = false
      clearTimeout(timer)
      n.stop()
      o.stop()
    }
  },
  brown(c, out) {
    const n = noise(c, 'brown')
    const lp = filter(c, 'lowpass', 1000)
    n.connect(lp).connect(out)
    n.start()
    return () => n.stop()
  },
}

const FADE = 0.8

/** Phát (hoặc đổi) âm thanh nền; 'off' để tắt. Chuyển mượt bằng fade. */
export function playAmbient(kind: Ambient) {
  if (current?.kind === kind) return
  if (kind === 'off') return stopAmbient()
  try {
    const { ctx: c, master: m } = audio()
    const old = current
    const bus = c.createGain()
    bus.gain.value = 0
    bus.connect(m)
    const stop = BUILDERS[kind](c, bus)
    bus.gain.linearRampToValueAtTime(1, c.currentTime + FADE)
    m.gain.cancelScheduledValues(c.currentTime)
    m.gain.linearRampToValueAtTime(volume * 0.6, c.currentTime + FADE)
    current = {
      kind,
      stop: () => {
        bus.gain.cancelScheduledValues(c.currentTime)
        bus.gain.setValueAtTime(bus.gain.value, c.currentTime)
        bus.gain.linearRampToValueAtTime(0, c.currentTime + FADE)
        window.setTimeout(() => {
          stop()
          bus.disconnect()
        }, FADE * 1000 + 50)
      },
    }
    old?.stop()
  } catch {
    /* trình duyệt không hỗ trợ hoặc chặn âm thanh */
  }
}

export function stopAmbient() {
  current?.stop()
  current = null
}

export function setAmbientVolume(v: number) {
  volume = Math.max(0, Math.min(1, v))
  if (ctx && master && current) master.gain.setTargetAtTime(volume * 0.6, ctx.currentTime, 0.05)
}

export const ambientPlaying = () => current?.kind ?? 'off'

/** Chrome chặn âm thanh khi chưa có thao tác → mở lại ở lần chạm đầu tiên */
if (typeof window !== 'undefined') {
  const unlock = () => {
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {})
  }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
}
