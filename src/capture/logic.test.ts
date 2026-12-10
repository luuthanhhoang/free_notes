import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendNodes, capturedLabel, captureNodes, captureTitle, captureToTask, cardDraft, classifyLine, extractUrl, fromShare, type Capture } from './logic'

// Thứ Năm 10/12/2026, 10:00 giờ máy (Asia/Ho_Chi_Minh, đặt trong src/test/setup.ts)
const NOW = new Date(2026, 11, 10, 10, 0)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

const cap = (extra: Partial<Capture> = {}): Capture => ({ id: 'c1', type: 'note', text: '', createdAt: NOW.getTime(), ...extra })

describe('classifyLine — phân loại dòng gõ', () => {
  it('rỗng', () => {
    expect(classifyLine('   ')).toEqual({ kind: 'empty' })
  })

  it('có ngày/giờ → việc, giữ nhãn và ưu tiên', () => {
    const r = classifyLine('Nộp bài tập Toán mai 9h #Toán !1')
    expect(r.kind).toBe('task')
    if (r.kind !== 'task') return
    expect(r.parse).toMatchObject({ title: 'Nộp bài tập Toán', due: '2026-12-11', dueTime: '09:00', priority: 3, tags: ['Toán'] })
  })

  it('chỉ có giờ → việc hôm nay; lặp lại → việc', () => {
    expect(classifyLine('gọi mẹ 20h')).toMatchObject({ kind: 'task', parse: { due: '2026-12-10', dueTime: '20:00' } })
    expect(classifyLine('chạy bộ mỗi T2 T5')).toMatchObject({ kind: 'task', parse: { repeat: { every: 'week', days: [1, 4] } } })
  })

  it('không có ngày giờ → ghi chú (kể cả có #nhãn hay !ưu tiên)', () => {
    expect(classifyLine('Ý tưởng: dùng sơ đồ tư duy cho chương 4')).toEqual({ kind: 'note', text: 'Ý tưởng: dùng sơ đồ tư duy cho chương 4' })
    expect(classifyLine('đọc thêm về đạo hàm #Toán')).toMatchObject({ kind: 'note' })
  })

  it('chỉ có ngày giờ, không có nội dung → ghi chú, không tạo việc không tên', () => {
    expect(classifyLine('mai 9h')).toEqual({ kind: 'note', text: 'mai 9h' })
  })

  it('có liên kết → liên kết, chữ còn lại làm chú thích', () => {
    expect(classifyLine('bài giảng hay https://example.com/a?b=1.')).toEqual({ kind: 'link', url: 'https://example.com/a?b=1', text: 'bài giảng hay' })
    expect(classifyLine('www.khanacademy.org')).toEqual({ kind: 'link', url: 'https://www.khanacademy.org', text: '' })
  })

  it('người dùng tự chọn loại', () => {
    expect(classifyLine('họp nhóm mai 9h', 'note')).toEqual({ kind: 'note', text: 'họp nhóm mai 9h' })
    expect(classifyLine('mua sách tham khảo', 'task')).toMatchObject({ kind: 'task', parse: { title: 'mua sách tham khảo', due: undefined } })
    // Ép thành việc: liên kết nằm trong tiêu đề
    expect(classifyLine('xem https://a.vn', 'task')).toMatchObject({ kind: 'task', parse: { title: 'xem https://a.vn' } })
  })
})

describe('extractUrl / fromShare — dữ liệu chia sẻ', () => {
  it('lấy liên kết đầu tiên, bỏ dấu câu cuối', () => {
    expect(extractUrl('xem (https://vi.wikipedia.org/wiki/Đạo_hàm), hay lắm')).toBe('https://vi.wikipedia.org/wiki/Đạo_hàm')
    expect(extractUrl('không có gì')).toBeNull()
  })

  it('Android để liên kết trong text', () => {
    expect(fromShare({ title: 'Video bài giảng', text: 'Xem nè https://youtu.be/abc' })).toEqual({ type: 'link', text: 'Video bài giảng\nXem nè', url: 'https://youtu.be/abc' })
  })

  it('tiêu đề trùng chữ thì giữ một', () => {
    expect(fromShare({ title: 'Ghi chú', text: 'Ghi chú', url: 'https://a.vn' })).toEqual({ type: 'link', text: 'Ghi chú', url: 'https://a.vn' })
  })

  it('chỉ có chữ → ghi chú; rỗng → null', () => {
    expect(fromShare({ text: '  Công thức Bayes  ' })).toEqual({ type: 'note', text: 'Công thức Bayes' })
    expect(fromShare({ title: '', text: '', url: '' })).toBeNull()
  })
})

