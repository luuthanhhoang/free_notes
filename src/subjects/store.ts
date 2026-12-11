import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { createPage, db } from '@/db'
import { putItem, useItems } from '@/lib/planner'
import { navigate, usePages } from '@/lib/app'
import { liveSubjects, resolver, SUBJECT_COLORS, subjectIdFor, type Resolver, type Subject } from './model'

/* Đọc/ghi môn học. Dấu "môn" của thư mục nằm trong bảng items (kind 'subject'), đồng bộ như việc/lịch. */

const toSubject = (r: { id: string; data: Record<string, unknown> }) => ({ ...(r.data as object), id: r.id }) as Subject

/** Mọi môn còn hiệu lực (thư mục chưa bị xoá), sắp theo tên thư mục */
export function useSubjects(): Subject[] | undefined {
  const pages = usePages()
  const raw = useLiveQuery(async () => (await db.items.where('kind').equals('subject').toArray()).filter((r) => !r.deleted).map(toSubject), [])
  return useMemo(() => {
    if (!raw || !pages) return undefined
    const title = new Map(pages.map((p) => [p.id, p.title]))
    return liveSubjects(raw, pages).sort((a, b) => (title.get(a.folderId) ?? '').localeCompare(title.get(b.folderId) ?? '', 'vi'))
  }, [raw, pages])
}

/** Bộ tra "thứ này thuộc môn nào" cho các trang khác (Lịch, Việc, Tập trung, Ghi âm) */
export function useSubjectResolver(): Resolver | null {
  const subjects = useSubjects()
  const pages = usePages()
  const tasks = useItems('task')
  const events = useItems('event')
  return useMemo(() => (subjects && pages ? resolver(subjects, pages, tasks ?? [], events ?? []) : null), [subjects, pages, tasks, events])
}

export const goSubject = (folderId: string) => navigate(`/subject/${folderId}`)

async function nextColor() {
  const used = new Set((await db.items.where('kind').equals('subject').toArray()).filter((r) => !r.deleted).map((r) => r.data.color as string))
  return SUBJECT_COLORS.find((c) => !used.has(c)) ?? SUBJECT_COLORS[used.size % SUBJECT_COLORS.length]
}

/** Biến một thư mục có sẵn thành môn (một chạm). Tạo kèm danh sách việc cùng tên, cùng màu. */
export async function markSubject(folderId: string, extra: Partial<Omit<Subject, 'id' | 'folderId'>> = {}): Promise<string> {
  const id = subjectIdFor(folderId)
  const existing = await db.items.get(id)
  if (existing && !existing.deleted && !Object.keys(extra).length) return id // đã là môn
  // bỏ đánh dấu rồi đánh dấu lại → giữ màu, mã môn, danh sách việc cũ
  const prev = existing ? (existing.data as Partial<Subject>) : {}
  const folder = await db.pages.get(folderId)
  if (folder && folder.kind !== 'folder') throw new Error('Chỉ thư mục mới thành không gian được.')
  const color = extra.color ?? prev.color ?? (await nextColor())
  let listId = extra.listId ?? prev.listId ?? null
  // Danh sách việc cũ của môn (lần đánh dấu trước) còn sống thì dùng lại
  if (listId) {
    const l = await db.items.get(listId)
    if (!l || l.deleted) listId = null
  }
  if (!listId) {
    const lists = (await db.items.where('kind').equals('tasklist').toArray()).filter((r) => !r.deleted)
    const name = folder?.title?.trim() || 'Không gian'
    const same = lists.find((l) => (l.data.name as string)?.trim().toLowerCase() === name.toLowerCase())
    listId = same?.id ?? (await putItem('tasklist', { name, color, order: Date.now() }))
  }
  await db.items.put({
    id,
    kind: 'subject',
    deleted: 0,
    data: { folderId, color, code: '', teacher: '', room: '', createdAt: Date.now(), ...prev, ...extra, listId },
  })
  return id
}

/** Tạo môn mới: thư mục mới + dấu môn */
export async function createSubject(name: string, extra: Partial<Omit<Subject, 'id' | 'folderId'>> = {}): Promise<string> {
  const folderId = await createPage('folder', null, { title: name.trim() })
  await markSubject(folderId, extra)
  return folderId
}

export async function patchSubject(s: Subject, patch: Partial<Omit<Subject, 'id' | 'folderId'>>) {
  const cur = await db.items.get(s.id)
  if (!cur || cur.deleted) return
  await db.items.update(s.id, { data: { ...cur.data, ...patch } })
  // Màu môn = màu danh sách việc của môn
  if (patch.color && s.listId) {
    const l = await db.items.get(s.listId)
    if (l && !l.deleted) await db.items.update(s.listId, { data: { ...l.data, color: patch.color } })
  }
}

/** Bỏ đánh dấu môn: thư mục, trang, việc… vẫn giữ nguyên */
export async function unmarkSubject(s: Subject) {
  await db.items.update(s.id, { deleted: 1, data: { folderId: s.folderId, listId: s.listId ?? null, color: s.color } })
}

/** Đổi tên môn = đổi tên thư mục; danh sách việc của môn đổi theo */
export async function renameSubject(s: Subject, name: string) {
  const title = name.trim()
  const folder = await db.pages.get(s.folderId)
  if (!folder || folder.title === title) return
  await db.pages.update(s.folderId, { title, updatedAt: Date.now() })
  if (s.listId && title) {
    const l = await db.items.get(s.listId)
    if (l && !l.deleted && (l.data.name === folder.title || !l.data.name)) await db.items.update(s.listId, { data: { ...l.data, name: title } })
  }
}
