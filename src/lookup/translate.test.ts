import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_MAX, chunkText, googleTranslateUrl, parseGoogle, pickTarget, translate } from './translate'

describe('parseGoogle', () => {
  it('ghép các đoạn dịch và lấy ngôn ngữ nguồn', () => {
    const json = [
      [
        ['Xin chào. ', 'Hello. ', null, null, 10],
        ['Bạn khoẻ không?', 'How are you?', null, null, 10],
      ],
      null,
      'en',
      null,
      null,
      null,
      1,
      [],
      [['en'], null, [1], ['en']],
    ]
    expect(parseGoogle(json)).toEqual({ text: 'Xin chào. Bạn khoẻ không?', from: 'en' })
  })

  it('giữ xuống dòng trong bản dịch, bỏ đoạn không phải chuỗi (phiên âm)', () => {
    const json = [[['Một\n', 'One\n'], ['Hai', 'Two'], [null, null, 'wʌn']], null, 'en']
    expect(parseGoogle(json)).toEqual({ text: 'Một\nHai', from: 'en' })
  })

  it('không có json[2] thì lấy từ khối nhận diện ngôn ngữ', () => {
    expect(parseGoogle([[['Hi', 'Chào']], null, null, null, null, null, null, null, [['vi']]])?.from).toBe('vi')
  })

  it('kết quả lạ hoặc rỗng → null', () => {
    expect(parseGoogle(null)).toBeNull()
    expect(parseGoogle({})).toBeNull()
    expect(parseGoogle([[]])).toBeNull()
    expect(parseGoogle([[['  ', 'x']]])).toBeNull()
  })
})

describe('chunkText', () => {
  const enc = (s: string) => encodeURIComponent(s).length

  it('đoạn ngắn giữ nguyên một phần', () => {
    expect(chunkText('Hello world.')).toEqual(['Hello world.'])
    expect(chunkText('')).toEqual([])
  })

  it('đoạn dài: mỗi phần vừa giới hạn đã mã hoá, ghép lại đúng văn bản gốc', () => {
    const text = Array.from({ length: 120 }, (_, i) => `Câu thứ ${i + 1} có dấu tiếng Việt để mã hoá dài hơn.`).join(' ') + '\n\nĐoạn hai! Thật không? Có.'
    const parts = chunkText(text)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.join('')).toBe(text)
    for (const p of parts) expect(enc(p)).toBeLessThanOrEqual(GOOGLE_MAX)
  })

  it('cắt ở ranh giới câu khi có thể', () => {
    const parts = chunkText('aaaa. bbbb. cccc.', 12, (s) => s.length)
    expect(parts).toEqual(['aaaa. bbbb. ', 'cccc.'])
  })

  it('câu quá dài thì cắt theo từ, từ quá dài thì cắt theo ký tự', () => {
    const parts = chunkText('một hai ba bốn năm sáu', 8, (s) => s.length)
    expect(parts.join('')).toBe('một hai ba bốn năm sáu')
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(8)
    const long = 'x'.repeat(25)
    const hard = chunkText(long, 10, (s) => s.length)
    expect(hard).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
  })

  it('không tách đôi ký tự ngoài BMP', () => {
    const parts = chunkText('😀'.repeat(5), 4, (s) => s.length)
    expect(parts.join('')).toBe('😀'.repeat(5))
    for (const p of parts) expect(p).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/)
  })
})

describe('pickTarget', () => {
  it('mặc định dịch sang tiếng Việt', () => {
    expect(pickTarget('en')).toBe('vi')
    expect(pickTarget(undefined)).toBe('vi')
  })
  it('nguồn tiếng Việt → tiếng Anh', () => {
    expect(pickTarget('vi')).toBe('en')
    expect(pickTarget('vi', 'vi')).toBe('en')
  })
  it('theo lựa chọn đã nhớ, trùng nguồn thì đổi', () => {
    expect(pickTarget('en', 'ja')).toBe('ja')
    expect(pickTarget('vi', 'ja')).toBe('ja')
    expect(pickTarget('ja', 'ja')).toBe('vi')
    expect(pickTarget('zh-TW', 'zh-CN')).toBe('vi')
  })
})

describe('googleTranslateUrl', () => {
  it('liên kết sâu tới translate.google.com', () => {
    const u = new URL(googleTranslateUrl('Hello & bye', 'vi'))
    expect(u.origin).toBe('https://translate.google.com')
    expect(Object.fromEntries(u.searchParams)).toEqual({ sl: 'auto', tl: 'vi', text: 'Hello & bye', op: 'translate' })
  })
})

describe('translate', () => {
  const google = (text: string, from: string) => new Response(JSON.stringify([[[text, 'x']], null, from]), { status: 200 })
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    localStorage.clear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('dùng Google, tự đổi đích khi nguồn là tiếng Việt, có bộ nhớ đệm', async () => {
    fetchMock.mockResolvedValueOnce(google('Good morning', 'vi'))
    const r = await translate('Chào buổi sáng')
    expect(r).toEqual({ text: 'Good morning', from: 'vi', to: 'en', via: 'google' })
    expect(String(fetchMock.mock.calls[0][0])).toContain('translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=')
    await translate('Chào buổi sáng')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('đoán sai nguồn (không dấu mà là tiếng Việt) → dịch lại sang tiếng Anh', async () => {
    fetchMock.mockResolvedValueOnce(google('xin chao ban', 'vi')).mockResolvedValueOnce(google('hello friend', 'vi'))
    const r = await translate('xin chao ban')
    expect(r).toMatchObject({ text: 'hello friend', to: 'en' })
    expect(String(fetchMock.mock.calls[1][0])).toContain('tl=en')
  })

  it('đoạn dài gửi nhiều yêu cầu rồi ghép theo đúng thứ tự', async () => {
    const text = Array.from({ length: 400 }, (_, i) => `Sentence number ${i}.`).join(' ')
    fetchMock.mockImplementation(async (url: string) => {
      const q = new URL(url).searchParams.get('q')!
      return google(`[${q.split(' ')[2]}…]`, 'en')
    })
    const r = await translate(text)
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1)
    for (const [u] of fetchMock.mock.calls) expect(String(u).length).toBeLessThan(4000)
    expect(r?.text.startsWith('[0.')).toBe(true)
  })

  it('Google lỗi → lùi về MyMemory, không ném lỗi', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response(JSON.stringify({ responseData: { translatedText: 'con mèo' } })))
    const r = await translate('the cat sat')
    expect(r).toEqual({ text: 'con mèo', from: 'en', to: 'vi', via: 'mymemory' })
    expect(String(fetchMock.mock.calls[1][0])).toContain('langpair=en%7Cvi')
  })

  it('mọi nguồn đều lỗi → null', async () => {
    fetchMock.mockResolvedValue(new Response('busy', { status: 429 }))
    expect(await translate('nothing works here')).toBeNull()
  })

  it('huỷ thì ném AbortError, không lùi nguồn khác', async () => {
    const ctl = new AbortController()
    fetchMock.mockImplementation((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))))
    const p = translate('cancel me please', { signal: ctl.signal })
    ctl.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
