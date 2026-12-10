import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import type { JSONContent } from '@tiptap/react'
import { markdownToDoc } from '@/editor/markdown'
import { MEDIA } from './model'
import { finishDoc, looksLikeNotion, parseCsv, planMarkdown, planNotion, resolvePath, rewriteLinks, stripFrontMatter, type InFile } from './notes'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7])
const files = (o: Record<string, string | Uint8Array>): InFile[] => Object.entries(o).map(([path, v]) => ({ path, data: typeof v === 'string' ? strToU8(v) : v }))
const opts = { mdToDoc: markdownToDoc, title: 'Nhập' }

const find = (n: JSONContent, type: string, out: JSONContent[] = []): JSONContent[] => {
  if (n.type === type) out.push(n)
  n.content?.forEach((c) => find(c, type, out))
  return out
}
const text = (n?: JSONContent): string =>
  n ? (n.type === 'pageMention' ? String(n.attrs?.label) : (n.text ?? '')) + (n.content ?? []).map(text).join('') : ''

/* ---------- Notion ---------- */

const H1 = '0123456789abcdef0123456789abcdef'
const H2 = 'fedcba9876543210fedcba9876543210'
const H3 = 'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb'
const H4 = 'cccccccccccccccc1111111111111111'

/** Bản xuất Notion “Markdown & CSV”, bọc trong một zip lồng như bản xuất mới */
function notionExport(): InFile[] {
  const inner = zipSync({
    [`Học kỳ ${H1}.md`]: strToU8(
      `# Học kỳ 1\n\nTổng quan. Xem [Sinh học](Ho%CC%A3c%20ky%CC%80%20${H1}/Sinh%20h%E1%BB%8Dc%20${H2}.md) và bảng [Từ vựng](Ho%CC%A3c%20ky%CC%80%20${H1}/T%E1%BB%AB%20v%E1%BB%B1ng%20${H3}.csv).\n\n![](Ho%CC%A3c%20ky%CC%80%20${H1}/cell.png)\n`,
    ),
    [`Học kỳ ${H1}/Sinh học ${H2}.md`]: strToU8(`# Sinh học\n\n## Tế bào\n\nMàng **tế bào** bảo vệ.\n\n- ý một\n- ý hai\n`),
    [`Học kỳ ${H1}/cell.png`]: PNG,
    [`Học kỳ ${H1}/Từ vựng ${H3}.csv`]: strToU8('﻿Name,Nghĩa,Ghi chú\napple,quả táo,"có ""dấu"", phẩy"\nbook,quyển sách,"hai\ndòng"\n'),
    [`Học kỳ ${H1}/Từ vựng ${H3}_all.csv`]: strToU8('﻿Name,Nghĩa,Ghi chú\napple,quả táo,"có ""dấu"", phẩy"\nbook,quyển sách,"hai\ndòng"\ncat,con mèo,\n'),
    [`Học kỳ ${H1}/Từ vựng ${H3}/apple ${H4}.md`]: strToU8('# apple\n\nNghĩa: quả táo\n\nVí dụ: An apple a day.\n'),
  })
  // Notion mới: Export-xxx.zip chứa Export-xxx-Part-1.zip
  const outer = zipSync({ 'Export-123-Part-1.zip': inner })
  return Object.entries(unzipSync(outer)).flatMap(([, data]) => Object.entries(unzipSync(data)).map(([path, d]) => ({ path, data: d })))
}

