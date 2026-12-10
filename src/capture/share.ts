import { addCapture, addImage } from './store'
import { fromShare } from './logic'

/* Nhận dữ liệu chia sẻ: service worker (public/share-target.js) cất vào Cache Storage, app đưa vào Hộp thư rồi xoá.
 * Đóng app giữa chừng thì lần mở sau quét lại mọi mục còn sót → không mất gì. */

const CACHE = 'muc-share'

/** Đưa mọi lượt chia sẻ còn trong Cache Storage vào Hộp thư; trả số mục đã thêm */
export async function importShares(direct?: { title?: string; text?: string; url?: string } | null): Promise<number> {
  let n = 0
  if (direct && (direct.title || direct.text || direct.url)) {
    const c = fromShare(direct)
    if (c) {
      await addCapture({ ...c, source: 'share' })
      n++
    }
  }
  if (typeof caches === 'undefined') return n
  let cache: Cache
  try {
    if (!(await caches.has(CACHE))) return n
    cache = await caches.open(CACHE)
  } catch {
    return n
  }
  const keys = await cache.keys()
  const ids = [...new Set(keys.map((k) => new URL(k.url).pathname.match(/^\/__share\/([^/]+)\/meta$/)?.[1]).filter(Boolean) as string[])]
  for (const id of ids) {
    const meta = (await (await cache.match(`/__share/${id}/meta`))?.json().catch(() => null)) as {
      title?: string
      text?: string
      url?: string
      files?: number
    } | null
    if (!meta) continue
    const base = fromShare(meta)
    let withFile = false
    for (let i = 0; i < (meta.files ?? 0); i++) {
      const res = await cache.match(`/__share/${id}/file-${i}`)
      const blob = await res?.blob()
      if (!blob?.type.startsWith('image/')) continue
      // Ảnh đầu tiên mang theo chữ/liên kết đi kèm
      await addImage(blob, { text: i === 0 ? base?.text : undefined, url: i === 0 ? base?.url : undefined, source: 'share' })
      withFile = true
      n++
    }
    if (!withFile && base) {
      await addCapture({ ...base, source: 'share' })
      n++
    }
    // Chỉ xoá sau khi đã ghi vào Dexie
    await Promise.all(keys.filter((k) => new URL(k.url).pathname.startsWith(`/__share/${id}/`)).map((k) => cache.delete(k)))
  }
  return n
}
