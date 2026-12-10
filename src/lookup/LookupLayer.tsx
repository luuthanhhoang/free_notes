import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, Copy, ExternalLink, Languages, Loader2, Search, Volume2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { modKey, openPage, toast, useRoute } from '@/lib/app'
import { Button } from '@/components/ui/button'
import { defineEn, isEnglishLike, sentenceAround, speak, type OnlineEntry } from './online'
import {
  LANGS,
  VIA_LABEL,
  googleTranslateUrl,
  isAbort,
  langLabel,
  looksVietnamese,
  pickTarget,
  preferredTarget,
  setPreferredTarget,
  translate,
  type Translation,
} from './translate'
import { addVocab, hasVocab, VOCAB_TYPES, type VocabType } from './vocab'

/* Tra cứu ở mọi nơi: bôi đen chữ → nút “Tra cứu” hiện dưới vùng chọn → bảng nghĩa,
 * phát âm, định nghĩa Anh–Anh, dịch câu và lưu thành thẻ ôn tập. */

type Req = { text: string; context?: string; rect?: DOMRect; id?: number }
let reqSeq = 0
const openers = new Set<(r: Req) => void>()
/** yêu cầu đến khi lớp tra cứu chưa gắn (nó gắn sau lần vẽ đầu) → giao lúc gắn */
let queued: Req | null = null
/** Mở bảng tra cứu từ nơi khác (bảng lệnh, phím tắt) */
export const openLookup = (text = '', context?: string) => {
  if (!openers.size) queued = { text, context }
  openers.forEach((l) => l({ text, context }))
}

/** đoạn dài hơn thì mở Google Dịch thay vì dịch trong bảng */
const MAX_SELECTION = 5000
const base = (code: string) => code.split('-')[0]

const SKIP = 'input, textarea, select, [contenteditable="false"] button, [data-no-lookup], [role="dialog"] [data-lookup-panel]'
const PARTICLES = /\b(up|out|off|on|down|in|over|away|back|through|into|around|about)$/i

function guessType(t: string): VocabType {
  const n = t.trim().split(/\s+/).length
  if (n === 1) return 'từ vựng'
  if (n === 2 && PARTICLES.test(t)) return 'phrasal verb'
  if (n >= 4) return 'chunk'
  return 'collocation'
}

