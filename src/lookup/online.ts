/* Tra cứu trực tuyến, miễn phí, không cần khoá:
 *  - Định nghĩa Anh–Anh + phiên âm + phát âm: dictionaryapi.dev (dữ liệu Wiktionary, CC BY-SA)
 *  - Dịch: xem translate.ts (Google Dịch → trình dịch trong trình duyệt → MyMemory)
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

/* ---------- Đọc to ---------- */

const VOICE_LANG: Record<string, string> = { en: 'en-US', vi: 'vi-VN', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', ru: 'ru-RU', th: 'th-TH' }

/** Đọc to; `lang` là mã ngôn ngữ ('en', 'vi', 'zh-CN'…), mặc định tiếng Anh */
export function speak(text: string, audio?: string, lang = 'en') {
  if (audio) {
    new Audio(audio).play().catch(() => speak(text, undefined, lang))
    return
  }
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const tag = lang.includes('-') ? lang : (VOICE_LANG[lang] ?? lang)
  const pre = tag.split('-')[0]
  const u = new SpeechSynthesisUtterance(text)
  u.lang = tag
  u.rate = pre === 'en' ? 0.92 : 1
  const voices = speechSynthesis.getVoices()
  const v = voices.find((x) => x.lang === tag && /Samantha|Google|Natural|Linh/i.test(x.name)) ?? voices.find((x) => x.lang === tag) ?? voices.find((x) => x.lang.startsWith(pre))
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
