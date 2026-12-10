import { nanoid } from 'nanoid'
import { db } from '@/db'
import { toast } from '@/lib/app'
import { audioExt, baseMime, isWebKit, pickRecordingMime, sniffAudioType } from '@/ink/media'

/* Lõi ghi âm dùng chung cho sổ viết tay (src/ink/audio.tsx) và phần Ghi âm độc lập.
 * Tách từ useRecorder cũ: chọn định dạng hợp Safari (mp4/aac), lưu tệp vào bảng files,
 * thêm tạm dừng/tiếp tục, đo mức âm (dạng sóng trực tiếp) và phát hiện micro bị ngắt. */

/** Safari 17+: báo hệ thống đang ghi/phát → âm thanh ra loa ngoài, không lí nhí ở loa thoại,
 *  và vẫn phát khi gạt nút im lặng */
export function setAudioSession(type: 'play-and-record' | 'playback' | 'auto') {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (s) {
    try {
      s.type = type
    } catch {
      /* trình duyệt không cho đổi: bỏ qua */
    }
  }
}

/** Blob phát được trên Safari: đúng kiểu MIME (đoán từ nội dung nếu mất), nằm trong bộ nhớ
 *  chứ không trỏ vào IndexedDB (WebKit hay lỗi khi phát media thẳng từ Blob của IndexedDB) */
export async function playableBlob(blob: Blob): Promise<Blob> {
  const buf = await blob.arrayBuffer()
  const type = sniffAudioType(new Uint8Array(buf.slice(0, 16))) ?? baseMime(blob.type || '', 'audio/mp4')
  return new Blob([buf], { type })
}

/** iPhone/iPad (kể cả iPad tự xưng là Mac): tắt màn hình hoặc rời app là Safari ngắt micro */
export const isIOS = () =>
  typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))

export type MicError = 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy'

export const MIC_MESSAGES: Record<MicError, string> = {
  insecure: 'Ghi âm chỉ chạy trên trang https:// (hoặc localhost).',
  unsupported: 'Trình duyệt này chưa hỗ trợ ghi âm. Trên iPhone/iPad hãy dùng Safari iOS 14.5 trở lên.',
  denied:
    'Mực chưa được dùng micro. Trên iPhone/iPad: chạm “aA” trên thanh địa chỉ › Cài đặt trang web › Micrô › Cho phép (app trên màn hình chính: Cài đặt › Safari › Micrô).',
  notfound: 'Không tìm thấy micro trên thiết bị này.',
  busy: 'Không mở được micro (có thể ứng dụng khác đang dùng). Thử lại nhé.',
}

/** Trạng thái quyền micro nếu trình duyệt cho biết; 'unknown' khi không hỏi được (Safari cũ) */
export async function micPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    const s = await navigator.permissions?.query({ name: 'microphone' as PermissionName })
    return s?.state ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

export const canRecord = () =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

