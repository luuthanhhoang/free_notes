import { useSyncExternalStore } from 'react'
import { readLocal, toast, writeLocal } from '@/lib/app'
import { MIC_MESSAGES, acquireMic, isIOS, micPermission, startCapture, type Capture, type MicError } from './capture'
import { defaultTitle, downsample, joinTranscript } from './logic'
import { newMemoId, patchMemo, putMemo, type Memo } from './memos'

/* Ghi âm toàn ứng dụng: một kho dùng chung → chuyển trang vẫn ghi tiếp, thanh ghi âm nổi luôn hiện.
 * Mỗi lần ghi tạo một Memo (bảng items) trỏ tới tệp âm thanh (bảng files). */

export type RecStatus = 'idle' | 'recording' | 'paused' | 'saving'

export interface RecState {
  status: RecStatus
  memoId: string | null
  startedAt: number
  title: string
  pageId: string | null
  promptId: string | null
  marks: number[]
  /** tự tạm dừng vì người dùng rời app / tắt màn hình (iOS) */
  interrupted: boolean
  /** phiên âm trực tiếp (nếu bật) */
  live: string
}

const IDLE: RecState = { status: 'idle', memoId: null, startedAt: 0, title: '', pageId: null, promptId: null, marks: [], interrupted: false, live: '' }

let state: RecState = IDLE
let cap: Capture | null = null
const listeners = new Set<() => void>()
const set = (patch: Partial<RecState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
export const useRec = () => useSyncExternalStore(subscribe, () => state)
export const recState = () => state

export const recElapsed = () => cap?.elapsed() ?? 0
export const recLevel = () => cap?.level() ?? 0
export const recLevels = () => cap?.levels() ?? []

/* ---------- Hỏi quyền micro: giải thích trước lần đầu, hướng dẫn khi bị chặn ---------- */

export interface MicAsk {
  /** null = giải thích trước khi xin quyền; còn lại = lỗi cần hướng dẫn */
  error: MicError | null
  onAllow?: () => void
}
let micAsk: MicAsk | null = null
const micListeners = new Set<() => void>()
export const useMicAsk = () =>
  useSyncExternalStore(
    (l) => {
      micListeners.add(l)
      return () => micListeners.delete(l)
    },
    () => micAsk,
  )
export function setMicAsk(v: MicAsk | null) {
  micAsk = v
  micListeners.forEach((l) => l())
}

const EXPLAINED = 'fn:mic-explained'
/** Lần đầu (chưa từng cho phép): hiện lời giải thích; bấm "Cho phép" là một cú chạm mới → iOS vẫn hỏi quyền được */
export async function needsExplain() {
  if (readLocal(EXPLAINED, { v: false }).v) return false
  const p = await micPermission()
  return p !== 'granted'
}
export const markExplained = () => writeLocal(EXPLAINED, { v: true })

/** Mở micro, hiện hướng dẫn nếu bị chặn */
export async function openMic(): Promise<MediaStream | null> {
  const s = await acquireMic()
  if (typeof s !== 'string') return s
  if (s === 'denied') setMicAsk({ error: s })
  else toast(MIC_MESSAGES[s])
  return null
}

/* ---------- Chèn vào trang văn bản đang mở (do src/audio/nodes.tsx đăng ký) ---------- */

export interface DocSink {
  pageId: string
  stamp: (memoId: string, ms: number) => boolean
  block: (memoId: string) => boolean
  alive: () => boolean
}
let sink: DocSink | null = null
const sinkListeners = new Set<() => void>()
export function setDocSink(s: DocSink | null) {
  if (sink === s) return
  sink = s
  sinkListeners.forEach((l) => l())
}
export function clearDocSink(pageId: string) {
  if (sink?.pageId === pageId) setDocSink(null)
}
export const useDocSink = () =>
  useSyncExternalStore(
    (l) => {
      sinkListeners.add(l)
      return () => sinkListeners.delete(l)
    },
    () => (sink?.alive() ? sink : null),
  )

/* ---------- Phiên âm (Web Speech API) — chỉ khi trình duyệt có, lỗi thì im lặng bỏ qua ---------- */

type SR = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}
const SRClass = () =>
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition)
export const canTranscribe = () => !!SRClass()

