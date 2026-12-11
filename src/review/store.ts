import { useSyncExternalStore } from 'react'
import { validDoc } from '@/editor/validate'
import Dexie, { type Table } from 'dexie'
import type { JSONContent } from '@tiptap/react'
import { currentDbName, db, onDatabaseChange, type PageMeta } from '@/db'
import { collectCards, notifyCardsChanged, onCardsChanged, walkCards, type CardState, type CardKind } from '@/lib/flashcards'
import { notifyReplaced } from '@/lib/versions'
import { loadYdoc, yjsEnabled } from '@/sync/yflags'
import type { CardPatch } from '@/sync/ydoc'
import { readLocal, writeLocal } from '@/lib/app'
import { DEFAULT_PARAMS, dayNum, type Grade, type Params, type Sched } from './fsrs'
import { ALL, DEFAULT_LIMITS, buildQueue, countsOf, expand, withSched, type Counts, type Item, type Limits } from './model'

/* Phần chạm dữ liệu của Ôn tập:
 *  - đọc thẻ từ mọi trang → lượt ôn
 *  - GHI GỘP: mỗi lần chấm chỉ xếp một "bản vá" cho đúng thẻ đó; vài giây sau mới ghi một lần mỗi trang,
 *    vá lên nội dung MỚI NHẤT của trang → không ghi quá dày, không đè chỗ khác người dùng/máy khác vừa sửa
 *  - nhật ký ôn (thống kê) và cài đặt: chỉ trên máy này */

/* ---------- Cài đặt ---------- */

export interface ReviewSettings {
  retention: number
  newOrder: 'mix' | 'after' | 'before'
  autoSpeak: boolean
  /** giới hạn riêng từng bộ (id trang/thư mục, 'all', '#nhãn') */
  decks: Record<string, Partial<Limits>>
  /** thẻ mới học thêm hôm nay (Anki: “tăng giới hạn hôm nay”) */
  bonus?: Record<string, { day: number; n: number }>
}
const DEFAULT_SETTINGS: ReviewSettings = { retention: 0.9, newOrder: 'mix', autoSpeak: false, decks: {} }
const settingsKey = () => `fn:review:${currentDbName}`
let settingsCache: ReviewSettings | null = null
const settingsListeners = new Set<() => void>()

export function getSettings(): ReviewSettings {
  if (!settingsCache) settingsCache = { ...DEFAULT_SETTINGS, ...readLocal<Partial<ReviewSettings>>(settingsKey(), {}) }
  return settingsCache
}
export function setSettings(patch: Partial<ReviewSettings>) {
  settingsCache = { ...getSettings(), ...patch }
  writeLocal(settingsKey(), settingsCache)
  settingsListeners.forEach((l) => l())
  notifyCardsChanged()
}
export function useSettings(): ReviewSettings {
  return useSyncExternalStore(
    (l) => {
      settingsListeners.add(l)
      return () => settingsListeners.delete(l)
    },
    getSettings,
  )
}
export const limitsFor =
  (s: ReviewSettings, now = Date.now()) =>
  (deck: string): Limits => {
    const l = { ...DEFAULT_LIMITS, ...s.decks[deck] }
    // học thêm ở “Tất cả” nới mọi bộ; ở một bộ thì nới bộ đó
    const today = dayNum(now)
    const extra = [s.bonus?.[deck], deck !== ALL ? s.bonus?.[ALL] : undefined].reduce((n, b) => n + (b && b.day === today ? b.n : 0), 0)
    return extra ? { ...l, newPerDay: l.newPerDay + extra } : l
  }
/** Học thêm n thẻ mới hôm nay ở một bộ */
export function addBonus(deck: string, n: number) {
  const s = getSettings()
  const today = dayNum(Date.now())
  const cur = s.bonus?.[deck]
  setSettings({ bonus: { [deck]: { day: today, n: (cur?.day === today ? cur.n : 0) + n } } })
}
export const paramsOf = (s: ReviewSettings): Params => ({ ...DEFAULT_PARAMS, retention: s.retention })

onDatabaseChange(() => {
  settingsCache = null
  settingsListeners.forEach((l) => l())
})

/* ---------- Đọc thẻ ---------- */

export async function loadItems(): Promise<Item[]> {
  await flush()
  return (await collectCards()).flatMap(expand)
}

/** Bảng cha của trang (để dựng cây bộ thẻ) */
export const parentMap = (pages: PageMeta[] | undefined) => {
  const m = new Map((pages ?? []).map((p) => [p.id, p.parentId]))
  return (id: string) => m.get(id) ?? null
}