describe('chuyển mục hộp thư', () => {
  it('ghi chú → việc: hiểu lại ngày giờ, phần sau dòng đầu thành ghi chú của việc', () => {
    const t = captureToTask(cap({ text: 'Ôn chương 3 thứ 6 #Lý\nnhớ làm bài 5, 6' }))
    expect(t).toMatchObject({ title: 'Ôn chương 3', due: '2026-12-11', tags: ['Lý'], notes: 'nhớ làm bài 5, 6', status: 'todo', priority: 0 })
  })

  it('liên kết → việc: tiêu đề là chú thích hoặc tên miền, liên kết vào ghi chú', () => {
    expect(captureToTask(cap({ type: 'link', text: '', url: 'https://www.coursera.org/learn/x' }))).toMatchObject({ title: 'coursera.org', notes: 'https://www.coursera.org/learn/x' })
  })

  it('ảnh → việc: chữ nhận dạng vào ghi chú', () => {
    expect(captureToTask(cap({ type: 'image', text: 'Bảng ôn thi', ocr: 'Câu 1\nCâu 2', fileId: 'f' }))).toMatchObject({ title: 'Bảng ôn thi', notes: 'Câu 1\nCâu 2' })
  })

  it('tiêu đề mặc định theo loại', () => {
    expect(captureTitle(cap({ type: 'image' }))).toBe('Ảnh chụp')
    expect(captureTitle(cap({ type: 'image', ocr: '\n  Định lý Pytago\nabc' }))).toBe('Định lý Pytago')
    expect(captureTitle(cap({ type: 'audio' }))).toBe('Ghi âm')
  })

  it('thẻ: "từ — nghĩa" tách hai mặt; nhiều dòng → dòng đầu là mặt trước', () => {
    expect(cardDraft(cap({ text: 'ubiquitous — có mặt khắp nơi' }))).toEqual({ front: 'ubiquitous', back: 'có mặt khắp nơi' })
    expect(cardDraft(cap({ text: 'Định lý Viète', type: 'image', ocr: 'x1 + x2 = -b/a\nx1·x2 = c/a' }))).toEqual({ front: 'Định lý Viète', back: 'x1 + x2 = -b/a\nx1·x2 = c/a' })
  })

  it('khối chèn vào trang: ảnh + chú thích + chữ nhận dạng trong trích dẫn', () => {
    const nodes = captureNodes(cap({ type: 'image', text: 'Bảng thứ 3', ocr: 'dòng 1\n\ndòng 2', fileId: 'f' }), { imageSrc: 'data:image/png;base64,AA' })
    expect(nodes.map((n) => n.type)).toEqual(['image', 'paragraph', 'blockquote'])
    expect(nodes[2].content).toHaveLength(2)
  })

  it('khối chèn: liên kết có mark link; ghi âm là khối audioBlock', () => {
    expect(captureNodes(cap({ type: 'link', text: 'đọc sau', url: 'https://a.vn' }))[1]).toMatchObject({ content: [{ text: 'https://a.vn', marks: [{ type: 'link', attrs: { href: 'https://a.vn' } }] }] })
    expect(captureNodes(cap({ type: 'audio', memoId: 'm1', text: 'Bài giảng' }))[0]).toEqual({ type: 'audioBlock', attrs: { memoId: 'm1' } })
  })

  it('thêm vào cuối trang, trước đoạn trống cuối, không sửa bản gốc', () => {
    const doc = { type: 'doc', content: [{ type: 'heading' }, { type: 'paragraph' }] }
    const out = appendNodes(doc, [{ type: 'image' }])
    expect(out.content!.map((n) => n.type)).toEqual(['heading', 'image', 'paragraph'])
    expect(doc.content).toHaveLength(2)
    expect(appendNodes(undefined, [{ type: 'blockquote' }]).content!.map((n) => n.type)).toEqual(['blockquote', 'paragraph'])
  })
})

describe('capturedLabel', () => {
  it('hôm nay → giờ; hôm qua; ngày khác', () => {
    expect(capturedLabel(new Date(2026, 11, 10, 8, 5).getTime())).toBe('08:05')
    expect(capturedLabel(new Date(2026, 11, 9, 21, 0).getTime())).toBe('Hôm qua 21:00')
    expect(capturedLabel(new Date(2026, 11, 1, 9, 0).getTime())).toBe('T3 1/12')
  })
})
