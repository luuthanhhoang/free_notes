import type { JSONContent } from '@tiptap/react'
import { createPage, newSheet, type NotebookData, type PageKind, type Paper } from '@/db'

/* Thư viện mẫu ghi chú: trang văn bản, sổ viết tay và thư mục dựng sẵn.
 * Mẫu chỉ là dữ liệu ban đầu — tạo xong là trang bình thường, sửa thoải mái. */

export type TemplateCategory = 'study' | 'work' | 'personal' | 'handwriting'

export const TEMPLATE_CATEGORIES: { id: TemplateCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'study', label: 'Học tập' },
  { id: 'work', label: 'Công việc' },
  { id: 'personal', label: 'Cá nhân' },
  { id: 'handwriting', label: 'Viết tay' },
]

/** Khối thu gọn để vẽ trang giấy mini trong thư viện mẫu */
export type PreviewBlock =
  | { t: 'h'; text: string }
  | { t: 'callout'; emoji: string }
  | { t: 'table'; cols: number; rows: number }
  | { t: 'todo'; n: number }
  | { t: 'list'; n: number }
  | { t: 'toggle'; text: string }
  | { t: 'quote' }
  | { t: 'p' }
  | { t: 'math' }

const toPreview = (n: JSONContent): PreviewBlock | null => {
  switch (n.type) {
    case 'heading':
      return { t: 'h', text: n.content?.[0]?.text ?? '' }
    case 'callout':
      return { t: 'callout', emoji: n.attrs?.emoji ?? '💡' }
    case 'table':
      return { t: 'table', cols: n.content?.[0]?.content?.length ?? 2, rows: Math.min(n.content?.length ?? 2, 4) }
    case 'taskList':
      return { t: 'todo', n: Math.min(n.content?.length ?? 1, 3) }
    case 'bulletList':
    case 'orderedList':
      return { t: 'list', n: Math.min(n.content?.length ?? 1, 3) }
    case 'details':
      return { t: 'toggle', text: n.content?.[0]?.content?.[0]?.text ?? '' }
    case 'blockquote':
      return { t: 'quote' }
    case 'blockMath':
      return { t: 'math' }
    case 'paragraph':
      return { t: 'p' }
    default:
      return null
  }
}

export interface Template {
  id: string
  title: string
  desc: string
  icon: string
  kind: PageKind
  category: TemplateCategory
  /** gợi ý xem trước: khối nội dung (trang), loại giấy (sổ) hoặc danh sách trang con (thư mục) */
  preview: { blocks: PreviewBlock[] } | { paper: Paper } | { items: string[] }
  create: (parentId: string | null) => Promise<string>
}

/* ---------- Dựng nội dung TipTap gọn gàng ---------- */

const t = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const p = (...content: (string | JSONContent)[]): JSONContent => ({
  type: 'paragraph',
  ...(content.length ? { content: content.map((c) => (typeof c === 'string' ? t(c) : c)) } : {}),
})
const h = (level: 1 | 2 | 3, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [t(text)] })
const b = (text: string) => t(text, [{ type: 'bold' }])
const ul = (...items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(...(i ? [i] : []))] })),
})
const todo = (...items: string[]): JSONContent => ({
  type: 'taskList',
  content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(...(i ? [i] : []))] })),
})
const callout = (emoji: string, ...content: (string | JSONContent)[]): JSONContent => ({
  type: 'callout',
  attrs: { emoji },
  content: [p(...content)],
})
const toggle = (summary: string, ...body: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open: false },
  content: [
    { type: 'detailsSummary', content: [t(summary)] },
    { type: 'detailsContent', content: body.length ? body : [p()] },
  ],
})
const quote = (text: string): JSONContent => ({ type: 'blockquote', content: [p(text)] })
const cell = (text: string, header = false): JSONContent => ({
  type: header ? 'tableHeader' : 'tableCell',
  content: [p(...(text ? [text] : []))],
})
const table = (head: string[], rows: string[][]): JSONContent => ({
  type: 'table',
  content: [
    { type: 'tableRow', content: head.map((x) => cell(x, true)) },
    ...rows.map((r) => ({ type: 'tableRow', content: r.map((x) => cell(x)) })),
  ],
})
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content: [...content, p()] })

