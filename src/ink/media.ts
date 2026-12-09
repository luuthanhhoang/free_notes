/* Định dạng ghi âm phù hợp từng trình duyệt.
 * Safari (iPadOS/macOS) ghi tốt nhất ở MP4/AAC và phát WebM không ổn định → luôn ưu tiên MP4 trên WebKit.
 * Chrome/Edge/Firefox: WebM/Opus nhỏ gọn và phát lại chắc chắn. */

const WEBKIT_ORDER = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']
const OTHER_ORDER = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

export function pickRecordingMime(isSupported: (t: string) => boolean, webkit: boolean): string {
  return (webkit ? WEBKIT_ORDER : OTHER_ORDER).find((t) => {
    try {
      return isSupported(t)
    } catch {
      return false
    }
  }) ?? ''
}

/** Safari/WebKit (mọi trình duyệt trên iPad đều dùng WebKit) — không có userAgentData của Chromium */
export function isWebKit(nav: { userAgent: string; userAgentData?: unknown; maxTouchPoints?: number } = navigator as never): boolean {
  if (nav.userAgentData) return false // Chromium
  const ua = nav.userAgent
  // iPhone/iPad (kể cả iPadOS tự xưng là Mac): mọi trình duyệt đều chạy WebKit
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return true
  return /Safari/.test(ua) && !/Chrome|Chromium|Android|Firefox/.test(ua)
}

/** Đuôi tệp theo kiểu MIME */
export function audioExt(type: string): string {
  if (type.includes('mp4') || type.includes('aac') || type.includes('m4a')) return 'm4a'
  if (type.includes('ogg')) return 'ogg'
  return 'webm'
}

/** Kiểu MIME gọn (bỏ phần codecs) — Safari phát Blob tốt hơn khi kiểu đơn giản */
export function baseMime(type: string, fallback = 'audio/mp4'): string {
  const t = type.split(';')[0].trim()
  return t || fallback
}

/** Nhận dạng định dạng âm thanh từ vài byte đầu — tệp tải về từ kho đôi khi mất kiểu MIME
 *  (application/octet-stream) và Safari sẽ từ chối phát nếu kiểu sai */
export function sniffAudioType(head: Uint8Array): string | null {
  const s = (a: number, b: number) => String.fromCharCode(...head.slice(a, b))
  if (head.length >= 12 && s(4, 8) === 'ftyp') return 'audio/mp4'
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'audio/webm'
  if (head.length >= 4 && s(0, 4) === 'OggS') return 'audio/ogg'
  if (head.length >= 3 && s(0, 3) === 'ID3') return 'audio/mpeg'
  if (head.length >= 4 && s(0, 4) === 'RIFF') return 'audio/wav'
  return null
}
