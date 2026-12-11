import { describe, expect, it } from 'vitest'
import { moveTargets, type TreeNode } from './moveTargets'

const f = (id: string, parentId: string | null, extra: Partial<TreeNode> = {}): TreeNode => ({ id, parentId, kind: 'folder', title: id, ...extra })
const pages = [f('ielts', null), f('family', 'ielts'), f('deep', 'family'), f('other', null), f('bin', null, { trashed: 1 }), { ...f('doc', 'other'), kind: 'doc' }]

describe('Chuyển đến…', () => {
  it('bỏ chính nó, thư mục con của nó, thư mục trong thùng rác và trang không phải thư mục', () => {
    expect(moveTargets('family', pages, new Set()).map((t) => t.id).sort()).toEqual(['ielts', 'other'])
  })
  it('đánh dấu thư mục cha hiện tại', () => {
    expect(moveTargets('family', pages, new Set()).find((t) => t.id === 'ielts')?.here).toBe(true)
  })
  it('đường dẫn đầy đủ để phân biệt thư mục trùng tên; không gian xếp trước', () => {
    const t = moveTargets('doc', pages, new Set(['other']))
    expect(t[0].id).toBe('other')
    expect(t.find((x) => x.id === 'deep')?.path).toEqual(['ielts', 'family', 'deep'])
  })
})
