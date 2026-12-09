/* Thay cho `import katex from 'katex'` bên trong @tiptap/extension-mathematics (xem vite.config.ts).
 * Gói đó chỉ dùng katex trong phần hiển thị, mà Mực đã thay bằng bản tự nạp katex khi cần
 * (src/editor/katex.ts) → trang không có công thức không phải tải ~76 KB katex. */
const stub = {
  render() {},
  renderToString: () => '',
}
export default stub