/* ---------- Ghi gộp ---------- */

type Patch = (c: CardState) => CardState
const pending = new Map<string, Map<string, Patch[]>>()
let timer: number | undefined
let firstAt = 0
const DEBOUNCE = 2500
const MAX_WAIT = 12_000

function queuePatch(pageId: string, cardId: string, patch: Patch) {
  const page = pending.get(pageId) ?? (pending.set(pageId, new Map()), pending.get(pageId)!)
  const list = page.get(cardId) ?? (page.set(cardId, []), page.get(cardId)!)
  list.push(patch)
  if (!firstAt) firstAt = Date.now()
  clearTimeout(timer)
  const wait = Math.max(0, Math.min(DEBOUNCE, firstAt + MAX_WAIT - Date.now()))
  timer = window.setTimeout(() => void flush(), wait)
}

/** Lịch mới của một lượt ôn */
export const queueSched = (it: Pick<Item, 'pageId' | 'cardId' | 'ord'>, s: Sched) => queuePatch(it.pageId, it.cardId, (c) => withSched(c, it.ord, s))
/** Đổi kiểu thẻ / nhãn (cả thẻ) */
export const queueNote = (pageId: string, cardId: string, patch: { kind?: CardKind; tags?: string[] }) =>
  queuePatch(pageId, cardId, (c) => {
    const n = { ...c, ...patch }
    if (patch.kind === 'basic') delete n.kind
    if (patch.tags && !patch.tags.length) delete n.tags
    return n
  })

let flushing: Promise<void> = Promise.resolve()
/** Ghi mọi bản vá đang chờ (mỗi trang một lần) */
export function flush(): Promise<void> {
  clearTimeout(timer)
  firstAt = 0
  if (!pending.size) return flushing
  const batch = new Map(pending)
  pending.clear()
  flushing = flushing.then(async () => {
    for (const [pageId, cards] of batch) {
      try {
        // Yjs: chỉ đổi thuộc tính `card` của đúng khối thẻ → máy khác đang sửa chữ trong trang không bị đè
        if (yjsEnabled()) {
          await (await loadYdoc()).mutateCards(pageId, cards as unknown as Map<string, CardPatch[]>)
          continue
        }
        const c = await db.contents.get(pageId)
        if (!c?.doc) continue
        const doc = structuredClone(c.doc)
        let hit = false
        walkCards(doc, (n) => {
          const patches = cards.get((n.attrs!.card as CardState).id)
          if (!patches) return
          n.attrs = { ...n.attrs, card: patches.reduce((acc, p) => p(acc), n.attrs!.card as CardState) }
          hit = true
        })
        if (hit) {
          await db.contents.update(pageId, { doc })
          notifyReplaced(pageId)
        }
      } catch (err) {
        console.warn('Không ghi được lịch ôn', err)
      }
    }
    notifyCardsChanged()
  })
  return flushing
}

if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void flush())
  window.addEventListener('pagehide', () => void flush())
}

/** Sửa nhanh nội dung thẻ (mặt trước: một dòng; mặt sau: các khối) */
export async function saveCardContent(pageId: string, cardId: string, front: JSONContent[], back: JSONContent[]) {
  await flush()
  let hit = false
  const edit = (doc: JSONContent) => {
    walkCards(doc, (n) => {
      if ((n.attrs!.card as CardState).id !== cardId) return
      const [summary, body] = n.content ?? []
      n.content = [
        { ...(summary ?? { type: 'detailsSummary' }), content: front },
        { ...(body ?? { type: 'detailsContent' }), content: back.length ? back : [{ type: 'paragraph' }] },
      ]
      hit = true
    })
    return hit ? doc : null
  }
  if (yjsEnabled()) {
    // Đọc từ Y.Doc (mới nhất), chỉ phần khác được ghi
    await (await loadYdoc()).updateDocJSON(pageId, edit)
    if (!hit) return false
  } else {
    const c = await db.contents.get(pageId)
    if (!c?.doc) return false
    const doc = edit(structuredClone(c.doc))
    if (!doc) return false
    await db.contents.update(pageId, { doc: await validDoc(doc, { pageId }) })
  }
  await db.pages.update(pageId, { updatedAt: Date.now() })
  notifyReplaced(pageId)
  notifyCardsChanged()
  return true
}

/* ---------- Nhật ký ôn (chỉ trên máy này) ---------- */