export function LookupLayer() {
  const [pill, setPill] = useState<Req | null>(null)
  const [req, setReq] = useState<Req | null>(null)
  const route = useRoute()

  // Đổi trang / cuộn → bỏ nút cũ (vị trí không còn đúng)
  useEffect(() => {
    setPill(null)
    setReq(null)
  }, [route])
  useEffect(() => {
    const hide = (e: Event) => !(e.target as HTMLElement | null)?.closest?.('[data-lookup-panel]') && setPill(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [])

  // Theo dõi vùng chọn
  useEffect(() => {
    let t: number | undefined
    const check = () => {
      clearTimeout(t)
      t = window.setTimeout(() => {
        const sel = window.getSelection()
        const text = sel?.toString().replace(/[^\S\n]+/g, ' ').replace(/ *\n[\s]*/g, '\n').trim() ?? ''
        if (!sel || sel.isCollapsed || !text || text.length > MAX_SELECTION || !/\p{L}/u.test(text)) return setPill(null)
        const el = (sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : (sel.anchorNode as HTMLElement | null)) as HTMLElement | null
        if (!el || el.closest(SKIP) || el.closest('[data-lookup-panel]')) return setPill(null)
        const rect = sel.getRangeAt(0).getBoundingClientRect()
        if (!rect.width && !rect.height) return setPill(null)
        setPill({ text, rect, context: sentenceAround(sel) })
      }, 180)
    }
    document.addEventListener('selectionchange', check)
    return () => {
      document.removeEventListener('selectionchange', check)
      clearTimeout(t)
    }
  }, [])

  // Mở từ nơi khác + phím tắt ⌘⇧L
  useEffect(() => {
    const open = (r: Req) => {
      setPill(null)
      setReq({ ...r, id: ++reqSeq })
    }
    openers.add(open)
    if (queued) {
      open(queued)
      queued = null
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        const sel = window.getSelection()
        const text = sel?.toString().trim() ?? ''
        open({ text, context: sel && text ? sentenceAround(sel) : undefined, rect: text ? sel!.getRangeAt(0).getBoundingClientRect() : undefined })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      openers.delete(open)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <>
      {pill && !req && (
        <div
          data-no-lookup
          className="fixed z-[70] -translate-x-1/2 animate-in duration-150 fade-in-0 zoom-in-95"
          style={{ left: Math.min(window.innerWidth - 70, Math.max(70, pill.rect!.left + pill.rect!.width / 2)), top: Math.min(window.innerHeight - 44, pill.rect!.bottom + 8) }}
        >
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setReq({ ...pill, id: ++reqSeq })}
            className="flex h-8 items-center gap-1.5 rounded-full border bg-popover/95 px-3 text-[12.5px] font-medium text-popover-foreground shadow-pop backdrop-blur-md transition hover:border-ink/40 hover:text-ink"
            title={`Tra cứu (${modKey}⇧L)`}
          >
            {pill.text.split(/\s+/).length > 6 ? <Languages className="size-3.5 text-ink" /> : <BookOpen className="size-3.5 text-ink" />}
            {pill.text.split(/\s+/).length > 6 ? 'Dịch' : 'Tra cứu'}
          </button>
        </div>
      )}
      {req && <LookupPanel key={req.id} req={req} onClose={() => setReq(null)} />}
    </>
  )
}

/* ---------- Bảng tra cứu ---------- */

type TrState = Translation | null | 'error' | undefined

/** Dịch `text`, huỷ yêu cầu cũ khi `text`/`to` đổi hoặc bảng đóng */
function useTranslation(text: string | null, to: string): TrState {
  const [tr, setTr] = useState<TrState>(undefined)
  useEffect(() => {
    if (!text?.trim()) return setTr(null)
    const ctl = new AbortController()
    setTr(undefined)
    translate(text, { to, signal: ctl.signal }).then(
      (r) => setTr(r),
      (e) => !isAbort(e) && setTr('error'),
    )
    return () => ctl.abort()
  }, [text, to])
  return tr
}

function LookupPanel({ req, onClose }: { req: Req; onClose: () => void }) {
  const [query, setQuery] = useState(req.text)
  const [term, setTerm] = useState(req.text)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const mobile = window.innerWidth < 640

  const words = term.trim().split(/\s+/).filter(Boolean).length
  const isPhrase = words <= 5
  const long = term.length > 160
  const english = isEnglishLike(term)
  const [to, setTo] = useState(() => preferredTarget() ?? 'vi')

  const [online, setOnline] = useState<OnlineEntry | null | 'error' | undefined>(undefined)
  const tr = useTranslation(term, to)
  const [ctxOn, setCtxOn] = useState(false)
  const ctxTr = useTranslation(ctxOn ? (req.context ?? null) : null, to)

  useEffect(() => {
    if (!term.trim()) return
    let alive = true
    setOnline(undefined)
    setCtxOn(false)
    if (english && isPhrase && words <= 3) defineEn(term).then((r) => alive && setOnline(r), () => alive && setOnline('error'))
    else setOnline(null)
    return () => {
      alive = false
    }
  }, [term, english, isPhrase, words])

  // Đặt bảng cạnh vùng chọn, không tràn màn hình
  useLayoutEffect(() => {
    if (mobile) return
    const el = ref.current
    const w = long ? 448 : 384
    const h = el?.offsetHeight ?? 420
    const r = req.rect
    if (!r) return setPos({ left: (window.innerWidth - w) / 2, top: Math.max(16, window.innerHeight * 0.14) })
    const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2))
    const below = r.bottom + 10
    const top = below + h < window.innerHeight - 12 ? below : Math.max(12, r.top - h - 10)
    setPos({ left, top })
  }, [req.rect, mobile, long, online, tr])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [onClose])

  const go = (q: string) => {
    setQuery(q)
    setTerm(q)
  }
  const pickTo = (code: string) => {
    setTo(code)
    setPreferredTarget(code)
  }
  const done = tr && tr !== 'error' ? tr : null
  const from = done?.from ?? (english ? 'en' : looksVietnamese(term) ? 'vi' : 'auto')
  const shownTo = done?.to ?? pickTarget(from === 'auto' ? undefined : from, to)
  const ipa = online && online !== 'error' ? online.ipa : undefined
  const audio = online && online !== 'error' ? online.audio : undefined
  const firstMean = done && base(done.to) === 'vi' ? done.text : ''
  const canSpeak = from !== 'auto'

  return (
    <div
      ref={ref}
      data-lookup-panel
      data-no-lookup
      role="dialog"
      aria-label="Tra cứu"
      className={cn(
        'fixed z-[75] flex flex-col overflow-hidden border bg-popover text-popover-foreground shadow-float',
        mobile
          ? 'inset-x-0 bottom-0 max-h-[78dvh] rounded-t-3xl pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-bottom-8 duration-200'
          : cn('max-h-[min(600px,82vh)] rounded-2xl animate-in fade-in-0 zoom-in-95 duration-150', long ? 'w-[28rem]' : 'w-96'),
        !mobile && !pos && 'invisible',
      )}
      style={mobile ? undefined : { left: pos?.left, top: pos?.top }}
    >
      {mobile && <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/25" />}
      <form
        className="flex shrink-0 items-center gap-2 border-b px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (query.trim()) setTerm(query.trim())
        }}
      >
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus={!req.text}
          value={long ? '' : query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={long ? 'Tra từ khác…' : 'Tra từ, cụm từ hoặc dán một đoạn…'}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <button type="button" onClick={onClose} className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent" aria-label="Đóng">
          <X className="size-4" />
        </button>
      </form>

      {term.trim() ? (
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4">
          {/* Văn bản gốc */}
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {isPhrase ? (
                <h3 className="font-heading text-[1.6rem] leading-tight font-semibold break-words">{term}</h3>
              ) : (
                <p className={cn('text-[14px] leading-relaxed break-words text-foreground/85 whitespace-pre-line', long && 'line-clamp-4')}>{term}</p>
              )}
              {ipa && <div className="mt-0.5 font-mono text-[13px] text-muted-foreground">{ipa}</div>}
            </div>
            {canSpeak && (
              <button
                onClick={() => speak(term, audio, from)}
                className="mt-1 grid size-9 shrink-0 place-items-center rounded-full bg-ink-soft text-ink transition hover:scale-105 active:scale-95"
                aria-label="Nghe phát âm"
                title="Nghe phát âm"
              >
                <Volume2 className="size-4" />
              </button>
            )}
          </div>

          {/* Bản dịch */}
          <div className="mt-4">
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="eyebrow">{from === 'auto' ? 'Dịch' : `${langLabel(from)} →`}</span>
              <label className="relative inline-flex items-center">
                <span className="sr-only">Dịch sang</span>
                <select
                  value={shownTo}
                  onChange={(e) => pickTo(e.target.value)}
                  className="h-6 cursor-pointer appearance-none rounded-md bg-transparent pr-5 pl-1 text-[11px] font-medium tracking-wide text-foreground uppercase outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ink-soft"
                >
                  {LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1 size-3 text-muted-foreground" />
              </label>
              {done && (
                <div className="ml-auto flex items-center gap-0.5">
                  <IconBtn label="Nghe bản dịch" onClick={() => speak(done.text, undefined, done.to)}>
                    <Volume2 />
                  </IconBtn>
                  <IconBtn
                    label="Sao chép bản dịch"
                    onClick={() => navigator.clipboard?.writeText(done.text).then(() => toast('Đã sao chép bản dịch'), () => {})}
                  >
                    <Copy />
                  </IconBtn>
                </div>
              )}
            </div>
            {tr === undefined ? (
              <Skeleton lines={long ? 4 : 2} />
            ) : done ? (
              <p className={cn('leading-snug whitespace-pre-line', long ? 'text-[14px] leading-relaxed' : 'text-[15px]')}>{done.text}</p>
            ) : (
              <p className="text-[13px] leading-snug text-muted-foreground">
                {typeof navigator !== 'undefined' && navigator.onLine === false ? 'Đang ngoại tuyến nên chưa dịch được.' : 'Chưa dịch được lúc này.'} Bạn vẫn có thể mở đoạn này trong Google Dịch.
              </p>
            )}
            <a
              href={googleTranslateUrl(term, shownTo)}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-ink"
            >
              <ExternalLink className="size-3" /> Mở trong Google Dịch
            </a>
          </div>

          {/* Anh–Anh */}
          {online && online !== 'error' && online.meanings.length > 0 && (
            <Section title="Định nghĩa Anh–Anh">
              {online.meanings.slice(0, 3).map((m) => (
                <div key={m.pos}>
                  <span className="inline-block rounded-md bg-ink-soft px-1.5 py-px text-[11px] font-medium text-ink">{m.pos}</span>
                  <ol className="mt-1 space-y-1.5">
                    {m.senses.slice(0, 3).map((s, i) => (
                      <li key={i} className="flex gap-2 text-[13.5px] leading-snug">
                        <span className="mt-px text-[11px] text-muted-foreground tabular-nums">{i + 1}</span>
                        <span>
                          {s.def}
                          {s.ex && <span className="mt-0.5 block text-[12.5px] text-muted-foreground italic">“{s.ex}”</span>}
                        </span>
                      </li>
                    ))}
                  </ol>
                  {m.synonyms.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.synonyms.slice(0, 6).map((s) => (
                        <button key={s} onClick={() => go(s)} className="rounded-full border px-2 py-0.5 text-[11.5px] text-muted-foreground transition hover:border-ink/40 hover:text-ink">
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </Section>
          )}
          {online === undefined && english && isPhrase && words <= 3 && (
            <Section title="Định nghĩa Anh–Anh">
              <Skeleton />
            </Section>
          )}

          {/* Ngữ cảnh */}
          {req.context && req.context !== term && term === req.text && isPhrase && (
            <Section title="Trong câu">
              <p className="text-[13.5px] leading-relaxed text-foreground/85">
                <Highlight text={req.context} word={term} />
              </p>
              {ctxOn && ctxTr && ctxTr !== 'error' ? (
                <p className="text-[13px] leading-relaxed text-muted-foreground">{ctxTr.text}</p>
              ) : ctxOn && ctxTr !== undefined ? (
                <p className="text-xs text-muted-foreground">Chưa dịch được câu này.</p>
              ) : (
                <button onClick={() => setCtxOn(true)} className="flex items-center gap-1 text-xs text-ink hover:underline">
                  {ctxOn ? <Loader2 className="size-3 animate-spin" /> : <Languages className="size-3" />} Dịch cả câu
                </button>
              )}
            </Section>
          )}

          {english && isPhrase && <SaveCard key={term} term={term} mean={firstMean} ipa={ipa} pos={online && online !== 'error' ? online.meanings[0]?.pos : undefined} ex={term === req.text ? req.context : undefined} />}

          <p className="mt-4 text-[10.5px] leading-snug text-muted-foreground">
            Dịch: {done ? VIA_LABEL[done.via] : 'Google Dịch'}
            {online && online !== 'error' && online.meanings.length > 0 ? ' · Định nghĩa: Wiktionary (CC BY-SA) qua dictionaryapi.dev' : ''}
          </p>
        </div>
      ) : (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">Gõ từ hoặc dán đoạn cần dịch rồi nhấn Enter.</p>
      )}
    </div>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-3.5">
      {children}
    </button>
  )
}

function SaveCard({ term, mean: initial, ipa, pos, ex }: { term: string; mean: string; ipa?: string; pos?: string; ex?: string }) {
  const [type, setType] = useState<VocabType>(() => guessType(term))
  const [mean, setMean] = useState(initial)
  const [saved, setSaved] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const touched = useRef(false)
  useEffect(() => {
    if (!touched.current) setMean(initial)
  }, [initial])
  useEffect(() => {
    hasVocab(term).then(setSaved)
  }, [term])

  const save = useCallback(async () => {
    if (!mean.trim()) return
    setBusy(true)
    try {
      const id = await addVocab({ term, mean, type, ipa, pos, ex })
      setSaved(true)
      toast(`Đã lưu “${term}” vào Sổ từ vựng`, { label: 'Mở sổ', run: () => openPage(id) })
    } finally {
      setBusy(false)
    }
  }, [term, mean, type, ipa, pos, ex])

  if (saved)
    return (
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-700 dark:text-emerald-300">
        <Check className="size-4" /> Đã có trong Sổ từ vựng — sẽ xuất hiện khi Ôn tập
      </div>
    )
  return (
    <div className="mt-4 rounded-xl border bg-card p-3">
      <div className="eyebrow">Lưu thành thẻ ôn tập</div>
      <div className="mt-2 flex flex-wrap gap-1">
        {VOCAB_TYPES.map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={cn('rounded-full px-2.5 py-1 text-[11.5px] transition', type === t ? 'bg-ink text-ink-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}
          >
            {t}
          </button>
        ))}
      </div>
      <textarea aria-label="Nghĩa"
        value={mean}
        onChange={(e) => {
          touched.current = true
          setMean(e.target.value)
        }}
        rows={2}
        placeholder="Nghĩa / ghi chú của bạn…"
        className="mt-2 w-full resize-none rounded-lg border bg-background px-2.5 py-1.5 text-[13.5px] outline-none focus-visible:border-ink/40 focus-visible:ring-2 focus-visible:ring-ink-soft"
      />
      {ex && <p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground italic">Ví dụ: “{ex}”</p>}
      <Button className="mt-2 w-full rounded-xl" size="sm" onClick={save} disabled={busy || !mean.trim() || saved === null}>
        {busy ? <Loader2 className="animate-spin" /> : <BookOpen />} Lưu thẻ
      </Button>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <div className="mb-1.5 eyebrow">{title}</div>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

function Skeleton({ lines = 2 }: { lines?: number }) {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={cn('h-3.5 animate-pulse rounded bg-muted', i === lines - 1 ? 'w-3/5' : i % 2 ? 'w-11/12' : 'w-4/5')} />
      ))}
    </div>
  )
}

function Highlight({ text, word }: { text: string; word: string }) {
  const i = text.toLowerCase().indexOf(word.toLowerCase())
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-ink-soft px-0.5 text-ink">{text.slice(i, i + word.length)}</mark>
      {text.slice(i + word.length)}
    </>
  )
}
