/* Dịch máy, miễn phí, không cần khoá:
 *  1. Google Dịch (endpoint web công khai translate.googleapis.com, client=gtx) — nguồn chính, tự nhận ngôn ngữ
 *  2. Trình dịch có sẵn trong Chrome (Translator API, chạy trên máy) — khi Google lỗi / bị chặn / ngoại tuyến
 *  3. MyMemory — lùi cuối cùng
 * Đoạn dài được chia nhỏ theo giới hạn độ dài URL; kết quả có bộ nhớ đệm; truyền `signal` để huỷ. */

export type Via = 'google' | 'browser' | 'mymemory'
export interface Translation {
  text: string
  /** ngôn ngữ nguồn đã nhận ra (mã ISO, ví dụ 'en', 'vi', 'zh-CN') */
  from: string
  to: string
  via: Via
}

/* ---------- Ngôn ngữ ---------- */

export const LANGS: { code: string; label: string }[] = [
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'en', label: 'Tiếng Anh' },
  { code: 'zh-CN', label: 'Tiếng Trung' },
  { code: 'ja', label: 'Tiếng Nhật' },
  { code: 'ko', label: 'Tiếng Hàn' },
  { code: 'fr', label: 'Tiếng Pháp' },
  { code: 'de', label: 'Tiếng Đức' },
  { code: 'es', label: 'Tiếng Tây Ban Nha' },
  { code: 'ru', label: 'Tiếng Nga' },
  { code: 'th', label: 'Tiếng Thái' },
]
export const langLabel = (code: string) => LANGS.find((l) => l.code === code || l.code.split('-')[0] === code.split('-')[0])?.label ?? code.toUpperCase()
const base = (code: string) => code.toLowerCase().split('-')[0]

