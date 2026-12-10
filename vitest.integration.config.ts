import path from 'node:path'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

/* Test tích hợp với Supabase chạy trên máy (npx supabase start).
 * Đọc VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY từ .env.local, nhưng CHỈ chấp nhận máy chủ cục bộ. */
const env = loadEnv('development', import.meta.dirname, 'VITE_')
const url = process.env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321'
const key = process.env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? ''
const host = new URL(url).hostname
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
  throw new Error(`Test tích hợp chỉ chạy với Supabase cục bộ, không chạy với ${host}`)
}

export default defineConfig({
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
    include: ['src/**/*.integration.ts'],
    env: { MUC_IT_SUPABASE_URL: url, MUC_IT_SUPABASE_KEY: key },
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
})
