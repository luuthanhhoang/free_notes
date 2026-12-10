import { db, notebookFileIds } from '@/db'
import { deleteRemoteFiles, listRemoteFiles } from '@/sync/engine'

/* Dọn tệp không còn trang nào dùng (PDF, ảnh, ghi âm): giữ lại tệp mà sổ, bản lịch sử
 * hoặc việc xoá đang chờ đồng bộ còn tham chiếu, và tệp mới tạo trong 1 giờ qua. */

const GRACE = 60 * 60_000

export interface OrphanScan {
  local: { id: string; size: number }[]
  remote: { id: string; size: number }[]
  /** false = chưa đăng nhập hoặc còn thay đổi chờ đồng bộ → chỉ dọn trên máy */
  remoteChecked: boolean
}

async function referenced() {
  const ids = new Set<string>()
  await db.contents.each((c) => notebookFileIds(c.notebook).forEach((f) => ids.add(f)))
  await db.versions.each((v) => notebookFileIds(v.notebook).forEach((f) => ids.add(f)))
  // Trang xoá vĩnh viễn chưa đẩy lên: máy chủ sẽ tự xoá các tệp này
  await db.pages.each((p) => p.fileIds?.forEach((f) => ids.add(f)))
  // Bản ghi âm (kể cả đang ở "Đã xoá gần đây")
  await db.items.where('kind').equals('memo').each((it) => !it.deleted && typeof it.data.fileId === 'string' && ids.add(it.data.fileId))
  // Ảnh ghi nhanh còn trong Hộp thư
  await db.items.where('kind').equals('capture').each((it) => !it.deleted && typeof it.data.fileId === 'string' && ids.add(it.data.fileId))
  return ids
}

export async function scanOrphans(): Promise<OrphanScan> {
  const used = await referenced()
  const cutoff = Date.now() - GRACE
  const local: OrphanScan['local'] = []
  await db.files.each((f) => {
    if (!used.has(f.id) && f.createdAt < cutoff) local.push({ id: f.id, size: f.size ?? f.blob?.size ?? 0 })
  })
  const pending =
    (await db.pages.where('dirty').equals(1).count()) + (await db.contents.where('dirty').equals(1).count())
  let remote: OrphanScan['remote'] = []
  let remoteChecked = false
  if (!pending) {
    const list = await listRemoteFiles().catch(() => null)
    if (list) {
      remoteChecked = true
      const localIds = new Set(local.map((f) => f.id))
      remote = list.filter((f) => !used.has(f.id) && f.createdAt < cutoff && !localIds.has(f.id))
      // tệp có ở cả hai nơi → xoá cả hai, đếm dung lượng một lần
      for (const f of list) if (localIds.has(f.id) && !used.has(f.id)) remote.push({ id: f.id, size: 0 })
    }
  }
  return { local, remote, remoteChecked }
}

export async function deleteOrphans(scan: OrphanScan) {
  if (scan.remote.length) await deleteRemoteFiles(scan.remote.map((f) => f.id))
  // Xoá bản trên máy (xoá không kích hoạt đánh dấu chờ đồng bộ)
  await db.files.bulkDelete(scan.local.map((f) => f.id))
}

export const orphanBytes = (s: OrphanScan) => [...s.local, ...s.remote].reduce((n, f) => n + f.size, 0)
export const orphanCount = (s: OrphanScan) => new Set([...s.local, ...s.remote].map((f) => f.id)).size