const VI_MARKS = /[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i
/** Đoán nhanh trước khi gọi mạng: có dấu tiếng Việt → tiếng Việt */
export const looksVietnamese = (s: string) => VI_MARKS.test(s)

/** Ngôn ngữ đích: mặc định tiếng Việt (hoặc lựa chọn đã nhớ); trùng ngôn ngữ nguồn thì đổi — nguồn Việt → Anh, còn lại → Việt */
export function pickTarget(source: string | undefined, preferred?: string | null): string {
  const want = preferred || 'vi'
  if (!source || base(source) !== base(want)) return want
  return base(source) === 'vi' ? 'en' : 'vi'
}

const PREF_KEY = 'fn:translate-to'
export function preferredTarget(): string | null {
  try {
    return localStorage.getItem(PREF_KEY)
  } catch {
    return null
  }
}
export function setPreferredTarget(code: string) {
  try {
    localStorage.setItem(PREF_KEY, code)
  } catch {
    /* chế độ riêng tư: bỏ qua */
  }
}

/** Liên kết mở đúng đoạn này trên translate.google.com */
export function googleTranslateUrl(text: string, to = 'vi', from = 'auto'): string {
  const q = new URLSearchParams({ sl: from, tl: to, text: text.trim().slice(0, 5000), op: 'translate' })
  return `https://translate.google.com/?${q}`
}

/* ---------- Chia đoạn ---------- */

const encLen = (s: string) => encodeURIComponent(s).length
/** Giới hạn cho tham số q (đã mã hoá): URL GET dưới ~4K ký tự, xa mức 8K mà máy chủ/proxy thường chặn.
 *  Chữ Việt và khoảng trắng mã hoá dài gấp 3–9 lần nên phải đo sau khi mã hoá. */
export const GOOGLE_MAX = 3800

/** Chia văn bản thành các phần có `measure(part) <= max`, cắt ở ranh giới đoạn → câu → từ → ký tự.
 *  Ghép các phần lại (join '') đúng bằng văn bản gốc. */
export function chunkText(text: string, max = GOOGLE_MAX, measure: (s: string) => number = encLen): string[] {
  if (!text) return []
  if (measure(text) <= max) return [text]
  // đơn vị: từng câu (giữ khoảng trắng phía sau) và từng dòng
  const units = text.match(/[^\n.!?。！？]*(?:[.!?。！？]+["'”’)\]]*|\n|$)\s*/g)?.filter(Boolean) ?? [text]
  const out: string[] = []
  let cur = ''
  const push = (piece: string) => {
    if (cur && measure(cur + piece) > max) {
      out.push(cur)
      cur = ''
    }
    cur += piece
  }
  for (const u of units) {
    if (measure(u) <= max) {
      push(u)
      continue
    }
    // câu quá dài → theo từ
    for (const w of u.match(/\S+\s*|\s+/g) ?? [u]) {
      if (measure(w) <= max) {
        push(w)
        continue
      }
      // một “từ” quá dài → cắt theo ký tự (không tách cặp surrogate)
      for (const ch of Array.from(w)) push(ch)
    }
  }
  if (cur) out.push(cur)
  return out
}

/* ---------- Google ---------- */

/** Phân tích kết quả translate_a/single?dt=t: `[[["bản dịch","gốc",…],…], null, "en", …]` */
export function parseGoogle(json: unknown): { text: string; from: string } | null {
  if (!Array.isArray(json) || !Array.isArray(json[0])) return null
  const text = (json[0] as unknown[])
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
  if (!text.trim()) return null
  const from = typeof json[2] === 'string' ? json[2] : Array.isArray(json[8]) && Array.isArray(json[8][0]) && typeof json[8][0][0] === 'string' ? json[8][0][0] : 'auto'
  return { text, from }
}

const sleepAbort = (signal?: AbortSignal) =>
  new Promise<never>((_, rej) => {
    if (signal?.aborted) rej(signal.reason ?? abortError())
    signal?.addEventListener('abort', () => rej(signal.reason ?? abortError()), { once: true })
  })
const abortError = () => new DOMException('Đã huỷ', 'AbortError')
export const isAbort = (e: unknown) => (e as { name?: string })?.name === 'AbortError'

/** fetch có hạn giờ, tôn trọng signal bên ngoài */
async function fetchJson(url: string, ms: number, signal?: AbortSignal): Promise<unknown> {
  const ctl = new AbortController()
  const onAbort = () => ctl.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  const t = setTimeout(() => ctl.abort(new Error('timeout')), ms)
  try {
    const r = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return await r.json()
  } catch (e) {
    if (signal?.aborted) throw abortError()
    throw e
  } finally {
    clearTimeout(t)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** Chạy tối đa `n` việc cùng lúc, giữ thứ tự kết quả */
async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
  return out
}

/** Dịch từng phần, giữ khoảng trắng ở hai đầu mỗi phần để ghép lại đúng bố cục */
async function translateChunks(text: string, max: number, measure: (s: string) => number, one: (s: string) => Promise<{ text: string; from: string }>, conc = 3) {
  const parts = chunkText(text, max, measure)
  const res = await pool(parts, conc, async (p) => {
    const lead = p.match(/^\s*/)![0]
    const core = p.trim()
    const trail = core ? p.slice(lead.length + core.length) : ''
    if (!core) return { text: p, from: '' }
    const r = await one(core)
    return { text: lead + r.text.trim() + trail, from: r.from }
  })
  return { text: res.map((r) => r.text).join('').trim(), from: res.find((r) => r.from && r.from !== 'auto')?.from ?? 'auto' }
}

export async function googleTranslate(text: string, to: string, signal?: AbortSignal, from = 'auto') {
  return translateChunks(text, GOOGLE_MAX, encLen, async (q) => {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(q)}`
    const r = parseGoogle(await fetchJson(url, 8000, signal))
    if (!r) throw new Error('google: kết quả rỗng')
    return r
  })
}

/* ---------- Trình dịch trong trình duyệt (Chrome) ---------- */

interface BrowserTranslator {
  translate: (s: string) => Promise<string>
}
type TranslatorStatic = {
  availability: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>
  create: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<BrowserTranslator>
}
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])
const locals = new Map<string, Promise<BrowserTranslator | null>>()
function browserTranslator(from: string, to: string): Promise<BrowserTranslator | null> {
  const T = (globalThis as { Translator?: TranslatorStatic }).Translator
  if (!T) return Promise.resolve(null)
  const k = `${from}>${to}`
  if (!locals.has(k))
    locals.set(
      k,
      (async () => {
        try {
          // chỉ dùng khi gói ngôn ngữ đã có sẵn trên máy — không bắt người dùng chờ tải
          const a = await withTimeout(T.availability({ sourceLanguage: from, targetLanguage: to }), 1500)
          if (a !== 'available') return null
          return await withTimeout(T.create({ sourceLanguage: from, targetLanguage: to }), 2500)
        } catch {
          return null
        }
      })(),
    )
  return locals.get(k)!
}

/* ---------- Dịch (có lùi nguồn) ---------- */

const MAX_CACHE = 200
const cache = new Map<string, Translation>()
const remember = (k: string, v: Translation) => {
  cache.delete(k)
  cache.set(k, v)
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!)
  return v
}

export interface TranslateOpts {
  /** ngôn ngữ đích mong muốn; bỏ trống = lựa chọn đã nhớ hoặc tiếng Việt */
  to?: string
  signal?: AbortSignal
}

/** Dịch một đoạn bất kỳ độ dài. Trả về null nếu mọi nguồn đều không dịch được (không ném lỗi, trừ khi bị huỷ). */
export async function translate(input: string, opts: TranslateOpts = {}): Promise<Translation | null> {
  const text = input.replace(/[ \t]+\n/g, '\n').trim()
  if (!text) return null
  const want = opts.to ?? preferredTarget() ?? 'vi'
  const guess = looksVietnamese(text) ? 'vi' : undefined
  let to = pickTarget(guess, want)
  const key = (t: string) => `${t}\u0000${text}`
  const hit = cache.get(key(to))
  if (hit) return remember(key(to), hit)

  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  if (online) {
    try {
      let r = await googleTranslate(text, to, opts.signal)
      // nhận ra nguồn trùng đích (đoán sai) → dịch lại sang đích hợp lý
      const fixed = pickTarget(r.from, want)
      if (fixed !== to) {
        to = fixed
        const again = cache.get(key(to))
        if (again) return again
        r = await googleTranslate(text, to, opts.signal)
      }
      return remember(key(to), { text: r.text, from: r.from, to, via: 'google' })
    } catch (e) {
      if (isAbort(e) || opts.signal?.aborted) throw abortError()
      /* lùi về nguồn khác */
    }
  }

  const from = guess ?? 'en'
  to = pickTarget(from, want)
  const bt = await browserTranslator(from, base(to))
  if (opts.signal?.aborted) throw abortError()
  if (bt) {
    try {
      const out = await Promise.race([withTimeout(bt.translate(text), 8000), sleepAbort(opts.signal)])
      if (out?.trim()) return remember(key(to), { text: out.trim(), from, to, via: 'browser' })
    } catch (e) {
      if (isAbort(e)) throw e
    }
  }

  if (online) {
    try {
      const r = await translateChunks(
        text,
        480,
        (s) => new TextEncoder().encode(s).length,
        async (q) => {
          const j = (await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${from}%7C${to}`, 8000, opts.signal)) as {
            responseData?: { translatedText?: string }
            quotaFinished?: boolean
          }
          const out = j.responseData?.translatedText?.trim()
          if (!out || j.quotaFinished || /MYMEMORY WARNING|INVALID LANGUAGE PAIR/i.test(out)) throw new Error('mymemory')
          return { text: out, from }
        },
        1,
      )
      return remember(key(to), { text: r.text, from, to, via: 'mymemory' })
    } catch (e) {
      if (isAbort(e) || opts.signal?.aborted) throw abortError()
    }
  }
  return null
}

export const VIA_LABEL: Record<Via, string> = { google: 'Google Dịch', browser: 'trình dịch trong trình duyệt', mymemory: 'MyMemory' }
