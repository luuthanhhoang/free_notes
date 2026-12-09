import type { JSONContent } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { db, type PageMeta } from '@/db'
import { pageTitle } from '@/lib/app'
import { buildExtensions, markdownTitles } from './extensions'

/* Nhập / xuất Markdown — chạy hoàn toàn trên máy, không cần trình soạn đang mở */

let manager: MarkdownManager | null = null
function md() {
  if (!manager) manager = new MarkdownManager({ extensions: buildExtensions(false) })
  return manager
}

function collectPageIds(node: JSONContent, out: Set<string>) {
  if ((node.type === 'pageLink' || node.type === 'pageMention') && node.attrs?.pageId) out.add(node.attrs.pageId)
  for (const c of node.content ?? []) collectPageIds(c, out)
  return out
}

export async function docToMarkdown(doc: JSONContent, title?: string): Promise<string> {
  // Hàm ghi chạy đồng bộ → lấy sẵn tên các trang được liên kết
  const ids = [...collectPageIds(doc, new Set())]
  const metas = await db.pages.bulkGet(ids)
  metas.forEach((m, i) => m && markdownTitles.set(ids[i], pageTitle(m)))
  const body = md().serialize(doc).trim()
  return (title ? `# ${title}\n\n` : '') + body + '\n'
}

export function markdownToDoc(text: string): Promise<JSONContent> {
  return Promise.resolve(md().parse(text.replace(/\r\n?/g, '\n')))
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Trang'

export async function exportMarkdown(meta: PageMeta) {
  const c = await db.contents.get(meta.id)
  const text = await docToMarkdown(c?.doc ?? { type: 'doc', content: [] }, meta.title || undefined)
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${safeName(pageTitle(meta))}.md`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Tệp .md → trang văn bản mới; dòng "# Tiêu đề" đầu tiên thành tên trang */
export async function importMarkdownFile(file: File, parentId: string | null = null): Promise<string> {
  let text = (await file.text()).replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  let title = file.name.replace(/\.(md|markdown|txt)$/i, '')
  const m = /^\s*#\s+(.+)\n/.exec(text)
  if (m) {
    title = m[1].trim()
    text = text.slice(m[0].length)
  }
  const doc = await markdownToDoc(text)
  if (!doc.content?.length) doc.content = [{ type: 'paragraph' }]
  return createDoc(title, doc, parentId)
}

async function createDoc(title: string, doc: JSONContent, parentId: string | null) {
  const { createPage } = await import('@/db')
  return createPage('doc', parentId, { title, doc })
}