export interface LogRec {
  id?: number
  t: number
  key: string
  cardId: string
  pageId: string
  g: Grade
  /** trạng thái trước khi chấm */
  st: number
  /** khoảng cách sau khi chấm (ngày; 0 = đang học) */
  ivl: number
  /** thời gian suy nghĩ (ms) */
  ms: number
  /** ôn ngoài lịch */
  cram?: 1
}
class LogDB extends Dexie {
  logs!: Table<LogRec, number>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ logs: '++id, t, key' })
  }
}
let logDb: LogDB | null = null
const logs = () => {
  const name = `${currentDbName}-review`
  if (!logDb || logDb.name !== name) {
    logDb?.close()
    logDb = new LogDB(name)
  }
  return logDb.logs
}
const logListeners = new Set<() => void>()
export const onLogsChanged = (l: () => void) => (logListeners.add(l), () => void logListeners.delete(l))
export async function addLog(r: LogRec) {
  try {
    const id = await logs().add(r)
    logListeners.forEach((l) => l())
    return id
  } catch {
    return undefined
  }
}
export async function removeLog(id?: number) {
  if (id === undefined) return
  await logs()
    .delete(id)
    .catch(() => {})
  logListeners.forEach((l) => l())
}
export const logsSince = (t: number) =>
  logs()
    .where('t')
    .aboveOrEqual(t)
    .toArray()
    .catch(() => [] as LogRec[])

/* ---------- Số thẻ cần ôn (thanh bên, khu Tập trung) ---------- */

export async function dueCounts(deck = ALL, pages?: PageMeta[]): Promise<Counts> {
  const [items, metas] = await Promise.all([loadItems(), pages ? Promise.resolve(pages) : db.pages.toArray()])
  const s = getSettings()
  const graph = deck === ALL ? undefined : await (await import('@/links/store')).getDeckGraph(metas)
  return countsOf(buildQueue(items, { now: Date.now(), deck, parentOf: parentMap(metas), graph, limits: limitsFor(s) }))
}

/* Một lượt đếm dùng chung cho mọi nơi hiện số (thanh bên, Tập trung, Hôm nay): trước đây mỗi nơi tự đọc lại
 * mọi trang — mở app là đọc cả kho thẻ hai, ba lần cùng lúc. Lượt đang chạy thì gộp yêu cầu mới vào một lượt sau. */
let dueValue = 0
let dueRunning = false
let dueAgain = false
const dueSubs = new Set<() => void>()
function refreshDue() {
  if (dueRunning) {
    dueAgain = true
    return
  }
  dueRunning = true
  dueCounts()
    .then((c) => {
      const n = c.fresh + c.learning + c.review
      if (n !== dueValue) {
        dueValue = n
        dueSubs.forEach((l) => l())
      }
    })
    .catch(() => {})
    .finally(() => {
      dueRunning = false
      if (dueAgain) {
        dueAgain = false
        refreshDue()
      }
    })
}
let offDueWatch: (() => void) | null = null
function subscribeDue(l: () => void) {
  dueSubs.add(l)
  if (!offDueWatch) {
    const off = onCardsChanged(refreshDue)
    const t = window.setInterval(refreshDue, 5 * 60_000)
    const onVis = () => document.visibilityState === 'visible' && refreshDue()
    document.addEventListener('visibilitychange', onVis)
    offDueWatch = () => {
      off()
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }
  // như trước: nơi nào mới hiện số thì đếm lại (gộp nếu nhiều nơi cùng lúc)
  refreshDue()
  return () => {
    dueSubs.delete(l)
    if (!dueSubs.size) {
      offDueWatch?.()
      offDueWatch = null
    }
  }
}
onDatabaseChange(() => {
  dueValue = 0
  dueSubs.forEach((l) => l())
})

/** Tổng số lượt cần ôn hôm nay (mới + đang học + ôn), tự cập nhật */
export function useDueCount() {
  return useSyncExternalStore(subscribeDue, () => dueValue)
}

/* ---------- Phát âm (Web Speech, miễn phí, có sẵn trong trình duyệt) ---------- */

const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window
export function speak(text: string) {
  if (!canSpeak() || !text.trim()) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text.slice(0, 300))
  u.lang = VI.test(text) ? 'vi-VN' : 'en-US'
  const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').startsWith(u.lang.slice(0, 2)))
  if (voice) u.voice = voice
  u.rate = u.lang === 'en-US' ? 0.92 : 1
  synth.speak(u)
}
