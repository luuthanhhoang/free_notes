import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logEvent } from '@/lib/errorLog'

/* Máy chủ Supabase thiếu migration → tính năng nào không chạy, cần tệp nào.
 * Kiểm nhẹ khi đăng nhập (chỉ đọc, không ghi gì lên máy chủ) + bộ máy đồng bộ báo khi gặp lỗi tương ứng.
 * Không chặn app: dữ liệu vẫn lưu trên máy. Hiện trong Cài đặt → Đồng bộ & dữ liệu. */

export type GapId = 'items' | 'itemKinds' | 'pageUpdates' | 'yRev' | 'shareTree'

export const GAPS: Record<GapId, { file: string; feature: string }> = {
  items: { file: '20261210000000_items.sql', feature: 'đồng bộ việc cần làm, lịch, phiên tập trung' },
  itemKinds: {
    file: '20261212000000_recordings.sql … 20261220000000_goals.sql',
    feature: 'đồng bộ ghi âm, không gian, ghi nhanh, liên kết và mục tiêu (vẫn lưu trên máy này)',
  },
  pageUpdates: { file: '20261216000000_page_updates.sql', feature: 'gộp chỉnh sửa cùng lúc giữa các thiết bị (tạm thời bản sửa sau thắng)' },
  yRev: { file: '20261216000000_page_updates.sql', feature: 'đánh dấu nội dung đã gộp — máy khác phải dựng lại trang' },
  shareTree: { file: '20261219000000_share_tree.sql', feature: 'chia sẻ cả thư mục / cây trang' },
}

const gaps = new Set<GapId>()
const listeners = new Set<() => void>()
let snapshot: GapId[] = []

function emit() {
  snapshot = [...gaps]
  listeners.forEach((l) => l())
}

/** Bộ máy đồng bộ gặp lỗi do thiếu migration */
export function reportGap(id: GapId) {
  if (gaps.has(id)) return
  gaps.add(id)
  logEvent('sync', `Máy chủ chưa chạy migration ${GAPS[id].file} — ${GAPS[id].feature} sẽ không hoạt động`)
  emit()
}

function clearGap(id: GapId) {
  if (gaps.delete(id)) emit()
}

export const serverGaps = () => snapshot

export function useServerGaps(): GapId[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => snapshot,
  )
}

type PgErr = { code?: string; message?: string } | null

/** Bảng không có (PostgREST / Postgres) */
export const isMissingTable = (e: PgErr) => !!e && (e.code === 'PGRST205' || e.code === '42P01')
/** Cột không có */
export const isMissingColumn = (e: PgErr) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist/i.test(e.message ?? ''))
/** Hàm rpc không có */
export const isMissingFunction = (e: PgErr) => !!e && (e.code === 'PGRST202' || e.code === '42883')

let probing: Promise<void> | null = null

/** Thử nhẹ các migration có thể đọc mà không ghi. Lỗi mạng → bỏ qua (không kết luận). */
export function probeServer(sb: SupabaseClient): Promise<void> {
  probing ??= (async () => {
    const check = async (id: GapId, run: () => PromiseLike<{ error: PgErr }>, missing: (e: PgErr) => boolean) => {
      try {
        const { error } = await run()
        if (missing(error)) reportGap(id)
        else if (!error) clearGap(id)
      } catch {
        /* mạng — thử lại lần đăng nhập sau */
      }
    }
    await Promise.all([
      check('items', () => sb.from('items').select('id').limit(1), isMissingTable),
      check('pageUpdates', () => sb.from('page_updates').select('id').limit(1), isMissingTable),
      check('yRev', () => sb.from('page_contents').select('y_rev').limit(1), isMissingColumn),
      // id không tồn tại → hàm trả false; thiếu hàm → PGRST202
      check('shareTree', () => sb.rpc('is_shared_page', { page_id: '__muc_probe__' }), isMissingFunction),
    ])
  })().finally(() => (probing = null))
  return probing
}

/** Đổi tài khoản / đăng xuất: quên kết luận cũ */
export function resetServerGaps() {
  if (!gaps.size) return
  gaps.clear()
  emit()
}