/** Mở micro (phải gọi trong lúc người dùng bấm nút để iOS cho phép) */
export async function acquireMic(): Promise<MediaStream | MicError> {
  if (!window.isSecureContext) return 'insecure'
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return 'unsupported'
  try {
    setAudioSession('play-and-record')
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch (err) {
    setAudioSession('auto')
    const name = (err as DOMException)?.name
    return name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'notfound' : 'busy'
  }
}

export interface Captured {
  fileId: string
  type: string
  startedAt: number
  /** độ dài âm thanh thật (ms), đã trừ lúc tạm dừng */
  duration: number
  marks: number[]
  /** mức âm mỗi 100 ms trong lúc ghi (0–1) */
  levels: number[]
}

export interface Capture {
  readonly startedAt: number
  readonly stream: MediaStream
  state(): 'recording' | 'paused' | 'inactive'
  /** thời gian âm thanh đã ghi (ms), không tính lúc tạm dừng */
  elapsed(): number
  /** mức âm hiện tại 0–1 (0 nếu không đo được) */
  level(): number
  /** mức âm 100 ms một lần từ đầu bản ghi */
  levels(): number[]
  marks(): number[]
  mark(): number
  pause(): boolean
  resume(): boolean
  stop(): void
}

export const LEVEL_STEP = 100

/**
 * Bắt đầu ghi từ một luồng micro đã mở. Dừng (bấm hoặc micro bị ngắt) → lưu tệp vào bảng files
 * rồi gọi onDone; bản ghi quá ngắn/không có âm → onDone(null).
 */
export function startCapture(
  stream: MediaStream,
  opts: { name?: string; onDone: (c: Captured | null, reason: 'user' | 'interrupted') => void },
): Capture {
  const webkit = isWebKit()
  const mime = pickRecordingMime((t) => MediaRecorder.isTypeSupported(t), webkit)
  let mr: MediaRecorder
  try {
    mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined)
  } catch {
    mr = new MediaRecorder(stream)
  }
  const chunks: Blob[] = []
  const startedAt = Date.now()
  let pausedAt: number | null = null
  let pausedTotal = 0
  let byUser = false
  const markList: number[] = []
  const levelList: number[] = []
  const elapsed = () => (pausedAt ?? Date.now()) - startedAt - pausedTotal

  // Đo mức âm: không được (trình duyệt chặn AudioContext) thì vẫn ghi bình thường
  let ac: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let buf: Float32Array<ArrayBuffer> | null = null
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ac = new Ctx()
    analyser = ac.createAnalyser()
    analyser.fftSize = 1024
    ac.createMediaStreamSource(stream).connect(analyser)
    buf = new Float32Array(analyser.fftSize)
    ac.resume().catch(() => {})
  } catch {
    ac = null
  }
  const level = () => {
    if (!analyser || !buf || pausedAt !== null) return 0
    analyser.getFloatTimeDomainData(buf)
    let s = 0
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
    // RMS giọng nói thường 0,01–0,2 → nâng lên thang dễ nhìn
    return Math.min(1, Math.sqrt(s / buf.length) * 4)
  }
  const sampler = window.setInterval(() => {
    if (pausedAt !== null) return
    const want = Math.floor(elapsed() / LEVEL_STEP)
    const v = level()
    while (levelList.length < want) levelList.push(v)
  }, LEVEL_STEP)

  const onTrackEnd = () => {
    if (mr.state !== 'inactive') mr.stop()
  }
  stream.getAudioTracks().forEach((t) => t.addEventListener('ended', onTrackEnd))

  mr.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  mr.onerror = () => toast('Ghi âm bị gián đoạn. Phần đã ghi vẫn được lưu.')
  mr.onstop = async () => {
    clearInterval(sampler)
    if (pausedAt !== null) {
      pausedTotal += Date.now() - pausedAt
      pausedAt = null
    }
    stream.getTracks().forEach((t) => {
      t.removeEventListener('ended', onTrackEnd)
      t.stop()
    })
    ac?.close().catch(() => {})
    setAudioSession('auto')
    const reason = byUser ? 'user' : 'interrupted'
    const duration = Date.now() - startedAt - pausedTotal
    if (duration < 1000 || !chunks.length) {
      if (duration >= 1000) toast('Không thu được âm thanh nào. Kiểm tra micro rồi thử lại.')
      return opts.onDone(null, reason)
    }
    const raw = new Blob(chunks, { type: chunks[0].type || mr.mimeType || mime })
    const head = new Uint8Array(await raw.slice(0, 16).arrayBuffer())
    const type = sniffAudioType(head) ?? baseMime(mr.mimeType || chunks[0].type || mime || '', webkit ? 'audio/mp4' : 'audio/webm')
    const blob = new Blob(chunks, { type })
    const fileId = nanoid(12)
    try {
      const name = `${opts.name ?? 'ghi-am'}-${new Date(startedAt).toISOString().slice(0, 16)}.${audioExt(type)}`
      await db.files.add({ id: fileId, name, type, size: blob.size, blob, createdAt: Date.now() })
    } catch (err) {
      console.error(err)
      toast('Không lưu được bản ghi (bộ nhớ trình duyệt đầy?).')
      return opts.onDone(null, reason)
    }
    opts.onDone({ fileId, type, startedAt, duration, marks: markList.filter((x) => x < duration), levels: levelList }, reason)
  }
  // Safari ghi MP4: cắt lát theo giây có thể sinh tệp không phát được → để trình duyệt tự gom một lần
  if (webkit) mr.start()
  else mr.start(1000)

  return {
    startedAt,
    stream,
    state: () => mr.state,
    elapsed,
    level,
    levels: () => levelList,
    marks: () => markList,
    mark: () => {
      const t = elapsed()
      markList.push(t)
      return t
    },
    pause: () => {
      if (mr.state !== 'recording' || typeof mr.pause !== 'function') return false
      try {
        mr.pause()
      } catch {
        return false
      }
      pausedAt = Date.now()
      return true
    },
    resume: () => {
      if (mr.state !== 'paused') return false
      const live = stream.getAudioTracks().some((t) => t.readyState === 'live')
      if (!live) {
        mr.stop()
        return false
      }
      try {
        mr.resume()
      } catch {
        return false
      }
      if (pausedAt !== null) pausedTotal += Date.now() - pausedAt
      pausedAt = null
      ac?.resume().catch(() => {})
      return true
    },
    stop: () => {
      byUser = true
      if (mr.state !== 'inactive') mr.stop()
    },
  }
}
