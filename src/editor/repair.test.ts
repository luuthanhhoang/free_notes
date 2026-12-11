import { beforeAll, describe, expect, it } from 'vitest'
import type { Schema } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'
import * as Y from 'yjs'
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { jsonText, repairDoc } from './repair'
import { docSchema, ensureValidDoc } from './validate'
import { readLog, clearLog } from '@/lib/errorLog'

let schema: Schema
beforeAll(async () => {
  schema = await docSchema()
})

const t = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const p = (...c: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(c.length ? { content: c } : {}) })
const doc = (...c: JSONContent[]): JSONContent => ({ type: 'doc', content: c })
const letters = (s: string) => s.replace(/[\s·]+/g, '')

/** Qua Y.Doc và đọc ra lại: đúng đường y-prosemirror từng âm thầm bỏ khối */
function roundTrip(json: JSONContent): string {
  const d = new Y.Doc()
  prosemirrorToYXmlFragment(schema.nodeFromJSON(json), d.getXmlFragment('default'))
  return yXmlFragmentToProseMirrorRootNode(d.getXmlFragment('default'), schema).textContent
}

const CASES: [string, unknown][] = [
  ['xuống dòng trong tiêu đề khối thu gọn', doc({ type: 'details', content: [{ type: 'detailsSummary', content: [t('mặt'), { type: 'hardBreak' }, t('trước')] }, { type: 'detailsContent', content: [p(t('sau'))] }] })],
  ['ảnh trong tiêu đề', doc({ type: 'heading', attrs: { level: 2 }, content: [t('Tiêu'), { type: 'image', attrs: { src: 'x.png' } }, t('đề')] })],
  ['đoạn lồng trong đoạn', doc(p(t('ngoài'), p(t('trong'))))],
  ['chữ lẻ ở cấp trang', doc(t('chữ lẻ'), p(t('đoạn')))],
  ['bảng trong tiêu đề khối thu gọn', doc({ type: 'details', content: [{ type: 'detailsSummary', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('ô'))] }] }] }] }, { type: 'detailsContent', content: [p()] }] })],
  ['mục danh sách thiếu đoạn đầu', doc({ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [p(t('con'))] }] }] }] })],
  ['danh sách chứa chữ trần', doc({ type: 'bulletList', content: [t('một'), { type: 'listItem', content: [p(t('hai'))] }] })],
  ['dòng bảng ngoài bảng', doc({ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('ô lạc'))] }] })],
  ['ô bảng chứa chữ trần', doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [t('trần')] }] }] })],
  ['bảng rỗng', doc({ type: 'table', content: [] }, p(t('sau bảng')))],
  ['loại khối lạ', doc({ type: 'callout', content: [p(t('trong callout'))] }, { type: 'widget' })],
  ['định dạng lạ', doc(p(t('đậm lạ', [{ type: 'sparkle' }, { type: 'bold' }])))],
  ['định dạng trong khối mã', doc({ type: 'codeBlock', content: [t('let x', [{ type: 'bold' }]), { type: 'hardBreak' }, t('= 1')] })],
  ['chữ rỗng và nút không loại', doc(p(t(''), { text: 'mất loại' } as JSONContent, t('còn')))],
  ['nút chữ hỏng', doc(p({ type: 'text', text: 42 } as unknown as JSONContent, t('ok')))],
  ['gốc không phải doc', p(t('đoạn đơn'))],
  ['trang rỗng', { type: 'doc', content: [] }],
  ['null', null],
  ['chuỗi', 'không phải JSON trang'],
  ['tiêu đề có danh sách', doc({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [p(t('mục'))] }] }] })],
  ['tiêu đề mức lạ', doc({ type: 'heading', attrs: { level: 42 }, content: [t('H42')] })],
  ['khối thu gọn thiếu phần thân', doc({ type: 'details', content: [{ type: 'detailsSummary', content: [t('chỉ có tiêu đề')] }] })],
  ['ký tự lạ', doc(p(t('\u0000​🧪 ̀ ￿‮ kết'), { type: 'hardBreak' }, t('{{c1::cloze}}')))],
  ['việc cần làm ngoài danh sách việc', doc({ type: 'taskItem', attrs: { checked: true }, content: [p(t('việc lạc'))] })],
]

describe('repairDoc: mọi đầu vào lạ → nội dung hợp lệ, không mất chữ', () => {
  it.each(CASES)('%s', (_name, input) => {
    const r = repairDoc(schema, input)
    // hợp lệ theo lược đồ, kể cả khi dựng lại từ JSON đầu ra
    expect(() => schema.nodeFromJSON(r.doc).check()).not.toThrow()
    // chữ không mất (cho phép khác khoảng trắng / dấu ngăn do đổi xuống dòng)
    const before = letters(jsonText(input as JSONContent).replace(/mất loại/, '')) // nút không có loại thì không có cách giữ
    expect(letters(r.node.textContent)).toBe(before)
    // Y.Doc đọc ra đủ chữ (lỗi cũ: cả khối biến mất)
    expect(letters(roundTrip(r.doc))).toBe(before)
  })

  it('nội dung hợp lệ: trả đúng đối tượng đầu vào, không ghi gì', () => {
    const json = doc(p(t('xin chào', [{ type: 'bold' }])), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('một'))] }] })
    const r = repairDoc(schema, json)
    expect(r.fixes).toEqual([])
    expect(r.doc).toBe(json)
  })

  it('ghi lại từng chỗ sửa, không chứa chữ của người dùng', () => {
    const r = repairDoc(schema, CASES[0][1])
    expect(r.fixes.length).toBeGreaterThan(0)
    expect(r.fixes.join(' ')).not.toMatch(/mặt|trước/)
  })

  it('cây rất sâu và rất rộng không làm sập', () => {
    let deep: JSONContent = p(t('đáy'))
    for (let i = 0; i < 200; i++) deep = { type: i % 2 ? 'blockquote' : 'paragraph', content: [deep] }
    const wide = doc(...Array.from({ length: 3000 }, (_, i) => (i % 3 ? p(t(`d${i}`), { type: 'hardBreak' }) : t(`t${i}`))))
    for (const input of [doc(deep), wide]) {
      const r = repairDoc(schema, input)
      expect(() => r.node.check()).not.toThrow()
      expect(letters(r.node.textContent)).toBe(letters(jsonText(input)))
    }
  })
})

describe('ensureValidDoc', () => {
  it('ghi nhật ký khi phải sửa, kèm id trang, không kèm chữ', async () => {
    clearLog()
    const { fixed } = await ensureValidDoc(CASES[0][1] as JSONContent, { pageId: 'p1', where: 'khi nhập', notify: false })
    expect(fixed).toBeGreaterThan(0)
    const e = readLog().at(-1)!
    expect(e.kind).toBe('repair')
    expect(e.page).toBe('p1')
    expect(e.msg).toContain('khi nhập')
    expect(JSON.stringify(e)).not.toMatch(/mặt|trước|sau"/)
  })

  it('không ghi gì khi nội dung hợp lệ', async () => {
    clearLog()
    await ensureValidDoc(doc(p(t('ổn'))))
    expect(readLog()).toEqual([])
  })
})
