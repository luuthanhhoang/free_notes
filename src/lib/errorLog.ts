/* Nhật ký lỗi trong app: vòng đệm trong localStorage, không gửi đi đâu.
 * Ghi lỗi chưa bắt (window.onerror, unhandledrejection), các lần phải sửa nội dung trang cho hợp lệ,
 * và thiếu sót của máy chủ đồng bộ. Chỉ ghi thời gian, loại, id trang và thông điệp kỹ thuật —
 * không ghi chữ người dùng viết. Xem trong Cài đặt → Đồng bộ & dữ liệu → Nhật ký lỗi. */

export type LogKind = 'error' | 'rejection' | 'repair' | 'import' | 'sync'

export interface LogEntry {
  /** thời điểm (ms) */
  t: number
  kind: LogKind
  msg: string
  /** id trang liên quan (nếu có) */
  page?: string
  /** chi tiết kỹ thuật ngắn: chỗ đã sửa, dòng ngăn xếp đầu… */
  detail?: string
}

export const LOG_KEY = 'muc:error-log'
export const LOG_MAX = 200
const MSG_MAX = 300
const DETAIL_MAX = 1200

const listeners = new Set<() => void>()
let cache: LogEntry[] | null = null

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readLog(): LogEntry[] {
  if (cache) return cache
  try {
    const raw = storage()?.getItem(LOG_KEY)
    const arr = raw ? JSON.parse(raw) : []
    cache = Array.isArray(arr) ? arr.filter((e) => e && typeof e.t === 'number' && typeof e.msg === 'string') : []
  } catch {
    cache = []
  }
  return cache
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function logEvent(kind: LogKind, msg: string, extra: { page?: string; detail?: string } = {}) {
  const e: LogEntry = { t: Date.now(), kind, msg: clip(String(msg || '(không có thông điệp)'), MSG_MAX) }
  if (extra.page) e.page = extra.page
  if (extra.detail) e.detail = clip(extra.detail, DETAIL_MAX)
  const prev = readLog()
  // lỗi lặp liên tục (vd trong vòng lặp vẽ) → không đẩy trôi các mục khác
  const last = prev[prev.length - 1]
  if (last && last.kind === e.kind && last.msg === e.msg && last.page === e.page && e.t - last.t < 2000) return
  cache = [...prev, e].slice(-LOG_MAX)
  persist()
}

export function clearLog() {
  cache = []
  persist()
}

function persist() {
  const s = storage()
  if (s) {
    let list = cache ?? []
    // localStorage đầy → bỏ bớt mục cũ thay vì mất cả nhật ký
    while (list.length) {
      try {
        s.setItem(LOG_KEY, JSON.stringify(list))
        break
      } catch {
        list = list.slice(Math.ceil(list.length / 2))
        cache = list
      }
    }
    if (!list.length) s.removeItem(LOG_KEY)
  }
  listeners.forEach((l) => l())
}

export function onLogChange(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** Văn bản để sao chép gửi kèm khi báo lỗi */
export function formatLog(entries: LogEntry[] = readLog()): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const head = `Nhật ký lỗi Mực — ${new Date().toISOString()}${ua ? `\n${ua}` : ''}\n`
  return (
    head +
    entries
      .map((e) => `${new Date(e.t).toISOString()} [${e.kind}]${e.page ? ` trang ${e.page}` : ''} ${e.msg}${e.detail ? `\n    ${e.detail.replace(/\n/g, '\n    ')}` : ''}`)
      .join('\n')
  )
}

/* ---------- Thông báo nhẹ cho người dùng ---------- */

type Notice = (text: string) => void
let notice: Notice | null = null
/** Giao diện cài cách hiện thông báo (toast); tầng dữ liệu không phụ thuộc giao diện */
export function setNotice(n: Notice | null) {
  notice = n
}

const pendingRepairs = new Map<string, number>()
let repairTimer: ReturnType<typeof setTimeout> | null = null

/** Gom các lần sửa nội dung trong ~1 giây thành một thông báo: “Đã sửa N chỗ không hợp lệ khi nhập” */
export function noticeRepair(count: number, where: string) {
  if (count <= 0) return
  pendingRepairs.set(where, (pendingRepairs.get(where) ?? 0) + count)
  if (repairTimer) return
  repairTimer = setTimeout(() => {
    repairTimer = null
    for (const [w, n] of pendingRepairs) notice?.(`Đã sửa ${n.toLocaleString('vi-VN')} chỗ không hợp lệ ${w}. Chi tiết trong Cài đặt → Nhật ký lỗi.`)
    pendingRepairs.clear()
  }, 800)
}

/* ---------- Bắt lỗi chưa xử lý ---------- */

let installed = false
export function installErrorLog(show?: Notice) {
  if (show) setNotice(show)
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (ev) => {
    // lỗi tải tài nguyên (ảnh, script) không có `error` và không phải lỗi mã
    if (!ev.error && !ev.message) return
    const err = ev.error as Error | undefined
    const where = ev.filename ? ` (${ev.filename.replace(location.origin, '')}:${ev.lineno}:${ev.colno})` : ''
    logEvent('error', (err?.message ?? ev.message) + where, { detail: stackTop(err) })
  })
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason as unknown
    if (r instanceof DOMException && r.name === 'AbortError') return
    const msg = r instanceof Error ? `${r.name}: ${r.message}` : typeof r === 'string' ? r : safeJSON(r)
    logEvent('rejection', msg, { detail: r instanceof Error ? stackTop(r) : undefined })
  })
}

const stackTop = (e?: Error) => e?.stack?.split('\n').slice(0, 6).join('\n')
const safeJSON = (v: unknown) => {
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}
