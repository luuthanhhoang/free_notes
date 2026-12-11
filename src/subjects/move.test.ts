import { describe, expect, it } from 'vitest'
import { canMoveInto, fileKind } from './move'

describe('fileKind', () => {
  it('nhận PDF, Markdown, ảnh, âm thanh theo MIME hoặc đuôi tệp', () => {
    expect(fileKind({ name: 'De cuong.PDF', type: '' })).toBe('pdf')
    expect(fileKind({ name: 'a.pdf', type: 'application/pdf' })).toBe('pdf')
    expect(fileKind({ name: 'ghi-chu.md', type: '' })).toBe('markdown')
    expect(fileKind({ name: 'bang.png', type: 'image/png' })).toBe('image')
    expect(fileKind({ name: 'bai-giang.m4a', type: '' })).toBe('audio')
    expect(fileKind({ name: 'x.webm', type: 'audio/webm' })).toBe('audio')
    expect(fileKind({ name: 'bang-tinh.xlsx', type: 'application/vnd.ms-excel' })).toBeNull()
  })
})

describe('canMoveInto', () => {
  const pages = [
    { id: 'math', parentId: null },
    { id: 'a', parentId: null },
    { id: 'in', parentId: 'math' },
    { id: 'f', parentId: null },
    { id: 'f-child', parentId: 'f' },
    { id: 'gone', parentId: null, deleted: 1 as const },
  ]
  it('chuyển được trang ngoài môn vào môn', () => expect(canMoveInto('a', 'math', pages)).toBe(true))
  it('không chuyển vào chính nó', () => expect(canMoveInto('math', 'math', pages)).toBe(false))
  it('đã ở trong môn thì thôi', () => expect(canMoveInto('in', 'math', pages)).toBe(false))
  it('không chuyển thư mục vào con của nó', () => expect(canMoveInto('f', 'f-child', pages)).toBe(false))
  it('trang đã xoá thì không', () => expect(canMoveInto('gone', 'math', pages)).toBe(false))
})
