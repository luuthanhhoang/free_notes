import { useSyncExternalStore } from 'react'
import { db } from '@/db'
import { fetchRemoteFile } from '@/sync/engine'
import { readLocal, toast, writeLocal } from '@/lib/app'
import { playableBlob, setAudioSession } from './capture'
import { clampRate, downsample, loopTarget, nextLoopStep, playRange, rmsLevels, silentRanges, skipTarget, type Span } from './logic'
import { getMemo, type Memo } from './memos'

/* Trình phát dùng chung cả ứng dụng: một thẻ <audio> duy nhất (tạo bằng JS, không gắn vào cây React)
 * → chuyển trang vẫn phát tiếp; trang Ghi âm, khối âm thanh trong ghi chú và thanh nổi cùng điều khiển nó. */

export interface PlayerState {
  memoId: string | null
  title: string
  fileId: string | null
  loading: boolean
  failed: boolean
  playing: boolean
  /** độ dài tệp (ms) */
  dur: number
  /** vùng phát sau khi cắt */
  range: Span
  rate: number
  /** điểm A đã đặt, chờ đặt B */
  loopA: number | null
  loop: Span | null
  skipSilence: boolean
  enhance: boolean
  silences: [number, number][]
  /** dạng sóng chi tiết (giải mã từ tệp) */
  wave: number[] | null
}

interface Prefs {
  rate: number
  skipSilence: boolean
  enhance: boolean
}
const PREFS = 'fn:player'
const prefs = readLocal<Prefs>(PREFS, { rate: 1, skipSilence: false, enhance: false })

let state: PlayerState = {
  memoId: null,
  title: '',
  fileId: null,
  loading: false,
  failed: false,
  playing: false,
  dur: 0,
  range: { a: 0, b: 0 },
  rate: prefs.rate,
  loopA: null,
  loop: null,
  skipSilence: prefs.skipSilence,
  enhance: prefs.enhance,
  silences: [],
  wave: null,
}
const listeners = new Set<() => void>()
const set = (patch: Partial<PlayerState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const usePlayer = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
export const playerState = () => state

/* ---------- Thẻ audio ---------- */

// WAV im lặng rất ngắn: phát ngay trong cú chạm để iOS "mở khoá" thẻ audio, sau đó đổi nguồn phát tiếp được
const SILENT =
  'data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=='
let el: HTMLAudioElement | null = null
let unlocked = false
let url: string | null = null
const urls = new Map<string, string>()
const analysis = new Map<string, { silences: [number, number][]; wave: number[] }>()

function audio(): HTMLAudioElement {
  if (el) return el
  const a = new Audio()
  a.preload = 'auto'
  a.setAttribute('playsinline', '')
  a.addEventListener('play', () => {
    a.playbackRate = state.rate
    set({ playing: true })
    setAudioSession('playback')
    graph?.ctx.resume().catch(() => {})
    startTick()
  })
  a.addEventListener('pause', () => set({ playing: false }))
  a.addEventListener('ended', () => {
    set({ playing: false })
    if (state.loop) {
      seekRaw(state.loop.a)
      a.play().catch(() => {})
    }
  })
  a.addEventListener('loadedmetadata', () => {
    if (a.src === SILENT) return
    if (Number.isFinite(a.duration) && a.duration > 0 && Math.abs(a.duration * 1000 - state.dur) > 500) set({ dur: a.duration * 1000 })
  })
  a.addEventListener('error', () => {
    if (a.src && a.src !== SILENT && state.memoId) set({ failed: true, loading: false, playing: false })
  })
  a.addEventListener('timeupdate', tick)
  el = a
  return a
}

/** Thời điểm đang phát (ms) — đọc trực tiếp để vẽ mượt bằng requestAnimationFrame */
export const playerTime = () => (el && el.src !== SILENT ? el.currentTime * 1000 : 0)

function seekRaw(ms: number) {
  const a = audio()
  const go = () => {
    try {
      a.currentTime = Math.max(0, ms) / 1000
    } catch {
      /* chưa tua được */
    }
  }
  if (a.readyState >= 1) go()
  else a.addEventListener('loadedmetadata', go, { once: true })
}

/** Kiểm tra mỗi nhịp: giới hạn vùng cắt, lặp đoạn, bỏ qua khoảng lặng */
function tick() {
  const a = el
  if (!a || !state.memoId || a.src === SILENT) return
  const t = a.currentTime * 1000
  const { range } = state
  if (range.b > 0 && t >= range.b - 30 && !state.loop) {
    a.pause()
    seekRaw(range.a)
    return
  }
  if (t < range.a - 50) return seekRaw(range.a)
  const l = loopTarget(t, state.loop)
  if (l !== null) return seekRaw(l)
  if (state.skipSilence && !a.paused) {
    const s = skipTarget(t, state.silences)
    if (s !== null) seekRaw(Math.min(s, range.b))
  }
}
let ticker = 0
function startTick() {
  if (ticker) return
  ticker = window.setInterval(() => {
    if (!el || el.paused) {
      clearInterval(ticker)
      ticker = 0
      return
    }
    tick()
  }, 80)
}

/* ---------- Tăng cường bản ghi: lọc ồn tần thấp + nén dải động + tăng âm lượng (Web Audio) ---------- */

let graph: { ctx: AudioContext; hp: BiquadFilterNode; comp: DynamicsCompressorNode; gain: GainNode } | null = null
function applyEnhance(on: boolean) {
  if (!on && !graph) return
  try {
    if (!graph) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new Ctx()
      const src = ctx.createMediaElementSource(audio())
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      const comp = ctx.createDynamicsCompressor()
      const gain = ctx.createGain()
      src.connect(hp).connect(comp).connect(gain).connect(ctx.destination)
      graph = { ctx, hp, comp, gain }
    }
    const { hp, comp, gain, ctx } = graph
    hp.frequency.value = on ? 90 : 10
    comp.threshold.value = on ? -32 : 0
    comp.ratio.value = on ? 4 : 1
    comp.knee.value = on ? 12 : 0
    comp.attack.value = 0.005
    comp.release.value = 0.2
    gain.gain.value = on ? 1.9 : 1
    ctx.resume().catch(() => {})
  } catch {
    if (on) toast('Trình duyệt này chưa hỗ trợ tăng cường bản ghi.')
    set({ enhance: false })
  }
}

