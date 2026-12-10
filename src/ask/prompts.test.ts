import { describe, expect, it } from 'vitest'
import { MAX_URL, buildPrompt, chatUrl, savedProvider, saveProvider, suggestAction } from './prompts'

describe('Hỏi ChatGPT / Claude', () => {
  it('lời nhắc tiếng Việt kèm nội dung, ngữ cảnh, đề bài và yêu cầu thêm', () => {
    const p = buildPrompt('ielts', { text: 'Some people think...', title: 'Task 2', task: 'Discuss both views.', custom: 'chấm khắt khe' })
    expect(p).toMatch(/^Bạn là giám khảo IELTS Writing/)
    expect(p).toContain('Yêu cầu thêm của tôi: chấm khắt khe')
    expect(p).toContain('(Trích từ ghi chú “Task 2”.)')
    expect(p).toContain('Đề bài:\n"""\nDiscuss both views.\n"""')
    expect(p).toContain('Bài viết:\n"""\nSome people think...\n"""')
    expect(buildPrompt('speaking', { text: 'um I think' })).toContain('Bản phiên âm:')
    expect(buildPrompt('custom', { text: 'x', custom: 'So sánh bằng bảng' })).toMatch(/^So sánh bằng bảng\n\nNội dung:/)
  })

  it('đường dẫn ChatGPT/Claude; quá dài → mở chat trống, dùng clipboard', () => {
    expect(chatUrl('chatgpt', 'xin chào')).toEqual({ url: 'https://chatgpt.com/?q=xin%20ch%C3%A0o', viaClipboard: false })
    expect(chatUrl('claude', 'hi').url).toBe('https://claude.ai/new?q=hi')
    expect(chatUrl('claude', 'ă'.repeat(MAX_URL))).toEqual({ url: 'https://claude.ai/new', viaClipboard: true })
  })

  it('gợi ý hành động theo nội dung', () => {
    expect(suggestAction('I has went to school yesterday.')).toBe('grammar')
    expect(suggestAction(Array(150).fill('word').join(' '))).toBe('ielts')
    expect(suggestAction('Quang hợp là quá trình cây xanh tạo chất hữu cơ.')).toBe('explain')
  })

  it('nhớ lựa chọn dịch vụ', () => {
    expect(savedProvider()).toBe('chatgpt')
    saveProvider('claude')
    expect(savedProvider()).toBe('claude')
  })
})
