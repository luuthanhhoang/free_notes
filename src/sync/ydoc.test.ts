import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { buildSeed, docSchema, docToJSON } from './ydoc'

describe('nạp nội dung có phần sai lược đồ', () => {
  it('xuống dòng trong tiêu đề khối thu gọn (bộ thẻ nhập trước đây) → khoảng trắng, không làm trống cả trang', async () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'details',
          attrs: { open: false },
          content: [
            { type: 'detailsSummary', content: [{ type: 'text', text: 'nhãn' }, { type: 'hardBreak' }, { type: 'text', text: 'họ hàng', marks: [{ type: 'bold' }] }] },
            { type: 'detailsContent', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'relatives' }] }] },
          ],
        },
        { type: 'paragraph' },
      ],
    }
    const { data } = await buildSeed(json)
    const d = new Y.Doc()
    Y.applyUpdate(d, data)
    const out = docToJSON(d, await docSchema())
    const summary = out.content![0].content![0].content!
    expect(summary.map((n) => n.text).join('')).toBe('nhãn họ hàng')
    expect(JSON.stringify(out)).toContain('relatives')
  })
})
