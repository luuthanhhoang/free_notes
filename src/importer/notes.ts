import type { JSONContent } from '@tiptap/react'
import { strFromU8 } from 'fflate'
import { MEDIA, audioNode, isAudio, isImage, mention, para, tableNode, newId, type ImportPlan, type PlanMedia, type PlanPage } from './model'

/* Notion (xuất “Markdown & CSV”) và thư mục Markdown / Obsidian → cây trang của Mực.
 *  - Notion: “Tên <hash32>.md” là trang, thư mục “Tên <hash32>/” chứa trang con và ảnh; “Tên <hash32>.csv” là database
 *    → trang có bảng, các dòng (trang .md trong thư mục cùng tên) thành trang con.
 *  - Obsidian: thư mục → thư mục của Mực; [[liên kết]] / ![[nhúng]] → nhắc trang / ảnh; bỏ front matter.
 *  Liên kết giữa các trang thành “nhắc trang” (pageMention) vì mọi trang được cấp id trước khi ghi. */

export interface InFile {
  /** đường dẫn tương đối, phân tách bằng “/” */
  path: string
  data: Uint8Array
}

export type MdToDoc = (md: string) => Promise<JSONContent>

export interface PlanOpts {
  mdToDoc: MdToDoc
  /** tên trang gốc khi có nhiều mục ở gốc */
  title: string
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/* ---------- Đường dẫn ---------- */

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const stripExt = (p: string) => p.replace(/\.[^./]+$/, '')
/** macOS ghi tên tệp dạng NFD (chữ + dấu rời), liên kết thường là NFC → so khớp theo NFC */
const nfc = (files: InFile[]) => files.map((f) => ({ ...f, path: f.path.normalize('NFC') }))
const isMd = (p: string) => /\.(md|markdown)$/i.test(p)
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Ghép đường dẫn tương đối (có ./ và ../) vào thư mục */
export function resolvePath(dir: string, rel: string): string {
  const parts = (rel.startsWith('/') ? [] : dir.split('/')).filter(Boolean)
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

/** Bỏ thư mục bọc chung (vd. tên kho Obsidian, “Export-…” của Notion), trả về tên của nó */
function stripCommonRoot(files: InFile[]): { files: InFile[]; root: string } {
  const first = files[0]?.path.split('/')[0]
  if (!first || files.some((f) => !f.path.startsWith(first + '/'))) return { files, root: '' }
  return { files: files.map((f) => ({ ...f, path: f.path.slice(first.length + 1) })), root: first }
}

const yieldUI = () => new Promise<void>((r) => setTimeout(r, 0))
const abortIf = (s?: AbortSignal) => {
  if (s?.aborted) throw new DOMException('Đã huỷ', 'AbortError')
}
const byName = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' })

/* ---------- Viết lại liên kết trước khi đọc Markdown ---------- */

const PAGE_URL = 'https://muc.invalid/p/'
const FILE_URL = 'https://muc.invalid/m/'

export interface LinkTarget {
  page?: string
  media?: string
}

/** Đổi liên kết/ảnh/wikilink thành địa chỉ giữ chỗ (bỏ qua trong khối mã) */
export function rewriteLinks(md: string, resolve: (href: string, wiki: boolean) => LinkTarget | null): string {
  const parts = md.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/)
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      // ![[ảnh.png|300]] · [[Trang#mục|tên hiện]]
      .replace(/(!?)\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g, (whole, bang: string, target: string, alias?: string) => {
        const clean = target.replace(/[#^].*$/, '').trim().normalize('NFC')
        const t = resolve(clean, true)
        const label = (bang ? '' : alias?.trim()) || baseOf(clean) || target
        if (t?.media) return `![${escapeLabel(label)}](${FILE_URL}${encodeURIComponent(t.media)})`
        if (t?.page) return `[${escapeLabel(alias?.trim() || baseOf(clean))}](${PAGE_URL}${t.page})`
        return bang ? whole : alias?.trim() || target
      })
      // [chữ](đường dẫn) · ![](ảnh)
      .replace(/(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*(<[^>]+>|[^)\s]+)(\s+"[^"]*")?\s*\)/g, (whole, bang: string, label: string, hrefRaw: string) => {
        const href = hrefRaw.replace(/^<|>$/g, '')
        if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return whole
        const t = resolve(safeDecode(href.split('#')[0]).normalize('NFC'), false)
        if (t?.media) return `${bang || (isImage(t.media) || isAudio(t.media) ? '!' : '')}[${label}](${FILE_URL}${encodeURIComponent(t.media)})`
        if (t?.page && !bang) return `[${label}](${PAGE_URL}${t.page})`
        return bang ? '' : label
      })
  }
  return parts.join('')
}
const escapeLabel = (s: string) => s.replace(/[[\]]/g, '')

/** Sau khi đọc Markdown: địa chỉ giữ chỗ → nhắc trang / ảnh / âm thanh; ảnh nằm trong đoạn được tách ra thành khối */
export function finishDoc(doc: JSONContent): JSONContent {
  const inline = (nodes: JSONContent[]): JSONContent[] => {
    const out: JSONContent[] = []
    // chữ có nhiều định dạng bị tách thành nhiều nút cùng một liên kết → gộp thành một nhắc trang
    let open: JSONContent | null = null
    for (const n of nodes) {
      const href = n.type === 'text' ? (n.marks?.find((m) => m.type === 'link')?.attrs?.href as string | undefined) : undefined
      if (href?.startsWith(PAGE_URL)) {
        const id = href.slice(PAGE_URL.length)
        if (open?.attrs?.pageId === id) open.attrs.label += n.text ?? ''
        else out.push((open = mention(id, n.text ?? '')))
        continue
      }
      open = null
      // liên kết tới tệp không phải ảnh (PDF…) → giữ chữ, bỏ liên kết
      out.push(href?.startsWith(FILE_URL) ? { ...n, marks: n.marks?.filter((m) => m.type !== 'link') } : n)
    }
    for (const n of out) if (n.type === 'pageMention') n.attrs!.label = String(n.attrs!.label).trim()
    return out
  }
  const media = (n: JSONContent): JSONContent => {
    const src = String(n.attrs?.src ?? '')
    if (!src.startsWith(FILE_URL)) return n
    const key = safeDecode(src.slice(FILE_URL.length))
    if (isAudio(key)) return audioNode(key)
    return { type: 'image', attrs: { ...n.attrs, src: MEDIA + key, alt: n.attrs?.alt || null } }
  }
  const isBlockMedia = (n: JSONContent) => n.type === 'image' || n.type === 'audioBlock'
  const walk = (n: JSONContent): JSONContent[] => {
    if (n.type === 'image') return [media(n)]
    if (!n.content) return [n]
    const kids = n.content.flatMap(walk)
    const hasText = kids.some((k) => k.type === 'text')
    if (n.type !== 'doc' && (hasText || n.type === 'paragraph' || n.type === 'heading')) {
      // khối chứa chữ: tách ảnh ra khỏi đoạn
      const fixed = inline(kids)
      if (!fixed.some(isBlockMedia)) return [{ ...n, content: fixed }]
      if (n.type !== 'paragraph') return [{ ...n, content: fixed.filter((k) => !isBlockMedia(k)) }, ...fixed.filter(isBlockMedia)]
      const out: JSONContent[] = []
      let run: JSONContent[] = []
      const push = () => {
        while (run[0]?.type === 'hardBreak') run.shift()
        while (run.length && run[run.length - 1].type === 'hardBreak') run.pop()
        if (run.some((k) => k.type !== 'text' || k.text?.trim())) out.push({ ...n, content: run })
        run = []
      }
      for (const k of fixed) {
        if (isBlockMedia(k)) {
          push()
          out.push(k)
        } else run.push(k)
      }
      push()
      return out
    }
    return [{ ...n, content: kids }]
  }
  const [out] = walk(doc)
  if (!out.content?.length) out.content = [para()]
  return out
}

/* ---------- CSV ---------- */

export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) {
      if (ch === '"' && s[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') row.push(cur), (cur = '')
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += ch
  }
  if (cur || row.length) row.push(cur), rows.push(row)
  return rows.filter((r) => r.some((c) => c.trim()))
}

/* ---------- Đọc Markdown một trang ---------- */

/** Bỏ front matter YAML; trả về tiêu đề nếu có `title:` */
export function stripFrontMatter(md: string): { body: string; title?: string; tags: string[] } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(md)
  if (!m) return { body: md, tags: [] }
  const yaml = m[1]
  const title = /^title:\s*["']?(.+?)["']?\s*$/m.exec(yaml)?.[1]
  const inlineTags = /^tags:\s*\[([^\]]*)\]/m.exec(yaml)?.[1]
  const listTags = /^tags:\s*\n((?:\s*-\s*.+\n?)+)/m.exec(yaml)?.[1]
  const tags = (inlineTags ? inlineTags.split(',') : (listTags ?? '').split('\n').map((l) => l.replace(/^\s*-\s*/, '')))
    .map((t) => t.trim().replace(/^["'#]|["']$/g, ''))
    .filter(Boolean)
  return { body: md.slice(m[0].length), title, tags }
}

/** “# Tiêu đề” ở dòng đầu → tên trang */
function takeHeading(md: string): { body: string; heading?: string } {
  const m = /^\s*#\s+(.+?)\s*#*\s*(?:\n|$)/.exec(md)
  return m ? { body: md.slice(m[0].length), heading: m[1].trim() } : { body: md }
}

/* ---------- Notion ---------- */

const NOTION_HASH = /\s+[0-9a-f]{32}$/i
const notionTitle = (name: string) => stripExt(name).replace(NOTION_HASH, '').trim() || 'Không tên'

export function looksLikeNotion(files: InFile[]): boolean {
  return files.some((f) => NOTION_HASH.test(stripExt(baseOf(f.path))))
}

export async function planNotion(input: InFile[], opts: PlanOpts): Promise<ImportPlan> {
  const warnings: string[] = []
  if (input.some((f) => /\.html?$/i.test(f.path)) && !input.some((f) => isMd(f.path)))
    throw new Error('Đây là bản xuất HTML. Trong Notion hãy chọn Export → “Markdown & CSV”.')
  const { files } = stripCommonRoot(nfc(input).filter((f) => !baseOf(f.path).startsWith('.')))
  const byPath = new Map(files.map((f) => [f.path, f]))
  const pages: PlanPage[] = []
  const pageByStem = new Map<string, PlanPage>()
  const folderByDir = new Map<string, PlanPage>()

  // database: ưu tiên “_all.csv” (có mọi dòng) nếu có cả hai
  const csvs = files.filter((f) => /\.csv$/i.test(f.path))
  const dbStems = new Map<string, InFile>()
  for (const f of csvs) {
    const stem = stripExt(f.path).replace(/_all$/, '')
    if (!dbStems.has(stem) || /_all\.csv$/i.test(f.path)) dbStems.set(stem, f)
  }
  const mds = files.filter((f) => isMd(f.path)).sort((a, b) => byName(a.path, b.path))
  for (const f of mds) pageByStem.set(stripExt(f.path), { id: newId(), parentId: null, kind: 'doc', title: notionTitle(baseOf(f.path)) })
  for (const stem of dbStems.keys()) if (!pageByStem.has(stem)) pageByStem.set(stem, { id: newId(), parentId: null, kind: 'doc', title: notionTitle(baseOf(stem)), icon: '' })

  const parentFor = (dir: string): string | null => {
    if (!dir) return null
    const owner = pageByStem.get(dir)
    if (owner) return owner.id
    let folder = folderByDir.get(dir)
    if (!folder) {
      folder = { id: newId(), parentId: parentFor(dirOf(dir)), kind: 'folder', title: notionTitle(baseOf(dir)) }
      folderByDir.set(dir, folder)
      pages.push(folder)
    }
    return folder.id
  }
  for (const [stem, p] of pageByStem) {
    p.parentId = parentFor(dirOf(stem))
    pages.push(p)
  }

  const media: Record<string, PlanMedia> = {}
  let links = 0
  const resolverFor = (dir: string) => (href: string): LinkTarget | null => {
    const path = resolvePath(dir, href)
    const pg = pageByStem.get(stripExt(path)) ?? pageByStem.get(stripExt(path).replace(/_all$/, ''))
    if (pg && (isMd(path) || /\.csv$/i.test(path))) return (links++, { page: pg.id })
    const file = byPath.get(path)
    if (file && !isMd(path)) {
      media[path] ??= { name: baseOf(path), data: file.data }
      return { media: path }
    }
    return null
  }

  let done = 0
  const total = mds.length + dbStems.size
  for (const f of mds) {
    abortIf(opts.signal)
    const p = pageByStem.get(stripExt(f.path))!
    const { body, heading } = takeHeading(strFromU8(f.data).replace(/\r\n?/g, '\n'))
    if (heading) p.title = heading
    p.doc = finishDoc(await opts.mdToDoc(rewriteLinks(body, resolverFor(dirOf(f.path)))))
    opts.onProgress?.(++done, total)
    if (done % 8 === 0) await yieldUI()
  }

  let tables = 0
  for (const [stem, f] of dbStems) {
    abortIf(opts.signal)
    const p = pageByStem.get(stem)!
    const rows = parseCsv(strFromU8(f.data))
    // dòng có trang riêng → ô đầu thành nhắc trang
    const rowPages = new Map(pages.filter((x) => x.parentId === p.id).map((x) => [x.title.toLowerCase(), x]))
    const cells = rows.map((r, i) =>
      r.map((c, j) => {
        const rp = i > 0 && j === 0 ? rowPages.get(c.trim().toLowerCase()) : undefined
        return rp ? [mention(rp.id, c.trim())] : c
      }),
    )
    const head = p.doc?.content?.filter((n) => n.type !== 'paragraph' || n.content?.length) ?? []
    p.doc = { type: 'doc', content: [...head, ...(rows.length ? [tableNode(cells)] : []), para()] }
    if (rows.length) tables++
    opts.onProgress?.(++done, total)
  }

  const plan = finalize('notion', pages, media, opts.title, warnings)
  plan.stats.tables = tables
  plan.stats.links = links
  return plan
}

/* ---------- Markdown / Obsidian ---------- */

export async function planMarkdown(input: InFile[], opts: PlanOpts): Promise<ImportPlan> {
  const warnings: string[] = []
  const usable = nfc(input).filter((f) => !f.path.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX'))
  const { files, root } = stripCommonRoot(usable)
  const mds = files.filter((f) => isMd(f.path)).sort((a, b) => byName(a.path, b.path))
  if (!mds.length) throw new Error('Không thấy tệp Markdown (.md) nào.')
  const pages: PlanPage[] = []
  const folderByDir = new Map<string, PlanPage>()
  let rootPage: PlanPage | null = null
  if (root) {
    rootPage = { id: newId(), parentId: null, kind: 'folder', title: root }
    pages.push(rootPage)
  }
  const folderFor = (dir: string): string | null => {
    if (!dir) return rootPage?.id ?? null
    let f = folderByDir.get(dir)
    if (!f) {
      f = { id: newId(), parentId: folderFor(dirOf(dir)), kind: 'folder', title: baseOf(dir) }
      folderByDir.set(dir, f)
      pages.push(f)
    }
    return f.id
  }
  // thư mục trước, rồi trang (Obsidian xếp thư mục lên đầu)
  for (const f of mds) folderFor(dirOf(f.path))
  const pageByPath = new Map<string, PlanPage>()
  const pageByName = new Map<string, PlanPage>()
  for (const f of mds) {
    const p: PlanPage = { id: newId(), parentId: folderFor(dirOf(f.path)), kind: 'doc', title: stripExt(baseOf(f.path)) }
    pageByPath.set(stripExt(f.path).toLowerCase(), p)
    if (!pageByName.has(p.title.toLowerCase())) pageByName.set(p.title.toLowerCase(), p)
    pages.push(p)
  }
  const fileByPath = new Map(files.filter((f) => !isMd(f.path)).map((f) => [f.path.toLowerCase(), f]))
  const fileByName = new Map<string, InFile>()
  for (const f of files) if (!isMd(f.path) && !fileByName.has(baseOf(f.path).toLowerCase())) fileByName.set(baseOf(f.path).toLowerCase(), f)

  const media: Record<string, PlanMedia> = {}
  let links = 0
  let broken = 0
  const resolverFor = (dir: string) => (href: string, wiki: boolean): LinkTarget | null => {
    const rel = resolvePath(dir, href).toLowerCase()
    const asFile = fileByPath.get(rel) ?? fileByPath.get(href.toLowerCase()) ?? fileByName.get(baseOf(href).toLowerCase())
    if (asFile && (!wiki || /\.[a-z0-9]{2,5}$/i.test(href))) {
      media[asFile.path] ??= { name: baseOf(asFile.path), data: asFile.data }
      return { media: asFile.path }
    }
    const stem = stripExt(href).toLowerCase()
    const pg =
      pageByPath.get(stripExt(rel).toLowerCase()) ??
      pageByPath.get(stem) ??
      (isMd(href) || wiki ? pageByName.get(baseOf(stem)) : undefined)
    if (pg) return (links++, { page: pg.id })
    if (wiki) broken++
    return null
  }

  let done = 0
  for (const f of mds) {
    abortIf(opts.signal)
    const p = pageByPath.get(stripExt(f.path).toLowerCase())!
    const fm = stripFrontMatter(strFromU8(f.data).replace(/\r\n?/g, '\n').replace(/^﻿/, ''))
    let body = fm.body
    const h = takeHeading(body)
    if (fm.title) p.title = fm.title
    // “# Tên tệp” lặp lại tên → bỏ; tệp rời không có tên rõ thì lấy tiêu đề
    if (h.heading && (h.heading.toLowerCase() === p.title.toLowerCase() || (!root && /^(untitled|không tên)/i.test(p.title)))) {
      p.title = h.heading
      body = h.body
    }
    if (fm.tags.length) body = fm.tags.map((t) => `#${t.replace(/\s+/g, '-')}`).join(' ') + '\n\n' + body
    p.doc = finishDoc(await opts.mdToDoc(rewriteLinks(body, resolverFor(dirOf(f.path)))))
    opts.onProgress?.(++done, mds.length)
    if (done % 8 === 0) await yieldUI()
  }
  if (broken) warnings.push(`${broken} liên kết [[…]] trỏ tới ghi chú không có trong bản nhập — giữ lại thành chữ thường.`)
  const plan = finalize('markdown', pages, media, root || opts.title, warnings)
  plan.stats.links = links
  return plan
}

function finalize(source: ImportPlan['source'], pages: PlanPage[], media: Record<string, PlanMedia>, title: string, warnings: string[]): ImportPlan {
  for (const p of pages) if (p.kind === 'doc' && !p.doc) p.doc = { type: 'doc', content: [para()] }
  // ảnh/âm thanh chỉ giữ tệp thật sự được dùng
  const used = new Set<string>()
  const walk = (n: JSONContent) => {
    const ref = (n.type === 'image' ? n.attrs?.src : n.type === 'audioBlock' ? n.attrs?.memoId : null) as string | null
    if (ref?.startsWith(MEDIA)) used.add(ref.slice(MEDIA.length))
    n.content?.forEach(walk)
  }
  pages.forEach((p) => p.doc && walk(p.doc))
  const kept: Record<string, PlanMedia> = {}
  for (const k of used) if (media[k]) kept[k] = media[k]
  const names = Object.keys(kept)
  return {
    source,
    title,
    pages,
    media: kept,
    stats: { pages: pages.length, images: names.filter(isImage).length, audio: names.filter(isAudio).length },
    warnings,
  }
}
