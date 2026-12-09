import type katexType from 'katex'

/* KaTeX chỉ được tải khi trang thực sự có công thức (hoặc khi mở hộp sửa công thức).
 * Đường dẫn 'katex/dist/katex.mjs' cố ý khác 'katex' để không bị thay bằng bản rỗng. */
type Katex = typeof katexType
let promise: Promise<Katex> | null = null
let loaded: Katex | null = null

export function loadKatex(): Promise<Katex> {
  if (!promise) {
    promise = Promise.all([
      import('katex/dist/katex.mjs') as Promise<{ default: Katex }>,
      import('katex/dist/katex.min.css'),
    ]).then(([m]) => (loaded = m.default))
    promise.catch(() => (promise = null))
  }
  return promise
}

export const katexReady = () => loaded
