import type { Schema } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'
import { logEvent, noticeRepair } from '@/lib/errorLog'
import type { RepairResult } from './repair'

/* Cửa kiểm lược đồ chung cho mọi đường ghi nội dung trang văn bản (tạo trang, trình nhập, mẫu, bộ thẻ,
 * khôi phục phiên bản, sao lưu, JSON từ máy chủ, chuyển JSON → Y.Doc).
 * Nhẹ: lược đồ + bộ sửa nạp chậm, không kéo trình soạn vào gói chính. */

type RepairMod = typeof import('./repair')
let loaded: Promise<{ schema: Schema; mod: RepairMod }> | null = null
let ready: { schema: Schema; mod: RepairMod } | null = null

function load() {
  loaded ??= Promise.all([import('@tiptap/core'), import('./extensions'), import('./repair')]).then(([core, ext, mod]) => {
    ready = { schema: core.getSchema(ext.buildExtensions(false)), mod }
    return ready
  })
  return loaded
}

/** Lược đồ trình soạn (không có Collaboration / Placeholder — chúng không đổi lược đồ) */
export const docSchema = (): Promise<Schema> => load().then((r) => r.schema)

export interface ValidateCtx {
  /** id trang để ghi nhật ký */
  pageId?: string
  /** “khi nhập”, “khi đồng bộ”… — dùng trong thông báo; mặc định “khi lưu” */
  where?: string
  /** false: chỉ ghi nhật ký, không hiện thông báo (bên gọi tự báo, vd trình nhập gộp số liệu) */
  notify?: boolean
}

/** Ghi nhật ký + thông báo nhẹ về một lần sửa (không làm gì nếu không có gì phải sửa) */
export function reportRepair(fixes: string[], ctx: ValidateCtx = {}) {
  if (!fixes.length) return
  const where = ctx.where ?? 'khi lưu'
  logEvent('repair', `Đã sửa ${fixes.length} chỗ không hợp lệ ${where}`, { page: ctx.pageId, detail: summarize(fixes) })
  if (ctx.notify !== false) noticeRepair(fixes.length, where)
}

/** Gộp mô tả trùng: “Đổi hardBreak… ×12” */
export function summarize(fixes: string[]): string {
  const counts = new Map<string, number>()
  for (const f of fixes) counts.set(f, (counts.get(f) ?? 0) + 1)
  return [...counts].map(([f, n]) => (n > 1 ? `${f} ×${n}` : f)).join('; ')
}

/** Sửa JSON cho khớp lược đồ (đồng bộ, khi lược đồ đã nạp — dùng trong tầng Yjs) */
export function repairWith(schema: Schema, json: unknown, ctx?: ValidateCtx | false): RepairResult {
  if (!ready) throw new Error('Lược đồ chưa nạp — gọi docSchema() trước')
  const r = ready.mod.repairDoc(schema, json)
  if (ctx !== false) reportRepair(r.fixes, ctx)
  return r
}

/** Bảo đảm JSON trang hợp lệ trước khi ghi vào kho. Trả JSON (đã sửa nếu cần) và số chỗ đã sửa. */
export async function ensureValidDoc(json: JSONContent | null | undefined, ctx: ValidateCtx = {}): Promise<{ doc: JSONContent; fixed: number; fixes: string[] }> {
  const { schema, mod } = await load()
  const r = mod.repairDoc(schema, json)
  reportRepair(r.fixes, ctx)
  return { doc: r.doc, fixed: r.fixes.length, fixes: r.fixes }
}

/** Chỉ lấy JSON đã sửa */
export const validDoc = async (json: JSONContent | null | undefined, ctx?: ValidateCtx) => (await ensureValidDoc(json, ctx)).doc
