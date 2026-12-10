/* Lối tắt trên icon app (manifest "shortcuts"): /?new=doc, /?new=notebook, /?open=review.
 * Đọc một lần lúc khởi động rồi xoá khỏi địa chỉ, để tải lại trang không tạo thêm trang mới. */

type Launch = 'new-doc' | 'new-notebook' | 'review'

let pending: Launch | null = null

if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search)
  const n = q.get('new')
  const o = q.get('open')
  if (n === 'doc' || n === 'notebook') pending = `new-${n}`
  else if (o === 'review') pending = 'review'
  if (n || o || q.has('source')) {
    q.delete('new')
    q.delete('open')
    q.delete('source')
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