/* ---------- Nạp bản ghi ---------- */

async function blobUrl(fileId: string): Promise<string | null> {
  const hit = urls.get(fileId)
  if (hit) return hit
  const stored = (await db.files.get(fileId))?.blob ?? (await fetchRemoteFile(fileId))
  if (!stored) return null
  const blob = await playableBlob(stored)
  const u = URL.createObjectURL(blob)
  urls.set(fileId, u)
  // Giải mã một lần để có dạng sóng chi tiết và các khoảng lặng; không được thì vẫn phát bình thường
  analyse(fileId, blob)
  return u
}

async function analyse(fileId: string, blob: Blob) {
  if (analysis.has(fileId)) return
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ac = new Ctx()
    const buf = await ac.decodeAudioData(await blob.arrayBuffer())
    ac.close().catch(() => {})
    const lv = rmsLevels(buf.getChannelData(0), buf.sampleRate, 50)
    const res = { silences: silentRanges(lv, 50), wave: downsample(lv, 240) }
    analysis.set(fileId, res)
    if (state.fileId === fileId) set({ silences: res.silences, wave: res.wave })
  } catch {
    /* định dạng không giải mã được trên trình duyệt này */
  }
}

/** Nạp sẵn (khi mở chi tiết) → bấm phát là phát ngay trong cú chạm, iOS không chặn */
export async function preload(m: Pick<Memo, 'fileId'>) {
  await blobUrl(m.fileId).catch(() => null)
}

function applyMemo(m: Memo) {
  const range = playRange(m.duration, m.trim)
  const an = analysis.get(m.fileId)
  set({
    memoId: m.id,
    title: m.title,
    fileId: m.fileId,
    dur: m.duration,
    range,
    loop: null,
    loopA: null,
    failed: false,
    silences: an?.silences ?? [],
    wave: an?.wave ?? null,
  })
  mediaSession(m.title)
}

/** Cập nhật vùng cắt / tên khi bản ghi đang phát được sửa */
export function syncMemo(m: Memo) {
  if (state.memoId !== m.id) return
  const range = playRange(m.duration, m.trim)
  if (range.a !== state.range.a || range.b !== state.range.b || m.title !== state.title) set({ range, title: m.title })
}

/** Phát một bản ghi (từ đầu vùng cắt hoặc từ `at` ms) */
export async function playMemo(memo: Memo | string, at?: number) {
  const a = audio()
  const m = typeof memo === 'string' ? await getMemo(memo) : memo
  if (!m) {
    toast('Bản ghi này không còn (có thể đã bị xoá hoặc chưa đồng bộ về máy này).')
    return
  }
  if (state.memoId === m.id && url && !state.failed) {
    if (at !== undefined) seekRaw(Math.max(state.range.a, at))
    else if (a.ended || playerTime() >= state.range.b - 50) seekRaw(state.range.a)
    a.play().catch(blocked)
    return
  }
  // Trong cú chạm: mở khoá thẻ audio trên iOS trước khi phải chờ đọc tệp
  if (!unlocked && !urls.has(m.fileId)) {
    a.src = SILENT
    a.play().then(() => (unlocked = true), () => {})
  }
  a.pause()
  applyMemo(m)
  set({ loading: true })
  const cached = urls.get(m.fileId)
  const u = cached ?? (await blobUrl(m.fileId).catch(() => null))
  if (state.memoId !== m.id) return
  if (!u) {
    set({ loading: false, failed: true })
    toast('Không tải được bản ghi. Kiểm tra kết nối rồi thử lại.')
    return
  }
  url = u
  a.src = u
  a.playbackRate = state.rate
  set({ loading: false })
  seekRaw(Math.max(at ?? 0, state.range.a))
  a.play().then(() => (unlocked = true), blocked)
}

