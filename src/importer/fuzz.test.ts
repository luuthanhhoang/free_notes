import { writeFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { strToU8 } from 'fflate'
import type { Schema } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/react'
import { docSchema } from '@/editor/validate'
import { jsonText, repairDoc } from '@/editor/repair'
import { markdownToDoc } from '@/editor/markdown'
import { htmlCardNode, cardNode } from '@/review/deckImport'
import { STARTER_DECKS } from '@/review/starterDecks'
import { TEMPLATES } from '@/lib/templates'
import { htmlToBlocks, htmlText } from './html'
import { planFromCollection } from './anki'
import { finishDoc, planMarkdown } from './notes'

/* Kiểm thử chung cho mọi bộ nhập: nhiều đầu vào lạ → nội dung luôn qua `schema.nodeFromJSON(doc).check()`
 * sau cửa kiểm chung, và không mất chữ so với đầu ra của bộ nhập / đầu vào gốc. */

// Mẫu ghi chú dựng nội dung qua createPage → bắt lại JSON thay vì ghi vào kho
const created: (JSONContent | undefined)[] = []
vi.mock('@/db', async (orig) => ({
  ...(await orig<typeof import('@/db')>()),
  createPage: async (_k: unknown, _p: unknown, o?: { doc?: JSONContent }) => {
    created.push(o?.doc)
    return 'x'
  },
}))

const fixLog: string[] = []
afterAll(() => {
  if (process.env.FUZZ_REPORT) writeFileSync(process.env.FUZZ_REPORT, fixLog.join('\n'))
})

let schema: Schema
beforeAll(async () => {
  schema = await docSchema()
})

const letters = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '')

/** Sau cửa kiểm chung: hợp lệ, và giữ đủ chữ của đầu ra bộ nhập */
function assertSafe(json: JSONContent, strict = false) {
  const r = repairDoc(schema, json)
  // strict: bộ nhập phải tự ra nội dung hợp lệ, không cần sửa
  if (strict) expect(r.fixes).toEqual([])
  if (process.env.FUZZ_REPORT && r.fixes.length) fixLog.push(expect.getState().currentTestName + ': ' + r.fixes.join(' | '))
  expect(() => schema.nodeFromJSON(r.doc).check()).not.toThrow()
  expect(letters(r.node.textContent)).toBe(letters(jsonText(json)))
  return r
}

const WEIRD_HTML: string[] = [
  '',
  '   ',
  '<br>',
  '<br><br><br>',
  'a<br>b<br/>c<BR >d',
  '<b>đậm<br>xuống dòng</b> rồi <i>nghiêng</i>',
  '<div><p>đoạn <div>lồng sai</div> tiếp</p></div>',
  '<ul><li>một<table><tr><td>ô trong danh sách</td></tr></table></li><li>hai</li></ul>',
  '<h1>Tiêu đề <img src="a.jpg"> có ảnh</h1>',
  '<table><tr><td><ul><li>danh sách trong ô</li></ul></td><td><h2>tiêu đề trong ô</h2></td></tr></table>',
  '<p><p><p>đoạn chồng</p></p></p>',
  '<ol><ol><li>danh sách lồng thiếu mục</li></ol></ol>',
  '<table><td>ô không có dòng</td></table>',
  '<li>mục không có danh sách</li>',
  '{{c1::Hà Nội}} là thủ đô {{c2::Việt Nam::nước}}',
  '<span style="color:red">màu</span>&nbsp;&amp;&lt;&gt;&quot;&#39;&#x1F600;',
  '\u0000​‮khó thấy￿🧪',
  '<script>alert(1)</script>chữ thật',
  '<pre><code>code <b>đậm</b>\n dòng 2</code></pre>',
  '<blockquote><h3>tiêu đề trong trích</h3><img src="b.png"></blockquote>',
  '<img src="">ảnh rỗng<img>',
  '[sound:a.mp3] âm thanh <br> [sound:b.mp3]',
  '<b><i><u><s>lồng nhiều định dạng</s></u></i></b>',
  '<a href="javascript:alert(1)">liên kết</a> <a>trống</a>',
  '<div>'.repeat(80) + 'sâu' + '</div>'.repeat(80),
  'không đóng thẻ <b>đậm <i>nghiêng',
  '</p></div>thẻ đóng thừa</li>',
  '<math><mi>x</mi></math> toán',
  '<hr><hr>gạch ngang',
  Array.from({ length: 50 }, (_, i) => `dòng ${i}<br>`).join(''),
]

describe('HTML (Anki, bộ thẻ .txt): mọi đầu vào lạ → hợp lệ, không mất chữ', () => {
  it.each(WEIRD_HTML.map((h, i) => [i, h]))('ca %i', (_i, html) => {
    // khối thân trang
    const blocks = htmlToBlocks(html as string).blocks
    const r = assertSafe({ type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] })
    // chữ của trang ≈ chữ của HTML (bỏ thẻ, script)
    const src = letters(htmlText((html as string).replace(/<script>.*?<\/script>/gs, '')))
    const out = letters(r.node.textContent)
    if (src.length > 5) expect(out.length).toBeGreaterThanOrEqual(Math.floor(src.length * 0.8))

    // thẻ ghi nhớ: HTML ở mặt trước (tiêu đề khối thu gọn chỉ nhận chữ) và mặt sau
    const card = htmlCardNode({ front: html as string, back: html as string, more: [html as string], html: true })
    assertSafe({ type: 'doc', content: [card, { type: 'paragraph' }] })
  })
})

