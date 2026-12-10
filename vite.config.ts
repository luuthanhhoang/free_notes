import path from 'node:path'
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Gợi ý tải sớm cho lần mở đầu (docs/hieu-nang.md):
 *  client Supabase là gói lười; ai còn phiên đăng nhập (hoặc vừa bấm liên kết đăng nhập) thì app phải chờ nó
 *    trước khi vẽ → modulepreload song song với gói chính. Khách không tải sớm, để băng thông cho gói chính. */
function startupHints(): Plugin {
  return {
    name: 'muc-startup-hints',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const tags: HtmlTagDescriptor[] = []
        let supabaseChunk = ''
        for (const f of Object.values(ctx.bundle ?? {})) {
          if (f.type === 'chunk' && f.facadeModuleId?.endsWith('/supabaseClient.ts')) supabaseChunk = f.fileName
        }
        if (supabaseChunk)
          tags.push({
            tag: 'script',
            children: `try{var s=/[?&](code|error)=/.test(location.search)||/(access_token|error|type)=/.test(location.hash);for(var i=0;!s&&i<localStorage.length;i++)s=/^sb-.+-auth-token$/.test(localStorage.key(i)||'');if(s){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href='/${supabaseChunk}';document.head.appendChild(l)}}catch(e){}`,
            injectTo: 'head',
          })
        return tags
      },
    },
  }
}

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    startupHints(),
    // Chạy ngoại tuyến: lưu sẵn vỏ ứng dụng + các gói lười tải (kể cả worker pdf.js)
    VitePWA({
      // prompt: có bản mới thì hỏi "Tải lại" (src/pwa/setup.ts) thay vì đổi ngầm lúc đang ghi
      registerType: 'prompt',
      injectRegister: false, // tự đăng ký trong src/pwa/setup.ts
      manifest: false, // dùng public/manifest.webmanifest
      workbox: {
        // Ảnh khởi động iOS (public/splash, ~0,9 MB) không lưu sẵn: iOS chỉ tải đúng một ảnh hợp máy
        globPatterns: ['**/*.{js,mjs,css,html,svg,woff2,webmanifest}', 'icons/*.png', 'apple-touch-icon.png', 'favicon-32.png'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Nhận chia sẻ từ app khác (POST /share-target) — chạy trước bộ định tuyến của Workbox
        importScripts: ['/share-target.js'],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'fonts', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname, './src') },
      // katex của @tiptap/extension-mathematics → bản rỗng; Mực tự tải katex khi cần (src/editor/katex.ts)
      { find: /^katex$/, replacement: path.resolve(import.meta.dirname, './src/editor/katex-stub.ts') },
    ],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
})