const blocked = (err: DOMException) =>
  toast(err?.name === 'NotAllowedError' ? 'Chạm nút phát thêm lần nữa để nghe.' : 'Không phát được bản ghi này trên trình duyệt này.')

/** Chỉ nạp vào trình phát (không phát) — để trang chi tiết hiện đúng bản ghi */
export async function cueMemo(m: Memo) {
  if (state.memoId === m.id) return syncMemo(m)
  const a = audio()
  a.pause()
  applyMemo(m)
  const u = await blobUrl(m.fileId).catch(() => null)
  if (state.memoId !== m.id) return
  if (!u) return set({ failed: true })
  url = u
  a.src = u
  a.playbackRate = state.rate
  seekRaw(state.range.a)
}

export function togglePlay() {
  const a = el
  if (!a || !state.memoId) return
  if (a.paused) {
    if (state.memoId && (a.ended || playerTime() >= state.range.b - 50)) seekRaw(state.range.a)
    a.play().catch(blocked)
  } else a.pause()
}
export const pausePlayer = () => el?.pause()

export function seekTo(ms: number) {
  seekRaw(Math.min(Math.max(ms, state.range.a), state.range.b || ms))
}
export const skipBy = (d: number) => seekTo(playerTime() + d)

export function setRate(r: number) {
  const rate = clampRate(r)
  if (el) el.playbackRate = rate
  set({ rate })
  writeLocal(PREFS, { rate, skipSilence: state.skipSilence, enhance: state.enhance })
}
export function setSkipSilence(on: boolean) {
  set({ skipSilence: on })
  writeLocal(PREFS, { rate: state.rate, skipSilence: on, enhance: state.enhance })
}
export function setEnhance(on: boolean) {
  set({ enhance: on })
  applyEnhance(on)
  writeLocal(PREFS, { rate: state.rate, skipSilence: state.skipSilence, enhance: state.enhance })
}
export function loopStep() {
  const next = nextLoopStep({ a: state.loopA, loop: state.loop }, playerTime(), state.range.b)
  set({ loopA: next.a, loop: next.loop })
  if (next.loop && el?.paused) {
    seekRaw(next.loop.a)
    el.play().catch(blocked)
  }
}
export function setLoop(loop: Span | null) {
  set({ loop, loopA: null })
  if (loop) {
    seekRaw(loop.a)
    el?.play().catch(blocked)
  }
}

export function closePlayer() {
  el?.pause()
  set({ memoId: null, title: '', fileId: null, playing: false, loop: null, loopA: null, failed: false })
  setAudioSession('auto')
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
}

/** Tệp bị xoá → bỏ URL đã nạp */
export function forgetFile(fileId: string) {
  const u = urls.get(fileId)
  if (u) URL.revokeObjectURL(u)
  urls.delete(fileId)
  analysis.delete(fileId)
}

/* Điều khiển trên màn hình khoá / tai nghe (Media Session API) */
function mediaSession(title: string) {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'Mực · Ghi âm' })
    navigator.mediaSession.setActionHandler('play', () => togglePlay())
    navigator.mediaSession.setActionHandler('pause', () => pausePlayer())
    navigator.mediaSession.setActionHandler('seekbackward', () => skipBy(-15_000))
    navigator.mediaSession.setActionHandler('seekforward', () => skipBy(15_000))
  } catch {
    /* trình duyệt không hỗ trợ đủ hành động */
  }
}

/** Tải tệp gốc về máy */
export async function downloadMemo(m: Memo) {
  const u = await blobUrl(m.fileId).catch(() => null)
  if (!u) return toast('Không tải được bản ghi.')
  const f = await db.files.get(m.fileId)
  const ext = /webm/.test(f?.type ?? '') ? 'webm' : /ogg/.test(f?.type ?? '') ? 'ogg' : 'm4a'
  const a = document.createElement('a')
  a.href = u
  a.download = `${m.title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'ghi-am'}.${ext}`
  a.click()
}

// Chỉ khi phát triển: để kiểm tra trong trình duyệt preview
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__mucPlayer = { state: () => state, time: playerTime, seekTo, setRate, setSkipSilence, loopStep, setLoop }
}