describe('Anki (.apkg): ghi chú có trường lạ', () => {
  it('kế hoạch nhập từ bộ sưu tập toàn trường lạ → mọi trang hợp lệ', () => {
    const models = new Map([
      [1, { name: 'Basic', cloze: false, typeIn: false, fields: ['Front', 'Back'] }],
      [2, { name: 'Cloze', cloze: true, typeIn: false, fields: ['Text', 'Extra'] }],
    ])
    const decks = new Map([[10, ['Bộ lạ', 'Con <b>đậm</b>']]])
    const notes = WEIRD_HTML.flatMap((h, i) => [
      { id: i * 2 + 1, mid: 1, flds: [h, WEIRD_HTML[(i + 7) % WEIRD_HTML.length]], tags: ['lạ'] },
      { id: i * 2 + 2, mid: 2, flds: [`{{c1::${h || 'trống'}}} ${h}`, h], tags: [] },
    ])
    const cards = notes.flatMap((n) => [{ id: n.id * 10, nid: n.id, did: 10, ord: 0, type: 0, queue: 0, due: 0, ivl: 0, factor: 0, reps: 0, lapses: 0, flags: 0, data: '' }])
    const plan = planFromCollection({ crt: 0, models, decks, notes, cards, revlog: new Map() } as Parameters<typeof planFromCollection>[0], new Map(), 'lạ.apkg')
    const docs = plan.pages.filter((p) => p.doc)
    expect(docs.length).toBeGreaterThan(0)
    for (const p of docs) assertSafe(p.doc!)
  })
})

const WEIRD_MD: string[] = [
  '',
  '# ',
  '#### tiêu đề\n- [ ] việc\n  - [x] việc con\n    > trích trong danh sách\n    | a | b |\n    |---|---|\n    | 1 | 2 |',
  '| bảng | không | đều |\n|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |',
  '> # tiêu đề trong trích\n> - danh sách\n>   ```js\n>   code\n>   ```',
  '- mục\n\n      code thụt lề\n- ![ảnh](a.png) trong mục\n# ![ảnh](b.png) trong tiêu đề',
  '**đậm chưa đóng\n_nghiêng chưa đóng\n`code chưa đóng',
  '[[liên kết wiki]] [[a|bí danh]] [liên kết](</khoảng trắng.md>)',
  '$$\n\\frac{a}{b}\n$$ và $x^2$ và $$ chưa đóng',
  '<div>HTML <b>thô</b> trong md</div>\n\n<details><summary>tóm<br>tắt</summary>thân</details>',
  '---\ntitle: front matter\n---\n# Sau front matter',
  '1. một\n   1. một một\n      - lẫn\n2) hai\n* sao\n+ cộng',
  '\u0000 ký tự null ‮ đảo chiều 🧪 \t tab',
  '- '.repeat(40) + 'rất sâu',
  'dòng 1  \ndòng 2\\\ndòng 3',
  '***\n___\n---',
  '```\nkhông đóng khối mã',
  '{{c1::cloze}} trong markdown',
]

describe('Markdown / Obsidian / Notion: mọi đầu vào lạ → hợp lệ, không mất chữ', () => {
  it.each(WEIRD_MD.map((m, i) => [i, m]))('ca %i', async (_i, md) => {
    const doc = finishDoc(await markdownToDoc(md as string))
    assertSafe(doc)
  })

  it('cả kho Markdown lộn xộn qua planMarkdown', async () => {
    const files = WEIRD_MD.map((m, i) => ({ path: `kho/thư mục ${i % 3}/trang ${i}.md`, data: strToU8(m) }))
    const plan = await planMarkdown(files, { mdToDoc: markdownToDoc, title: 'Kho' })
    for (const p of plan.pages) if (p.doc) assertSafe(p.doc)
  })
})

describe('Nội dung có sẵn trong app luôn hợp lệ (không cần sửa)', () => {
  it('bộ thẻ mẫu', () => {
    for (const d of STARTER_DECKS) {
      const doc: JSONContent = { type: 'doc', content: [...d.cards.map((c) => cardNode(c.front, { mean: c.back, ex: c.ex, tag: c.tag })), { type: 'paragraph' }] }
      expect(repairDoc(schema, doc).fixes).toEqual([])
    }
  })

  it('mẫu ghi chú', async () => {
    for (const tpl of TEMPLATES.filter((x) => x.kind === 'doc')) {
      created.length = 0
      await tpl.create(null)
      expect(created[0], tpl.id).toBeTruthy()
      expect(repairDoc(schema, created[0]).fixes, tpl.id).toEqual([])
    }
  })
})
