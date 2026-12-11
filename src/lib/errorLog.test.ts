import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LOG_KEY, LOG_MAX, clearLog, formatLog, installErrorLog, logEvent, noticeRepair, readLog, setNotice } from './errorLog'

beforeEach(() => clearLog())

describe('nhật ký lỗi', () => {
  it('vòng đệm giữ tối đa LOG_MAX mục mới nhất, lưu vào localStorage', () => {
    for (let i = 0; i < LOG_MAX + 25; i++) logEvent('error', `lỗi ${i}`)
    const log = readLog()
    expect(log).toHaveLength(LOG_MAX)
    expect(log[0].msg).toBe('lỗi 25')
    expect(log.at(-1)!.msg).toBe(`lỗi ${LOG_MAX + 24}`)
    expect(JSON.parse(localStorage.getItem(LOG_KEY)!)).toHaveLength(LOG_MAX)
  })

  it('lỗi lặp liên tục chỉ ghi một lần', () => {
    for (let i = 0; i < 50; i++) logEvent('error', 'vòng lặp vẽ')
    expect(readLog()).toHaveLength(1)
  })

  it('cắt thông điệp quá dài, ghi id trang và chi tiết', () => {
    logEvent('repair', 'x'.repeat(5000), { page: 'abc', detail: 'chi tiết' })
    const e = readLog()[0]
    expect(e.msg.length).toBeLessThanOrEqual(300)
    expect(e).toMatchObject({ kind: 'repair', page: 'abc', detail: 'chi tiết' })
  })

  it('Xoá làm trống cả bộ nhớ', () => {
    logEvent('error', 'a')
    clearLog()
    expect(readLog()).toEqual([])
    expect(localStorage.getItem(LOG_KEY)).toBeNull()
  })

  it('văn bản sao chép có thời gian, loại, trang', () => {
    logEvent('sync', 'Máy chủ chưa chạy migration', { page: 'p1' })
    expect(formatLog()).toMatch(/\d{4}-\d\d-\d\dT.* \[sync\] trang p1 Máy chủ chưa chạy migration/)
  })

  it('bắt window error và unhandledrejection', () => {
    installErrorLog()
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', error: new Error('boom') }))
    const ev = new Event('unhandledrejection') as Event & { reason?: unknown }
    ev.reason = new TypeError('hứa hẹn hỏng')
    window.dispatchEvent(ev)
    const kinds = readLog().map((e) => [e.kind, e.msg])
    expect(kinds).toContainEqual(['error', expect.stringContaining('boom')])
    expect(kinds).toContainEqual(['rejection', 'TypeError: hứa hẹn hỏng'])
  })

  it('thông báo sửa nội dung được gộp, không báo khi không có gì', () => {
    vi.useFakeTimers()
    const show = vi.fn()
    setNotice(show)
    noticeRepair(0, 'khi nhập')
    noticeRepair(2, 'khi nhập')
    noticeRepair(3, 'khi nhập')
    vi.advanceTimersByTime(1000)
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][0]).toMatch(/^Đã sửa 5 chỗ không hợp lệ khi nhập/)
    setNotice(null)
    vi.useRealTimers()
  })
})
