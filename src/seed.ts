import { createPage, db } from '@/db'
import { openPage } from '@/lib/app'

let started = false

/** Lần đầu mở: tạo trang hướng dẫn ngắn để người dùng thấy ngay cách dùng */
export async function seedIfFirstRun() {
  if (started) return
  started = true
  try {
    if (localStorage.getItem('fn:seeded')) return
    localStorage.setItem('fn:seeded', '1')
  } catch {
    return
  }
  if ((await db.pages.count()) > 0) return

  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const welcomeId = await createPage('doc', null, { title: 'Bắt đầu với Mực', icon: '👋' })
  const nbId = await createPage('notebook', welcomeId, { title: 'Sổ nháp', icon: '✏️' })

  const doc = {
    type: 'doc',
    content: [
      p('Mực gộp hai cách ghi chú vào một chỗ: gõ văn bản theo khối và viết tay trên giấy. Mọi thứ lưu ngay trên máy bạn, không cần tài khoản.'),
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Gõ “/” để chèn bất cứ thứ gì' }] },
      {
        type: 'taskList',
        content: [
          ['Gõ / rồi chọn Khung vẽ tay để vẽ sơ đồ ngay giữa trang', false],
          ['Bôi đen chữ để in đậm, tô sáng hoặc gắn liên kết', false],
          ['Nhấn ⌘K (hoặc Ctrl K) để tìm trang theo tên lẫn nội dung — gõ không dấu cũng được', false],
          ['Kéo thả trang ở thanh bên để sắp xếp hoặc lồng vào nhau', false],
        ].map(([t, c]) => ({ type: 'taskItem', attrs: { checked: c }, content: [p(t as string)] })),
      },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Viết tay như trên giấy' }] },
      p('Mở sổ bên dưới. Dùng Apple Pencil hoặc S Pen để có nét thanh đậm theo lực nhấn; ngón tay dùng để cuộn. Phím tắt: P bút mực, H bút dạ quang, E tẩy.'),
      { type: 'pageLink', attrs: { pageId: nbId } },
      {
        type: 'callout',
        attrs: { emoji: '💾' },
        content: [p('Ghi chú chỉ nằm trên trình duyệt này. Vào Cài đặt & sao lưu để tải bản sao lưu về máy định kỳ.')],
      },
      { type: 'inkBlock', attrs: { strokes: [], height: 260 } },
      { type: 'paragraph' },
    ],
  }
  await db.contents.update(welcomeId, { doc })
  if (!location.hash || location.hash === '#/' || location.hash === '#') openPage(welcomeId)
}
