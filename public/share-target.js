/* Nhận dữ liệu chia sẻ từ app khác (manifest "share_target", POST /share-target).
 * Chạy trong service worker (nạp bằng workbox.importScripts trong vite.config.ts), TRƯỚC bộ định tuyến của Workbox.
 * Service worker không biết kho Dexie của tài khoản nào đang mở → cất tạm vào Cache Storage,
 * chuyển sang /?share=<mã>; app đọc, đưa vào Hộp thư rồi xoá (src/capture/share.ts). */

const SHARE_CACHE = 'muc-share'

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'POST') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname !== '/share-target') return
  event.respondWith(
    (async () => {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      try {
        const form = await req.formData()
        const cache = await caches.open(SHARE_CACHE)
        const files = form.getAll('files').filter((f) => f && typeof f === 'object' && f.size > 0)
        await Promise.all(
          files.map((f, i) =>
            cache.put(`/__share/${id}/file-${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } })),
          ),
        )
        const meta = { title: form.get('title') || '', text: form.get('text') || '', url: form.get('url') || '', files: files.length, at: Date.now() }
        // Ghi meta sau cùng: app chỉ nhận mục đã có meta (tệp đã cất đủ)
        await cache.put(`/__share/${id}/meta`, new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }))
      } catch (e) {
        return Response.redirect('/?open=capture', 303)
      }
      return Response.redirect(`/?share=${id}`, 303)
    })(),
  )
})
