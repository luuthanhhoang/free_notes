import Dexie, { type Table } from 'dexie'
import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'

/* ---------- Kiểu dữ liệu ---------- */

export type InkTool = 'pen' | 'highlighter'
/** points: [x, y, pressure] theo đơn vị logic của trang */
export interface Stroke {
  id: string
  tool: InkTool
  color: string
  size: number
  points: number[][]
  /** true khi không có áp lực thật (chuột/ngón tay) → giả lập độ thanh đậm */
  sim?: boolean
}

export type Paper = 'blank' | 'lined' | 'grid' | 'dotted'

export interface Sheet {
  id: string
  width: number
  height: number
  strokes: Stroke[]
  paper?: Paper
  /** số trang PDF (bắt đầu từ 1) làm nền */
  pdfPage?: number
}

export interface NotebookData {
  paper: Paper
  sheets: Sheet[]
  pdfId?: string
}

export type PageKind = 'doc' | 'notebook'

/** Siêu dữ liệu nhẹ — sidebar chỉ đọc bảng này nên luôn nhanh */
export interface PageMeta {
  id: string
  parentId: string | null
  kind: PageKind
  title: string
  icon: string
  order: number
  createdAt: number
  updatedAt: number
  favorite: 0 | 1
  trashed: 0 | 1
}

/** Nội dung nặng tách bảng riêng */
export interface PageContent {
  id: string
  doc?: JSONContent
  notebook?: NotebookData
}

export interface FileRec {
  id: string
  name: string
  type: string
  blob: Blob
  createdAt: number
}

class MucDB extends Dexie {
  pages!: Table<PageMeta, string>
  contents!: Table<PageContent, string>
  files!: Table<FileRec, string>
  constructor() {
    super('muc-notes')
    this.version(1).stores({
      pages: 'id, parentId, updatedAt',
      contents: 'id',
      files: 'id',
    })
  }
}

export const db = new MucDB()

/* ---------- Hằng số ---------- */

export const A4 = { w: 794, h: 1123 }

export const newSheet = (paper?: Paper): Sheet => ({
  id: nanoid(10),
  width: A4.w,
  height: A4.h,
  strokes: [],
  paper,
})

export const newNotebook = (paper: Paper = 'lined'): NotebookData => ({
  paper,
  sheets: [newSheet()],
})

/* ---------- Thao tác ---------- */

export async function createPage(
  kind: PageKind,
  parentId: string | null = null,
  opts: { title?: string; icon?: string; doc?: JSONContent; notebook?: NotebookData } = {},
): Promise<string> {
  const id = nanoid(10)
  const now = Date.now()
  await db.transaction('rw', db.pages, db.contents, async () => {
    await db.pages.add({
      id,
      parentId,
      kind,
      title: opts.title ?? '',
      icon: opts.icon ?? '',
      order: now,
      createdAt: now,
      updatedAt: now,
      favorite: 0,
      trashed: 0,
    })
    await db.contents.add({
      id,
      doc: kind === 'doc' ? (opts.doc ?? { type: 'doc', content: [{ type: 'paragraph' }] }) : undefined,
      notebook: kind === 'notebook' ? (opts.notebook ?? newNotebook()) : undefined,
    })
  })
  return id
}

export function collectDescendants(id: string, all: PageMeta[]): string[] {
  const byParent = new Map<string, string[]>()
  for (const p of all) {
    if (!p.parentId) continue
    const arr = byParent.get(p.parentId) ?? []
    arr.push(p.id)
    byParent.set(p.parentId, arr)
  }
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    out.push(cur)
    for (const c of byParent.get(cur) ?? []) stack.push(c)
  }
  return out
}

export async function trashPage(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  await db.pages.bulkUpdate(ids.map((key) => ({ key, changes: { trashed: 1 as const } })))
}

export async function restorePage(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  const self = all.find((p) => p.id === id)
  const parent = self?.parentId ? all.find((p) => p.id === self.parentId) : null
  await db.transaction('rw', db.pages, async () => {
    await db.pages.bulkUpdate(ids.map((key) => ({ key, changes: { trashed: 0 as const } })))
    // Trang cha vẫn ở thùng rác → đưa trang này ra gốc
    if (parent && parent.trashed) await db.pages.update(id, { parentId: null })
  })
}

export async function deleteForever(id: string) {
  const all = await db.pages.toArray()
  const ids = collectDescendants(id, all)
  const contents = await db.contents.bulkGet(ids)
  const fileIds = contents.map((c) => c?.notebook?.pdfId).filter(Boolean) as string[]
  await db.transaction('rw', db.pages, db.contents, db.files, async () => {
    await db.pages.bulkDelete(ids)
    await db.contents.bulkDelete(ids)
    await db.files.bulkDelete(fileIds)
  })
}

export async function duplicatePage(id: string): Promise<string | null> {
  const meta = await db.pages.get(id)
  const content = await db.contents.get(id)
  if (!meta || !content) return null
  const notebook = content.notebook
    ? { ...content.notebook, sheets: content.notebook.sheets.map((s) => ({ ...s, id: nanoid(10) })) }
    : undefined
  return createPage(meta.kind, meta.parentId, {
    title: meta.title ? `${meta.title} (bản sao)` : '',
    icon: meta.icon,
    doc: content.doc,
    notebook,
  })
}

/* ---------- Sao lưu ---------- */

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(b)
  })

export async function exportBackup() {
  const [pages, contents, files] = await Promise.all([db.pages.toArray(), db.contents.toArray(), db.files.toArray()])
  const filesOut = await Promise.all(
    files.map(async (f) => ({ id: f.id, name: f.name, type: f.type, createdAt: f.createdAt, data: await blobToDataUrl(f.blob) })),
  )
  const blob = new Blob([JSON.stringify({ app: 'muc', version: 1, exportedAt: Date.now(), pages, contents, files: filesOut })], {
    type: 'application/json',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `muc-sao-luu-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function importBackup(file: File): Promise<number> {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'muc' || !Array.isArray(data.pages)) throw new Error('Tệp này không phải bản sao lưu của Mực.')
  const files: FileRec[] = await Promise.all(
    (data.files ?? []).map(async (f: { id: string; name: string; type: string; createdAt: number; data: string }) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      createdAt: f.createdAt,
      blob: await (await fetch(f.data)).blob(),
    })),
  )
  await db.transaction('rw', db.pages, db.contents, db.files, async () => {
    await db.pages.bulkPut(data.pages)
    await db.contents.bulkPut(data.contents ?? [])
    await db.files.bulkPut(files)
  })
  return data.pages.length
}
