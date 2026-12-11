import { logEvent } from '@/lib/errorLog'

/* Lỗi khi đọc / nhập tệp → câu tiếng Việt nói rõ lý do. Lỗi do Mực tự ném (đã là tiếng Việt) giữ nguyên;
 * lỗi thư viện (giải nén, SQLite, JSON…) được dịch sang lý do người dùng hiểu được. Mọi lỗi đều vào nhật ký. */

const VI = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i

export function importErrorText(err: unknown, fileName?: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  const name = fileName ? `“${fileName}”` : 'này'
  let text: string
  if (raw && VI.test(raw)) text = raw
  else if (/invalid zip|unexpected EOF|invalid (block|distance|length)|zip|central directory|unknown compression/i.test(raw))
    text = `Tệp ${name} bị hỏng hoặc không phải tệp nén hợp lệ (giải nén thất bại). Hãy xuất lại từ app gốc rồi thử lại.`
  else if (/not a database|malformed|database disk image|SQLITE|no such table/i.test(raw))
    text = `Cơ sở dữ liệu Anki trong tệp ${name} bị hỏng hoặc thuộc phiên bản Mực chưa hỗ trợ. Trong Anki, hãy xuất lại bằng “Anki Deck Package (.apkg)”.`
  else if (/zstd|frame|magic/i.test(raw)) text = `Tệp ${name} dùng định dạng nén Anki mới chưa đọc được. Trong Anki, bật “Hỗ trợ phiên bản cũ” khi xuất rồi thử lại.`
  else if (err instanceof SyntaxError || /JSON/i.test(raw)) text = `Tệp ${name} có dữ liệu JSON không hợp lệ.`
  else if (/memory|allocation|too large|Array buffer/i.test(raw)) text = `Tệp ${name} quá lớn để đọc trong trình duyệt này.`
  else text = `Không đọc được tệp ${name}${raw ? ` (${raw})` : ''}.`
  // tên tệp có thể là thông tin riêng → nhật ký không ghi
  logEvent('import', fileName ? text.split(name).join('đã chọn') : text, { detail: raw && raw !== text ? raw : undefined })
  return text
}