let rec: SR | null = null
let finals: string[] = []
let trLang: string | null = null
function startTranscribe(lang: string, keep = false) {
  const C = SRClass()
  if (!C) return
  trLang = lang
  if (!keep) finals = []
  let alive = true
  const run = () => {
    try {
      const r = new C()
      r.lang = lang
      r.continuous = true
      r.interimResults = true
      r.onresult = (e) => {
        let interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]
          if (res.isFinal) finals.push(res[0].transcript)
          else interim += res[0].transcript
        }
        set({ live: joinTranscript(finals, interim) })
      }
      r.onerror = () => {}
      // Chrome tự dừng sau một lúc im lặng → chạy lại khi vẫn đang ghi
      r.onend = () => {
        if (alive && rec === r && state.status === 'recording') run()
      }
      rec = r
      r.start()
    } catch {
      alive = false
      rec = null
    }
  }
  run()
}
function stopTranscribe(): string {
  const r = rec
  rec = null
  try {
    r?.stop()
  } catch {
    /* bỏ qua */
  }
  const text = joinTranscript(finals)
  finals = []
  trLang = null
  return text
}

/* ---------- Giữ màn hình sáng khi đang ghi (Wake Lock: Safari 16.4+, Chrome) ---------- */

let wake: { release(): Promise<void> } | null = null
async function holdWake() {
  try {
    wake = (await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')) ?? null
  } catch {
    wake = null
  }
}
function releaseWake() {
  wake?.release().catch(() => {})
  wake = null
}

/* ---------- Ghi ---------- */

export interface StartOpts {
  memoId?: string
  title?: string
  pageId?: string | null
  promptId?: string | null
  tags?: string[]
  /** mã ngôn ngữ để phiên âm (vd 'en-US'); bỏ trống = không phiên âm */
  transcribe?: string
  /** luồng micro đã mở sẵn (chế độ luyện nói mở micro lúc bấm Bắt đầu) */
  stream?: MediaStream
  /** tự dừng khi đủ thời lượng (ms) — đồng hồ nói của chế độ luyện nói */
  maxMs?: number
  /** ghi chú sẵn cho bản ghi (vd ý chuẩn bị) */
  note?: string
}

let limit = 0
let limitTimer = 0

const savedListeners = new Set<(m: Memo | null, memoId: string) => void>()
/** Nghe khi một bản ghi vừa lưu xong (chế độ luyện nói dùng để mở phần đánh giá) */
export function onMemoSaved(l: (m: Memo | null, memoId: string) => void) {
  savedListeners.add(l)
  return () => {
    savedListeners.delete(l)
  }
}

/** Bắt đầu ghi; trả về id bản ghi (đã biết trước khi lưu → chèn khối vào trang ngay được) */
export async function startMemo(opts: StartOpts = {}): Promise<string | null> {
  if (state.status !== 'idle') {
    toast('Đang ghi một bản khác — dừng bản đó trước nhé.')
    return null
  }
  const memoId = opts.memoId ?? newMemoId()
  if (!opts.stream && (await needsExplain())) {
    setMicAsk({ error: null, onAllow: () => void startMemo({ ...opts, memoId }) })
    return memoId
  }
  const stream = opts.stream ?? (await openMic())
  if (!stream) return null
  markExplained()
  const tags = opts.tags ?? []
  let note = opts.note ?? ''
  const c = startCapture(stream, {
    name: opts.promptId ? 'luyen-noi' : 'ghi-am',
    onDone: async (r, reason) => {
      const s = state
      const transcript = stopTranscribe()
      clearInterval(limitTimer)
      cap = null
      releaseWake()
      window.removeEventListener('beforeunload', guard)
      let memo: Memo | null = null
      if (r) {
        memo = {
          id: memoId,
          title: s.title || defaultTitle(r.startedAt),
          fileId: r.fileId,
          createdAt: r.startedAt,
          duration: r.duration,
          wave: downsample(r.levels, 72),
          ...(r.marks.length ? { marks: r.marks } : null),
          ...(tags.length ? { tags } : null),
          pageId: s.pageId,
          promptId: s.promptId,
          ...(transcript ? { transcript } : null),
          ...(note ? { note } : null),
        }
        try {
          await putMemo(memo)
        } catch (e) {
          console.error(e)
          toast('Không lưu được bản ghi.')
          memo = null
        }
        if (memo && reason === 'interrupted')
          toast('Ghi âm đã dừng vì micro bị ngắt (khoá màn hình, cuộc gọi hoặc app khác dùng micro). Phần đã ghi đã được lưu.')
      }
      state = IDLE
      listeners.forEach((l) => l())
      savedListeners.forEach((l) => l(memo, memoId))
    },
  })
  cap = c
  set({
    status: 'recording',
    memoId,
    startedAt: c.startedAt,
    title: opts.title ?? '',
    pageId: opts.pageId ?? null,
    promptId: opts.promptId ?? null,
    marks: [],
    interrupted: false,
    live: '',
  })
  if (opts.transcribe) startTranscribe(opts.transcribe)
  limit = opts.maxMs ?? 0
  clearInterval(limitTimer)
  if (limit) limitTimer = window.setInterval(() => cap && cap.elapsed() >= limit && stopMemo(), 100)
  setNote = (v: string) => (note = v)
  holdWake()
  window.addEventListener('beforeunload', guard)
  if (isIOS() && !readLocal('fn:ios-rec-hint', { v: false }).v) {
    writeLocal('fn:ios-rec-hint', { v: true })
    toast('Mẹo: iPhone/iPad dừng micro khi khoá màn hình hoặc chuyển app. Mực sẽ giữ màn hình sáng trong lúc ghi.')
  }
  return memoId
}

const guard = (e: BeforeUnloadEvent) => {
  e.preventDefault()
  e.returnValue = ''
}

export function stopMemo() {
  if (!cap) return
  set({ status: 'saving' })
  cap.stop()
}

export function pauseMemo(interrupted = false) {
  if (cap?.pause()) {
    set({ status: 'paused', interrupted })
    try {
      rec?.stop()
    } catch {
      /* bỏ qua */
    }
  }
}
export function resumeMemo() {
  if (!cap) return
  if (cap.resume()) {
    set({ status: 'recording', interrupted: false })
    holdWake()
    if (trLang) startTranscribe(trLang, true)
  }
  // không tiếp tục được (micro đã bị hệ thống ngắt) → cap tự dừng và lưu phần đã ghi
}

/** Đánh dấu mốc; nếu đang mở một trang văn bản thì chèn luôn mốc thời gian vào chỗ con trỏ */
export function markMemo(): number | null {
  if (!cap || !state.memoId) return null
  const t = cap.mark()
  set({ marks: [...cap.marks()] })
  if (sink?.alive()) sink.stamp(state.memoId, t)
  return t
}

/** Chèn khối bản ghi đang ghi vào trang văn bản đang mở */
export function insertCurrentIntoDoc() {
  if (!state.memoId || !sink?.alive()) return false
  const ok = sink.block(state.memoId)
  if (ok && !state.pageId) set({ pageId: sink.pageId })
  return ok
}

export const renameCurrent = (title: string) => set({ title })
let setNote: (v: string) => void = () => {}
/** Đặt ghi chú cho bản đang ghi (lưu cùng lúc với bản ghi) */
export const noteCurrent = (v: string) => setNote(v)
/** Giới hạn thời lượng của bản đang ghi (ms, 0 = không giới hạn) */
export const recLimit = () => limit

/** Cập nhật tên bản ghi đang ghi hoặc đã lưu */
export async function renameMemo(id: string, title: string) {
  if (state.memoId === id) set({ title })
  await patchMemo(id, { title })
}

/* iOS: tắt màn hình / chuyển app → Safari ngắt micro. Tạm dừng ngay để tệp không bị khoảng trống lạ,
 * quay lại thì báo rõ: ghi tiếp được thì chờ người dùng bấm, không được thì lưu phần đã ghi. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!cap) return
    if (document.hidden) {
      if (isIOS() && state.status === 'recording') pauseMemo(true)
    } else {
      if (state.status === 'recording') holdWake()
      if (state.interrupted) {
        const live = cap.stream.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted)
        if (!live) cap.resume() // không ghi tiếp được → tự dừng và lưu
        else toast('Ghi âm đã tạm dừng khi bạn rời Mực. Bấm ● trên thanh ghi âm để ghi tiếp.')
      }
    }
  })
}

// Chỉ khi phát triển: để kiểm tra luồng ghi bằng micro giả trong trình duyệt preview
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__mucRec = { state: () => state, level: recLevel, levels: recLevels, elapsed: recElapsed, stop: stopMemo, mark: markMemo }
}
