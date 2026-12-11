import { beforeEach, describe, expect, it } from 'vitest'
import { readLocal, writeLocal } from './app'

describe('readLocal', () => {
  beforeEach(() => localStorage.clear())
  it('đối tượng: gộp lên mặc định', () => {
    writeLocal('k', { a: 1 })
    expect(readLocal('k', { a: 0, b: 2 })).toEqual({ a: 1, b: 2 })
  })
  it('mảng: giữ nguyên là mảng (trước đây thành {0:…})', () => {
    writeLocal('k', ['x', 'y'])
    expect(readLocal<string[]>('k', [])).toEqual(['x', 'y'])
  })
  it('số / chuỗi / boolean: trả đúng giá trị', () => {
    writeLocal('n', 5)
    writeLocal('s', 'a')
    writeLocal('b', false)
    expect(readLocal('n', 0)).toBe(5)
    expect(readLocal('s', '')).toBe('a')
    expect(readLocal('b', true)).toBe(false)
  })
  it('sai kiểu hoặc hỏng → mặc định', () => {
    writeLocal('k', { 0: 'x' })
    expect(readLocal<string[]>('k', [])).toEqual([])
    localStorage.setItem('h', '{hỏng')
    expect(readLocal('h', { a: 1 })).toEqual({ a: 1 })
  })
})
