import { GUEST_DB, createPage, currentDbName, db } from '@/db'
import { validDoc } from '@/editor/validate'
import { openPage } from '@/lib/app'
import { SEED_NOTEBOOK, SEED_TITLE, seedKey, welcomeKey } from '@/components/welcome'

const started = new Set<string>()

/** Lần đầu mở: tạo trang hướng dẫn ngắn để người dùng thấy ngay cách dùng */
export async function seedIfFirstRun() {
  const name = currentDbName
  if (started.has(name)) return
  started.add(name)
  const key = `fn:seeded:${name}`
  try {
    if (localStorage.getItem(key) || (name === GUEST_DB && localStorage.getItem('fn:seeded'))) return
    localStorage.setItem(key, '1')
  } catch {
    return
  }
  if ((await db.pages.count()) > 0) return
  const guest = name === GUEST_DB

  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const welcomeId = await createPage('doc', null, { title: SEED_TITLE, icon: '👋' })
  const nbId = await createPage('notebook', welcomeId, { title: SEED_NOTEBOOK, icon: '✏️' })
  // Kho mới chắc chắn → bật thẻ chào ở trang chủ; nhớ id trang tạo sẵn để không tính là "trang của người dùng"
  try {
    localStorage.setItem(seedKey(name), JSON.stringify([welcomeId, nbId]))
    localStorage.setItem(welcomeKey(name), JSON.stringify({ started: Date.now() }))
  } catch {
    /* bộ nhớ riêng tư: thẻ chào vẫn tự nhận kho mới theo tên trang */
  }

  const doc = {
    type: 'doc',
    content: [
      p(
        guest
          ? 'Mực gộp hai cách ghi chú vào một chỗ: gõ văn bản theo khối và viết tay trên giấy. Mọi thứ lưu ngay trên máy bạn, không cần tài khoản.'
          : 'Mực gộp hai cách ghi chú vào một chỗ: gõ văn bản theo khối và viết tay trên giấy. Ghi chú tự đồng bộ trên mọi thiết bị bạn đăng nhập.',
      ),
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
        attrs: { emoji: guest ? '💾' : '🔗' },
        content: [
          p(
            guest
              ? 'Ghi chú chỉ nằm trên trình duyệt này. Tạo tài khoản miễn phí (góc trên bên trái) để đồng bộ và không lo mất dữ liệu.'
              : 'Muốn gửi trang cho bạn bè? Bấm Chia sẻ ở góc trên bên phải để tạo đường dẫn công khai, chỉ xem.',
          ),
        ],
      },
      { type: 'inkBlock', attrs: { strokes: [], height: 260 } },
      { type: 'paragraph' },
    ],
  }
  await db.contents.update(welcomeId, { doc: await validDoc(doc, { pageId: welcomeId }) })
  if (location.pathname === '/') openPage(welcomeId)
}
