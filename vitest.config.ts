import path from 'node:path'
import { defineConfig } from 'vitest/config'

// Cấu hình test riêng: không cần plugin React/Tailwind/PWA, chỉ cần bí danh đường dẫn
export default defineConfig({
  // Không đọc .env.local: test không bao giờ chạm máy chủ Supabase thật
  envDir: path.resolve(import.meta.dirname, './src/test'),
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname, './src') },
      { find: /^katex$/, replacement: path.resolve(import.meta.dirname, './src/editor/katex-stub.ts') },
    ],
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts'],
    restoreMocks: true,
  },
})
