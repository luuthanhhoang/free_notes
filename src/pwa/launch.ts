/* Lối tắt trên icon app (manifest "shortcuts"): /?new=doc, /?new=notebook, /?open=review, /?open=capture.
 * Chia sẻ từ app khác (manifest "share_target", public/share-target.js): /?share=<mã> hoặc /?share-title=…&share-text=…&share-url=….
 * Đọc một lần lúc khởi động rồi xoá khỏi địa chỉ, để tải lại trang không tạo thêm trang mới. */

type Launch = 'new-doc' | 'new-notebook' | 'review' | 'capture'

let pending: Launch | null = null
/** Dữ liệu chia sẻ chờ đưa vào Hộp thư: mã trong Cache Storage (có tệp) hoặc chữ/liên kết đi thẳng trên địa chỉ */
let shared: { id?: string; title?: string; text?: string; url?: string } | null = null

if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search)
  const n = q.get('new')
  const o = q.get('open')
  if (n === 'doc' || n === 'notebook') pending = `new-${n}`
  else if (o === 'review' || o === 'capture') pending = o
  const sh = ['share', 'share-title', 'share-text', 'share-url'].map((k) => q.get(k) ?? undefined)
  if (sh.some(Boolean)) shared = { id: sh[0], title: sh[1], text: sh[2], url: sh[3] }
  if (n || o || shared || q.has('source')) {
    for (const k of ['new', 'open', 'source', 'share', 'share-title', 'share-text', 'share-url']) q.delete(k)
    const rest = q.toString()
    history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash)
  }
}

/** Lấy (và tiêu thụ) hành động khởi động nếu đúng loại */
export function consumeLaunch(kind: Launch): boolean {
  if (pending !== kind) return false
  pending = null
  return true
}

/** Lấy (và tiêu thụ) dữ liệu chia sẻ lúc khởi động */
export function consumeShare() {
  const s = shared
  shared = null
  return s
}