describe('nhập Notion', () => {
  it('nhận ra bản xuất Notion', () => {
    expect(looksLikeNotion(notionExport())).toBe(true)
    expect(looksLikeNotion(files({ 'Ghi chú.md': '# x' }))).toBe(false)
  })

  it('giữ cây trang, bỏ mã băm khỏi tên, liên kết → nhắc trang, ảnh', async () => {
    const plan = await planNotion(notionExport(), opts)
    const by = (t: string) => plan.pages.find((p) => p.title === t)!
    expect(plan.pages.map((p) => p.title).sort()).toEqual(['Học kỳ 1', 'Sinh học', 'Từ vựng', 'apple'].sort())
    const root = by('Học kỳ 1')
    expect(root.parentId).toBeNull()
    expect(by('Sinh học').parentId).toBe(root.id)
    expect(by('Từ vựng').parentId).toBe(root.id)
    expect(by('apple').parentId).toBe(by('Từ vựng').id)

    const mentions = find(root.doc!, 'pageMention')
    expect(mentions.map((m) => [m.attrs!.pageId, m.attrs!.label])).toEqual([
      [by('Sinh học').id, 'Sinh học'],
      [by('Từ vựng').id, 'Từ vựng'],
    ])
    // ảnh tách khỏi đoạn, trỏ tới tệp trong media
    const imgs = find(root.doc!, 'image')
    expect(imgs).toHaveLength(1)
    expect(root.doc!.content!.some((n) => n.type === 'image')).toBe(true)
    const key = String(imgs[0].attrs!.src).slice(MEDIA.length)
    expect(String(imgs[0].attrs!.src).startsWith(MEDIA)).toBe(true)
    expect([...plan.media[key].data]).toEqual([...PNG])
    expect(plan.stats).toMatchObject({ pages: 4, images: 1, tables: 1, links: 2 })

    // nội dung: tiêu đề "# Sinh học" thành tên trang, phần còn lại giữ định dạng
    const bio = by('Sinh học').doc!
    expect(bio.content![0]).toMatchObject({ type: 'heading', attrs: { level: 2 } })
    expect(find(bio, 'bulletList')).toHaveLength(1)
    expect(find(bio, 'text').find((t) => t.text === 'tế bào')?.marks).toEqual([{ type: 'bold' }])
  })

  it('CSV database → bảng (ưu tiên _all.csv), ô đầu có trang → nhắc trang', async () => {
    const plan = await planNotion(notionExport(), opts)
    const db = plan.pages.find((p) => p.title === 'Từ vựng')!
    const apple = plan.pages.find((p) => p.title === 'apple')!
    const [table] = find(db.doc!, 'table')
    const rows = table.content!
    expect(rows).toHaveLength(4)
    expect(rows[0].content!.map((c) => c.type)).toEqual(['tableHeader', 'tableHeader', 'tableHeader'])
    expect(rows[0].content!.map(text)).toEqual(['Name', 'Nghĩa', 'Ghi chú'])
    expect(rows[1].content!.map(text)).toEqual(['apple', 'quả táo', 'có "dấu", phẩy'])
    expect(rows[2].content!.map(text)).toEqual(['book', 'quyển sách', 'hai\ndòng'])
    expect(find(rows[1], 'pageMention')[0].attrs).toEqual({ pageId: apple.id, label: 'apple' })
    expect(find(rows[2], 'pageMention')).toHaveLength(0)
  })

  it('bản xuất HTML → báo cách xuất đúng', async () => {
    await expect(planNotion(files({ [`A ${H1}.html`]: '<h1>x</h1>' }), opts)).rejects.toThrow(/Markdown & CSV/)
  })
})

/* ---------- Markdown / Obsidian ---------- */

function vault(): InFile[] {
  return files({
    'Kho/Chào.md': '---\ntitle: Trang chào\ntags: [ielts, writing]\n---\n# Trang chào\n\nĐọc [[Ngữ pháp/Thì hiện tại|thì hiện tại]] và [[Từ vựng]], [[Không có]].\n\n![[sơ đồ.png]]\n\n`[[không đổi]]`\n',
    'Kho/Ngữ pháp/Thì hiện tại.md': 'Dùng cho thói quen. Xem [chào](../Ch%C3%A0o.md).\n\n```\n[[trong mã]]\n```\n',
    'Kho/Từ vựng.md': '# Từ vựng khác\n\n| từ | nghĩa |\n| --- | --- |\n| cat | mèo |\n',
    'Kho/attachments/sơ đồ.png': PNG,
    'Kho/.obsidian/app.json': '{}',
    'Kho/.trash/cũ.md': 'bỏ',
  })
}

