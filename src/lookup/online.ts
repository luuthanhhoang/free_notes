/* Tra cứu trực tuyến, miễn phí, không cần khoá:
 *  - Định nghĩa Anh–Anh + phiên âm + phát âm: dictionaryapi.dev (dữ liệu Wiktionary, CC BY-SA)
 *  - Dịch: trình dịch có sẵn trong trình duyệt (Chrome, chạy trên máy) → nếu không có thì MyMemory
 *  - Đọc to: Web Speech API của trình duyệt */

export interface Sense {
  def: string
  ex?: string
}
export interface Meaning {
  pos: string
  senses: Sense[]
  synonyms: string[]
}
export interface OnlineEntry {
  word: string
  ipa?: string
  audio?: string
  meanings: Meaning[]
}

const cache = new Map<string, Promise<unknown>>()
const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  if (!cache.has(key)) {
    const p = fn().catch((e) => {
      cache.delete(key)
      throw e
    })
    cache.set(key, p)
  }
  return cache.get(key) as Promise<T>
}

export function defineEn(word: string): Promise<OnlineEntry | null> {
  const w = word.trim().toLowerCase()
  return once('def:' + w, async () => {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`)
    if (r.status === 404) return null
    if (!r.ok) throw new Error('dict ' + r.status)
    const data = (await r.json()) as {
      word: string
      phonetic?: string
      phonetics?: { text?: string; audio?: string }[]
      meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[]; synonyms?: string[] }[]
    }[]
    const first = data[0]
    const phon = data.flatMap((d) => d.phonetics ?? [])
    const byPos = new Map<string, Meaning>()
    for (const d of data)
      for (const m of d.meanings) {
        const cur = byPos.get(m.partOfSpeech) ?? { pos: m.partOfSpeech, senses: [], synonyms: [] }
        cur.senses.push(...m.definitions.map((x) => ({ def: x.definition, ex: x.example })))
        cur.synonyms.push(...(m.synonyms ?? []), ...m.definitions.flatMap((x) => (x as { synonyms?: string[] }).synonyms ?? []))
        byPos.set(m.partOfSpeech, cur)
      }
    return {
      word: first.word,
      ipa: first.phonetic ?? phon.find((p) => p.text)?.text,
      audio: phon.find((p) => p.audio?.includes('-us'))?.audio || phon.find((p) => p.audio)?.audio || undefined,
      meanings: [...byPos.values()].map((m) => ({ ...m, synonyms: [...new Set(m.synonyms)].slice(0, 8) })),
    }
  })
}

/* ---------- Dịch ---------- */

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])

interface BrowserTranslator {
  translate: (s: string) => Promise<string>
}
type TranslatorStatic = {
  availability: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>
  create: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<BrowserTranslator>
}
let local: Promise<BrowserTranslator | null> | null = null
function browserTranslator(): Promise<BrowserTranslator | null> {
  const T = (globalThis as { Translator?: TranslatorStatic }).Translator
  if (!T) return Promise.resolve(null)
  local ??= (async () => {
    try {
      // Chỉ dùng khi gói ngôn ngữ đã có sẵn trên máy — không bắt người dùng chờ tải
      const a = await withTimeout(T.availability({ sourceLanguage: 'en', targetLanguage: 'vi' }), 1500)
      if (a !== 'available') return null
      return await withTimeout(T.create({ sourceLanguage: 'en', targetLanguage: 'vi' }), 2500)
    } catch {
      return null
    }
  })()
  return local
}

export interface Translation {
  text: string
  via: 'browser' | 'mymemory'
}

/** Dịch Anh → Việt (đoạn ngắn) */
export function translate(text: string): Promise<Translation | null> {
  const s = text.trim().slice(0, 500)
  if (!s) return Promise.resolve(null)
  return once('tr:' + s, async () => {
    const bt = await browserTranslator()
    if (bt) {
      try {
        return { text: await withTimeout(bt.translate(s), 4000), via: 'browser' as const }
      } catch {
        /* dùng dịch vụ trực tuyến */
      }
    }
    const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(s)}&langpair=en%7Cvi`)
    if (!r.ok) throw new Error('translate ' + r.status)
    const j = (await r.json()) as { responseData?: { translatedText?: string }; quotaFinished?: boolean }
    const out = j.responseData?.translatedText?.trim()
    if (!out || j.quotaFinished || /MYMEMORY WARNING/i.test(out)) return null
    return { text: out, via: 'mymemory' as const }
  })
}

/* ---------- Đọc to ---------- */

export function speak(text: string, audio?: string) {
  if (audio) {
    new Audio(audio).play().catch(() => speak(text))
    return
  }
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  u.rate = 0.92
  const v = speechSynthesis.getVoices().find((x) => x.lang === 'en-US' && /Samantha|Google|Natural/i.test(x.name)) ?? speechSynthesis.getVoices().find((x) => x.lang.startsWith('en'))
  if (v) u.voice = v
  speechSynthesis.speak(u)
}

/** Câu chứa vùng chọn — làm ví dụ cho thẻ */
export function sentenceAround(sel: Selection): string | undefined {
  const node = sel.anchorNode
  const block = (node?.nodeType === 3 ? node.parentElement : (node as HTMLElement | null))?.closest('p, li, td, th, h1, h2, h3, h4, h5, h6, dt, dd, blockquote, figcaption, div')
  const full = block?.textContent?.replace(/\s+/g, ' ').trim()
  const picked = sel.toString().trim()
  if (!full || !picked) return undefined
  const sentences = full.match(/[^.!?。]+[.!?。]?/g) ?? [full]
  const hit = sentences.find((s) => s.includes(picked))?.trim()
  return hit && hit.length <= 300 && hit !== picked ? hit : undefined
}

export const isEnglishLike = (s: string) => /^[\p{Script=Latin}\s'’\-.,!?;:()0-9]+$/u.test(s) && !/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(s)