const today = () => new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
const weekday = () => new Date().toLocaleDateString('vi-VN', { weekday: 'long' })
const DAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']

const notebook = (paper: Paper, pages: number): NotebookData => ({
  paper,
  sheets: Array.from({ length: pages }, () => newSheet()),
})

/* ---------- Mẫu văn bản ---------- */

const docTemplate = (
  id: string,
  title: string,
  icon: string,
  category: TemplateCategory,
  desc: string,
  build: () => { title?: string; doc: JSONContent },
): Template => {
  const sample = build().doc
  return {
    id,
    title,
    desc,
    icon,
    kind: 'doc',
    category,
    preview: {
      blocks: (sample.content ?? [])
        .slice(0, -1) // bỏ đoạn trống cuối
        .map(toPreview)
        .filter((x): x is PreviewBlock => !!x)
        .slice(0, 8),
    },
    create: (parentId) => {
      const r = build()
      return createPage('doc', parentId, { title: r.title ?? title, icon, doc: r.doc })
    },
  }
}

export const TEMPLATES: Template[] = [
  docTemplate('lecture', 'Ghi chú bài giảng', '🎓', 'study', 'Ý chính, khái niệm, câu hỏi ôn tập và tóm tắt cuối buổi.', () => ({
    title: `Bài giảng ${today()}`,
    doc: doc(
      callout('📌', b('Môn: '), '…   ', b('Buổi: '), '…   ', b('Giảng viên: '), '…'),
      h(2, 'Ý chính'),
      ul('', ''),
      h(2, 'Khái niệm cần nhớ'),
      table(['Thuật ngữ', 'Giải thích'], [['', ''], ['', ''], ['', '']]),
      h(2, 'Câu hỏi ôn tập'),
      toggle('Câu 1: …', p('Trả lời: …')),
      toggle('Câu 2: …', p('Trả lời: …')),
      h(2, 'Tóm tắt'),
      p('Viết lại bài học trong 3–5 câu bằng lời của bạn.'),
    ),
  })),
  docTemplate('essay-task2', 'Dàn bài IELTS Writing Task 2', '✍️', 'study', 'Khung bài luận 4 đoạn kèm câu mẫu và danh sách tự kiểm tra trước khi nộp.', () => ({
    title: 'Bài luận IELTS Task 2',
    doc: doc(
      callout('📝', 'Đề bài: dán đề vào đây. Gạch chân từ khoá và xác định dạng đề (discuss both views / opinion / problem–solution…).'),
      h(2, 'Dàn ý nhanh (5 phút)'),
      ul('Quan điểm của tôi: …', 'Ý 1 + ví dụ: …', 'Ý 2 + ví dụ: …'),
      h(2, 'Mở bài'),
      p(t('Diễn đạt lại đề + nêu hướng bài. ', [{ type: 'italic' }]), 'It is often argued that … This essay will discuss both views and explain why I believe …'),
      h(2, 'Thân bài 1'),
      p(t('Câu chủ đề → giải thích → ví dụ. ', [{ type: 'italic' }]), 'On the one hand, those who argue that …'),
      h(2, 'Thân bài 2'),
      p(t('Câu chủ đề → giải thích → ví dụ. ', [{ type: 'italic' }]), 'On the other hand, …'),
      h(2, 'Kết bài'),
      p(t('Tóm lại hai ý + nhắc lại quan điểm. ', [{ type: 'italic' }]), 'In conclusion, …'),
      h(2, 'Tự kiểm tra'),
      todo('Trả lời đúng mọi phần của đề', 'Mỗi đoạn có một ý chính rõ ràng', 'Có ít nhất 2 collocation mới', 'Đủ 250 từ', 'Soát lỗi chia động từ và mạo từ'),
    ),
  })),
  docTemplate('exam', 'Đề cương ôn thi', '🧠', 'study', 'Chia chương, công thức, lỗi hay mắc và lịch ôn.', () => ({
    title: 'Đề cương ôn thi',
    doc: doc(
      callout('⏰', b('Ngày thi: '), '…   ', b('Hình thức: '), 'tự luận / trắc nghiệm'),
      h(2, 'Nội dung theo chương'),
      toggle('Chương 1', ul('Ý chính', 'Ví dụ')),
      toggle('Chương 2', ul('Ý chính', 'Ví dụ')),
      toggle('Chương 3', ul('Ý chính', 'Ví dụ')),
      h(2, 'Công thức quan trọng'),
      { type: 'blockMath', attrs: { latex: 'f\'(x) = \\lim_{h \\to 0} \\frac{f(x+h)-f(x)}{h}' } },
      h(2, 'Lỗi hay mắc'),
      ul(''),
      h(2, 'Lịch ôn'),
      todo('Ôn chương 1', 'Ôn chương 2', 'Làm đề thử'),
    ),
  })),
  docTemplate('reading', 'Ghi chép đọc sách', '📚', 'study', 'Thông tin sách, tóm tắt, trích dẫn hay và bài học rút ra.', () => ({
    title: 'Tên sách',
    doc: doc(
      table(['Tác giả', 'Thể loại', 'Đánh giá'], [['', '', '★★★★☆']]),
      h(2, 'Tóm tắt'),
      p(),
      h(2, 'Trích dẫn hay'),
      quote('“…”'),
      h(2, 'Bài học rút ra'),
      ul('', ''),
    ),
  })),
  docTemplate('meeting', 'Biên bản cuộc họp', '📋', 'work', 'Thành phần, nội dung thảo luận, quyết định và việc cần làm.', () => ({
    title: `Họp ${today()}`,
    doc: doc(
      callout('🗓️', b('Thời gian: '), `${weekday()}, ${today()}   `, b('Địa điểm: '), '…'),
      p(b('Thành phần: '), '…'),
      h(2, 'Mục tiêu'),
      p(),
      h(2, 'Nội dung thảo luận'),
      ul('', ''),
      h(2, 'Quyết định'),
      ul(''),
      h(2, 'Việc cần làm'),
      todo('… — người phụ trách — hạn', ''),
    ),
  })),
  docTemplate('project', 'Kế hoạch dự án', '🚀', 'work', 'Mục tiêu, phạm vi, mốc thời gian, rủi ro và đầu việc.', () => ({
    title: 'Dự án mới',
    doc: doc(
      h(2, 'Mục tiêu'),
      p('Dự án này giải quyết vấn đề gì, đo thành công bằng gì?'),
      h(2, 'Phạm vi'),
      table(['Trong phạm vi', 'Ngoài phạm vi'], [['', ''], ['', '']]),
      h(2, 'Mốc thời gian'),
      table(['Mốc', 'Ngày', 'Trạng thái'], [['Khởi động', '', 'Chưa bắt đầu'], ['Bản thử', '', ''], ['Hoàn thành', '', '']]),
      h(2, 'Rủi ro'),
      ul(''),
      h(2, 'Đầu việc'),
      todo('', ''),
    ),
  })),
  docTemplate('weekly', 'Kế hoạch tuần', '🗓️', 'work', 'Mục tiêu tuần và việc chính cho từng ngày.', () => ({
    title: `Tuần ${today()}`,
    doc: doc(
      h(2, 'Mục tiêu tuần'),
      todo('', '', ''),
      h(2, 'Từng ngày'),
      table(['Ngày', 'Việc chính', 'Ghi chú'], DAYS.map((d) => [d, '', ''])),
      h(2, 'Nhìn lại cuối tuần'),
      p(),
    ),
  })),
  docTemplate('todo', 'Danh sách việc cần làm', '✅', 'personal', 'Chia việc theo hôm nay, tuần này và để sau.', () => ({
    title: 'Việc cần làm',
    doc: doc(h(2, 'Hôm nay'), todo('', ''), h(2, 'Tuần này'), todo(''), h(2, 'Để sau'), todo('')),
  })),
  docTemplate('journal', 'Nhật ký hằng ngày', '📔', 'personal', 'Ba điều biết ơn, chuyện trong ngày và điều học được.', () => ({
    title: `Nhật ký ${today()}`,
    doc: doc(
      callout('☀️', `${weekday()}, ${today()} — tâm trạng: …`),
      h(2, 'Ba điều biết ơn'),
      { type: 'orderedList', attrs: { start: 1 }, content: [0, 1, 2].map(() => ({ type: 'listItem', content: [p()] })) },
      h(2, 'Hôm nay'),
      p(),
      h(2, 'Điều học được'),
      p(),
    ),
  })),
  docTemplate('trip', 'Lên kế hoạch chuyến đi', '🧳', 'personal', 'Lịch trình, chi phí và đồ cần mang.', () => ({
    title: 'Chuyến đi',
    doc: doc(
      h(2, 'Lịch trình'),
      table(['Ngày', 'Địa điểm', 'Hoạt động'], [['Ngày 1', '', ''], ['Ngày 2', '', ''], ['Ngày 3', '', '']]),
      h(2, 'Chi phí dự kiến'),
      table(['Khoản', 'Số tiền'], [['Đi lại', ''], ['Ở', ''], ['Ăn uống', '']]),
      h(2, 'Đồ cần mang'),
      todo('Giấy tờ tuỳ thân', 'Sạc điện thoại', ''),
    ),
  })),

  /* ---------- Sổ viết tay ---------- */
  {
    id: 'nb-cornell',
    title: 'Sổ ghi chép Cornell',
    desc: 'Cột ý chính, phần ghi chú và tóm tắt — 5 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'cornell' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Ghi chép Cornell', notebook: notebook('cornell', 5) }),
  },
  {
    id: 'nb-weekly',
    title: 'Sổ kế hoạch tuần',
    desc: 'Mỗi trang một tuần, đủ 7 ngày và ô ghi chú — 4 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'weekly' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Kế hoạch tuần', notebook: notebook('weekly', 4) }),
  },
  {
    id: 'nb-lined',
    title: 'Sổ kẻ ngang',
    desc: 'Giấy kẻ có lề như vở học sinh — 3 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'lined' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Sổ kẻ ngang', notebook: notebook('lined', 3) }),
  },
  {
    id: 'nb-grid',
    title: 'Sổ ô vuông',
    desc: 'Hợp cho toán, vẽ đồ thị, sơ đồ — 3 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'grid' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Sổ ô vuông', notebook: notebook('grid', 3) }),
  },
  {
    id: 'nb-dotted',
    title: 'Sổ chấm (bullet journal)',
    desc: 'Giấy chấm để tự kẻ lịch, bảng theo dõi thói quen — 3 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'dotted' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Bullet journal', notebook: notebook('dotted', 3) }),
  },
  {
    id: 'nb-sketch',
    title: 'Sổ phác thảo',
    desc: 'Giấy trơn để vẽ, phác ý tưởng — 3 trang.',
    icon: '',
    kind: 'notebook',
    category: 'handwriting',
    preview: { paper: 'blank' },
    create: (parentId) => createPage('notebook', parentId, { title: 'Sổ phác thảo', notebook: notebook('blank', 3) }),
  },

  /* ---------- Thư mục dựng sẵn ---------- */
  {
    id: 'folder-course',
    title: 'Thư mục môn học',
    desc: 'Một thư mục gồm ghi chú bài giảng, sổ viết tay Cornell và đề cương ôn thi.',
    icon: '📁',
    kind: 'folder',
    category: 'study',
    preview: { items: ['🎓 Ghi chú bài giảng', '📒 Sổ ghi chép Cornell', '🧠 Đề cương ôn thi'] },
    create: async (parentId) => {
      const id = await createPage('folder', parentId, { title: 'Môn học mới', icon: '📁' })
      for (const tid of ['lecture', 'nb-cornell', 'exam']) await TEMPLATES.find((x) => x.id === tid)!.create(id)
      return id
    },
  },
  {
    id: 'folder-project',
    title: 'Thư mục dự án',
    desc: 'Kế hoạch dự án, biên bản họp và danh sách việc cần làm trong một chỗ.',
    icon: '🗂️',
    kind: 'folder',
    category: 'work',
    preview: { items: ['🚀 Kế hoạch dự án', '📋 Biên bản cuộc họp', '✅ Việc cần làm'] },
    create: async (parentId) => {
      const id = await createPage('folder', parentId, { title: 'Dự án mới', icon: '🗂️' })
      for (const tid of ['project', 'meeting', 'todo']) await TEMPLATES.find((x) => x.id === tid)!.create(id)
      return id
    },
  },
]