describe('nhập Markdown / Obsidian', () => {
  it('giữ cây thư mục, bỏ .obsidian/.trash, front matter, tiêu đề trùng tên tệp', async () => {
    const plan = await planMarkdown(vault(), opts)
    const by = (t: string) => plan.pages.find((p) => p.title === t)!
    expect(plan.title).toBe('Kho')
    expect(plan.pages.map((p) => `${p.kind}:${p.title}`)).toEqual(['folder:Kho', 'folder:Ngữ pháp', 'doc:Trang chào', 'doc:Thì hiện tại', 'doc:Từ vựng'])
    const kho = by('Kho')
    expect(by('Ngữ pháp').parentId).toBe(kho.id)
    expect(by('Thì hiện tại').parentId).toBe(by('Ngữ pháp').id)
    expect(by('Trang chào').parentId).toBe(kho.id)
    // "# Trang chào" trùng tên → bỏ; "# Từ vựng khác" khác tên tệp → giữ trong nội dung
    expect(text(by('Trang chào').doc!.content![0])).toMatch(/^#ielts #writing/)
    expect(by('Từ vựng').doc!.content![0]).toMatchObject({ type: 'heading' })
    expect(find(by('Từ vựng').doc!, 'table')).toHaveLength(1)
  })

  it('[[liên kết]] → nhắc trang, ![[ảnh]] → ảnh, liên kết .md tương đối, giữ nguyên trong mã', async () => {
    const plan = await planMarkdown(vault(), opts)
    const by = (t: string) => plan.pages.find((p) => p.title === t)!
    const hello = by('Trang chào').doc!
    expect(find(hello, 'pageMention').map((m) => [m.attrs!.pageId, m.attrs!.label])).toEqual([
      [by('Thì hiện tại').id, 'thì hiện tại'],
      [by('Từ vựng').id, 'Từ vựng'],
    ])
    expect(text(hello)).toContain('Không có')
    expect(text(hello)).toContain('[[không đổi]]')
    const [img] = find(hello, 'image')
    expect(img.attrs!.src).toBe(MEDIA + 'Kho/attachments/sơ đồ.png'.slice(4))
    expect(plan.media['attachments/sơ đồ.png'].name).toBe('sơ đồ.png')
    const tense = by('Thì hiện tại').doc!
    expect(find(tense, 'pageMention')[0].attrs).toEqual({ pageId: by('Trang chào').id, label: 'chào' })
    expect(text(tense)).toContain('[[trong mã]]')
    expect(plan.warnings[0]).toMatch(/1 liên kết/)
    expect(plan.stats).toMatchObject({ images: 1, links: 3 })
  })

  it('tệp rời (không thư mục) nằm ở gốc', async () => {
    const plan = await planMarkdown(files({ 'a.md': '# A\n\nx', 'b.md': 'y [[a]]' }), opts)
    expect(plan.pages.map((p) => [p.title, p.parentId])).toEqual([
      ['A', null],
      ['b', null],
    ])
    expect(find(plan.pages[1].doc!, 'pageMention')[0].attrs!.pageId).toBe(plan.pages[0].id)
  })
})

describe('hàm phụ', () => {
  it('resolvePath', () => {
    expect(resolvePath('a/b', '../c/d.md')).toBe('a/c/d.md')
    expect(resolvePath('a', './x.png')).toBe('a/x.png')
  })
  it('parseCsv: ngoặc kép, xuống dòng trong ô, CRLF', () => {
    expect(parseCsv('a,b\r\n"x\ny","z ""q"""\r\n')).toEqual([
      ['a', 'b'],
      ['x\ny', 'z "q"'],
    ])
  })
  it('stripFrontMatter: tags dạng danh sách', () => {
    expect(stripFrontMatter('---\ntags:\n  - a\n  - "b c"\n---\nnội dung')).toEqual({ body: 'nội dung', title: undefined, tags: ['a', 'b c'] })
  })
  it('rewriteLinks giữ liên kết web', () => {
    expect(rewriteLinks('[x](https://a.b) [y](z.md)', () => null)).toBe('[x](https://a.b) y')
  })
  it('finishDoc: ảnh trong đoạn được tách, liên kết nhiều định dạng gộp thành một nhắc trang', () => {
    const doc = finishDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a ' },
            { type: 'text', text: 'Tr', marks: [{ type: 'link', attrs: { href: 'https://muc.invalid/p/ID1' } }] },
            { type: 'text', text: 'ang', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://muc.invalid/p/ID1' } }] },
            { type: 'image', attrs: { src: 'https://muc.invalid/m/x.png' } },
            { type: 'text', text: 'b' },
          ],
        },
      ],
    })
    expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'image', 'paragraph'])
    expect(doc.content![0].content![1]).toEqual({ type: 'pageMention', attrs: { pageId: 'ID1', label: 'Trang' } })
    expect(doc.content![1].attrs!.src).toBe(MEDIA + 'x.png')
  })
})
