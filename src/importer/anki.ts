import type { JSONContent } from '@tiptap/react'
import type { Database, SqlJsStatic } from 'sql.js'
import { strFromU8, unzipSync } from 'fflate'
import { decompress as zstd } from 'fzstd'
import { nanoid } from 'nanoid'
import type { CardKind, CardState } from '@/lib/flashcards'
import { DAY, type Sched } from '@/review/fsrs'
import { htmlText, htmlToBlocks, toInline } from './html'
import { para, txt, type ImportPlan, type PlanMedia, type PlanPage, newId } from './model'

/* Anki .apkg / .colpkg → trang thẻ ghi nhớ của Mực.
 *  - Gói là zip: collection.anki21b (mới, nén zstd, lược đồ 18), collection.anki21 / .anki2 (cũ, lược đồ 11);
 *    `media` là JSON {"0": "tên.jpg"} (cũ) hoặc protobuf nén zstd (mới); tệp media đặt tên theo số.
 *  - Mỗi ghi chú (note) → một thẻ của Mực; các lượt ôn (card) của note thành lượt ôn anh em
 *    (ord 0 → '', thẻ ngược → 'r', chỗ trống thứ n → 'c<n>').
 *  - Mỗi deck → một trang, deck con (A::B) → trang con. Lịch ôn được giữ (FSRS nếu Anki có, không thì SM-2
 *    để `migrate` của Mực tự chuyển). */

/* ---------- Đọc protobuf tối thiểu (đủ cho media và cấu hình kiểu ghi chú) ---------- */

type PbVal = number | Uint8Array
function pbRead(buf: Uint8Array): [number, PbVal][] {
  const out: [number, PbVal][] = []
  let i = 0
  const varint = () => {
    let r = 0
    let mul = 1
    for (;;) {
      const b = buf[i++]
      r += (b & 0x7f) * mul
      if (!(b & 0x80) || i >= buf.length) return r
      mul *= 128
    }
  }
  while (i < buf.length) {
    const key = varint()
    const field = Math.floor(key / 8)
    const wire = key & 7
    if (wire === 0) out.push([field, varint()])
    else if (wire === 2) {
      const len = varint()
      out.push([field, buf.subarray(i, i + len)])
      i += len
    } else if (wire === 1) i += 8
    else if (wire === 5) i += 4
    else break
  }
  return out
}
const pbStr = (v: PbVal | undefined) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : '')
const pbGet = (fields: [number, PbVal][], n: number) => fields.find(([f]) => f === n)?.[1]

const isZstd = (b: Uint8Array) => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd
const unz = (b: Uint8Array) => (isZstd(b) ? zstd(b) : b)

/* ---------- Đọc bộ sưu tập ---------- */

interface Model {
  name: string
  cloze: boolean
  /** mẫu thẻ thứ 0 có ô gõ đáp án */
  typeIn: boolean
  fields: string[]
}

interface AnkiCard {
  id: number
  nid: number
  did: number
  ord: number
  type: number
  queue: number
  due: number
  ivl: number
  factor: number
  reps: number
  lapses: number
  flags: number
  data: string
}

function rows(db: Database, sql: string): unknown[][] {
  const r = db.exec(sql)
  return r[0]?.values ?? []
}
const hasTable = (db: Database, t: string) => rows(db, `select name from sqlite_master where type='table' and name='${t}'`).length > 0

export interface AnkiCollection {
  crt: number
  models: Map<number, Model>
  decks: Map<number, string[]>
  notes: { id: number; mid: number; flds: string[]; tags: string[] }[]
  cards: AnkiCard[]
  revlog: Map<number, { first: number; last: number }>
}

export function readCollection(db: Database): AnkiCollection {
  const crt = Number(rows(db, 'select crt from col')[0]?.[0] ?? 0)
  const models = new Map<number, Model>()
  const decks = new Map<number, string[]>()
  if (hasTable(db, 'notetypes')) {
    // lược đồ 18
    const fields = new Map<number, string[]>()
    for (const [ntid, ord, name] of rows(db, 'select ntid, ord, name from fields order by ntid, ord')) {
      const arr = fields.get(Number(ntid)) ?? []
      arr[Number(ord)] = String(name)
      fields.set(Number(ntid), arr)
    }
    const typeIn = new Set<number>()
    for (const [ntid, ord, config] of rows(db, 'select ntid, ord, config from templates')) {
      if (Number(ord) !== 0 || !(config instanceof Uint8Array)) continue
      if (pbStr(pbGet(pbRead(config), 1)).includes('{{type:')) typeIn.add(Number(ntid))
    }
    for (const [id, name, config] of rows(db, 'select id, name, config from notetypes')) {
      const kind = config instanceof Uint8Array ? pbGet(pbRead(config), 1) : 0
      models.set(Number(id), { name: String(name), cloze: kind === 1, typeIn: typeIn.has(Number(id)), fields: fields.get(Number(id)) ?? [] })
    }
    for (const [id, name] of rows(db, 'select id, name from decks')) decks.set(Number(id), String(name).split('\x1f'))
  } else {
    const [m, d] = rows(db, 'select models, decks from col')[0] ?? ['{}', '{}']
    const mj = JSON.parse(String(m || '{}')) as Record<string, { name: string; type: number; flds: { name: string; ord: number }[]; tmpls: { qfmt: string; ord: number }[] }>
    for (const [id, x] of Object.entries(mj)) {
      const flds = [...(x.flds ?? [])].sort((a, b) => a.ord - b.ord).map((f) => f.name)
      const t0 = (x.tmpls ?? []).find((t) => t.ord === 0)
      models.set(Number(id), { name: x.name, cloze: x.type === 1, typeIn: !!t0?.qfmt?.includes('{{type:'), fields: flds })
    }
    const dj = JSON.parse(String(d || '{}')) as Record<string, { name: string }>
    for (const [id, x] of Object.entries(dj)) decks.set(Number(id), x.name.split('::'))
  }
  const notes = rows(db, 'select id, mid, flds, tags from notes order by id').map(([id, mid, flds, tags]) => ({
    id: Number(id),
    mid: Number(mid),
    flds: String(flds ?? '').split('\x1f'),
    tags: String(tags ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean),
  }))
  const cards = rows(db, 'select id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, flags, data, odid, odue from cards order by id').map(
    ([id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, flags, data, odid, odue]) => ({
      id: Number(id),
      nid: Number(nid),
      // thẻ đang nằm trong deck lọc → trả về deck gốc
      did: Number(odid) || Number(did),
      ord: Number(ord),
      type: Number(type),
      queue: Number(queue),
      due: Number(odid) ? Number(odue) : Number(due),
      ivl: Number(ivl),
      factor: Number(factor),
      reps: Number(reps),
      lapses: Number(lapses),
      flags: Number(flags),
      data: String(data ?? ''),
    }),
  )
  const revlog = new Map<number, { first: number; last: number }>()
  if (hasTable(db, 'revlog'))
    for (const [cid, first, last] of rows(db, 'select cid, min(id), max(id) from revlog group by cid')) revlog.set(Number(cid), { first: Number(first), last: Number(last) })
  return { crt, models, decks, notes, cards, revlog }
}

/* ---------- Lịch ôn ---------- */

/** Lịch của một lượt ôn Anki theo kiểu Mực. null = thẻ mới chưa học (dùng lịch mặc định) */
export function schedFromAnki(c: AnkiCard, crt: number, rev?: { first: number; last: number }): Sched | null {
  const base: Sched = { due: 0, ivl: 0, ease: c.factor ? c.factor / 1000 : 2.5, reps: c.reps, lapses: c.lapses }
  const extra: Partial<Sched> = {}
  if (c.queue === -1) extra.susp = 1
  const flag = c.flags & 7
  if (flag >= 1 && flag <= 4) extra.flag = flag as 1 | 2 | 3 | 4
  if (c.type === 0) {
    const fresh = { due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, ...extra }
    return extra.susp || extra.flag ? fresh : null
  }
  // hạn: thẻ ôn / học lại theo ngày → số ngày kể từ ngày tạo bộ sưu tập; đang học trong ngày → giây unix
  const dayDue = (crt + c.due * 86400) * 1000
  const due = c.type === 2 || c.queue === 3 || c.queue === 2 ? dayDue : c.due * 1000
  const s: Sched = { ...base, due, ivl: c.type === 2 ? Math.max(1, c.ivl) : 0, ...extra }
  if (rev) s.fr = rev.first
  let fsrs: { s?: number; d?: number } = {}
  try {
    fsrs = c.data ? JSON.parse(c.data) : {}
  } catch {
    /* data hỏng → dùng SM-2 */
  }
  if (typeof fsrs.s === 'number' && typeof fsrs.d === 'number') {
    Object.assign(s, {
      v: 2,
      st: c.type as 1 | 2 | 3,
      s: Math.max(0.01, fsrs.s),
      d: Math.min(10, Math.max(1, fsrs.d)),
      step: 0,
      lr: rev?.last ?? (c.type === 2 ? due - s.ivl * DAY : Date.now()),
      fd: due,
    })
  } else if (rev) s.lr = rev.last
  return s
}

/* ---------- Dựng kế hoạch ---------- */

export interface ApkgFiles {
  collection: Uint8Array
  /** tên gốc → nội dung */
  media: Map<string, Uint8Array>
}

export function unpackApkg(bytes: Uint8Array): ApkgFiles {
  const zip = unzipSync(bytes)
  const col = zip['collection.anki21b'] ? zstd(zip['collection.anki21b']) : (zip['collection.anki21'] ?? zip['collection.anki2'])
  if (!col) throw new Error('Không thấy bộ sưu tập Anki trong tệp này (cần .apkg hoặc .colpkg).')
  const media = new Map<string, Uint8Array>()
  const raw = zip['media']
  if (raw) {
    let names: [string, string][] = []
    const plain = unz(raw)
    const asText = strFromU8(plain)
    if (asText.trimStart().startsWith('{')) names = Object.entries(JSON.parse(asText) as Record<string, string>)
    else
      pbRead(plain).forEach(([f, v], i) => {
        if (f !== 1 || !(v instanceof Uint8Array)) return
        const e = pbRead(v)
        const legacy = pbGet(e, 255)
        names.push([typeof legacy === 'number' ? String(legacy) : String(i), pbStr(pbGet(e, 1))])
      })
    for (const [k, name] of names) if (zip[k] && name) media.set(name, unz(zip[k]))
  }
  return { collection: col, media }
}

const CARD_ICON = '🗂️'

export function parseApkg(bytes: Uint8Array, SQL: SqlJsStatic, fileName = 'Anki'): ImportPlan {
  const { collection, media: files } = unpackApkg(bytes)
  const db = new SQL.Database(collection)
  let col: AnkiCollection
  try {
    col = readCollection(db)
  } finally {
    db.close()
  }
  return planFromCollection(col, files, fileName)
}

export function planFromCollection(col: AnkiCollection, files: Map<string, Uint8Array>, fileName: string): ImportPlan {
  const warnings: string[] = []
  const cardsByNote = new Map<number, AnkiCard[]>()
  for (const c of col.cards) {
    const arr = cardsByNote.get(c.nid) ?? []
    arr.push(c)
    cardsByNote.set(c.nid, arr)
  }

  // ghi chú → deck (deck của lượt ôn đầu tiên)
  const deckNotes = new Map<string, JSONContent[]>()
  const usedMedia = new Set<string>()
  let scheduled = 0
  let items = 0
  let missing = 0
  let notes = 0
  for (const note of col.notes) {
    const cards = (cardsByNote.get(note.id) ?? []).sort((a, b) => a.ord - b.ord)
    if (!cards.length) continue
    const model = col.models.get(note.mid)
    const path = col.decks.get(cards[0].did) ?? ['Anki']
    const { node, media, sched, count } = noteToCard(note, cards, model, col)
    if (!node) continue
    notes++
    items += count
    scheduled += sched
    media.forEach((m) => usedMedia.add(m))
    const key = path.join('\x1f')
    const arr = deckNotes.get(key) ?? []
    arr.push(node)
    deckNotes.set(key, arr)
  }

  // cây deck: mọi tiền tố của deck có thẻ
  const pages: PlanPage[] = []
  const pageOf = new Map<string, PlanPage>()
  const ensure = (path: string[]): PlanPage => {
    const key = path.join('\x1f')
    const hit = pageOf.get(key)
    if (hit) return hit
    const parent = path.length > 1 ? ensure(path.slice(0, -1)) : null
    const p: PlanPage = { id: newId(), parentId: parent?.id ?? null, kind: 'folder', title: path[path.length - 1] || 'Anki', icon: CARD_ICON }
    pageOf.set(key, p)
    pages.push(p)
    return p
  }
  for (const key of [...deckNotes.keys()].sort()) {
    const p = ensure(key.split('\x1f'))
    const cards = deckNotes.get(key)!
    p.kind = 'doc'
    p.cards = cards.length
    p.doc = { type: 'doc', content: [...cards, para()] }
  }
  // deck chỉ chứa deck con: vẫn là trang văn bản để mở được như một bộ thẻ
  for (const p of pages) if (p.kind === 'folder') p.doc = { type: 'doc', content: [para()] }
  for (const p of pages) p.kind = 'doc'

  // nhiều deck gốc → gom vào một trang mang tên tệp
  const roots = pages.filter((p) => !p.parentId)
  const title = fileName.replace(/\.(apkg|colpkg)$/i, '') || 'Anki'
  if (roots.length > 1) {
    const wrap: PlanPage = { id: newId(), parentId: null, kind: 'doc', title, icon: CARD_ICON, doc: { type: 'doc', content: [para()] } }
    roots.forEach((r) => (r.parentId = wrap.id))
    pages.unshift(wrap)
  }

  const media: Record<string, PlanMedia> = {}
  let images = 0
  let audio = 0
  for (const name of usedMedia) {
    const data = files.get(name)
    if (!data) {
      missing++
      continue
    }
    media[name] = { name, data }
    if (/\.(mp3|m4a|aac|wav|ogg|oga|opus|webm|flac)$/i.test(name)) audio++
    else images++
  }
  if (missing) warnings.push(`${missing} tệp ảnh/âm thanh được nhắc trong thẻ nhưng không có trong gói.`)
  if (!notes) warnings.push('Gói không có thẻ nào.')

  return { source: 'anki', title, pages, media, stats: { pages: pages.length, notes, cards: items, scheduled, images, audio }, warnings }
}

function noteToCard(
  note: AnkiCollection['notes'][number],
  cards: AnkiCard[],
  model: Model | undefined,
  col: AnkiCollection,
): { node: JSONContent | null; media: string[]; sched: number; count: number } {
  const flds = note.flds
  const cloze = model?.cloze ?? flds.some((f) => /\{\{c\d+::/.test(f))
  const front = htmlToBlocks(flds[0] ?? '')
  const backFields = flds.slice(1).filter((f) => htmlText(f) || /<img|\[sound:/i.test(f))
  const back = backFields.map((f) => htmlToBlocks(f))
  const { inline, media: frontMedia } = toInline(front.blocks)
  if (!inline.length && !frontMedia.length && !back.length) return { node: null, media: [], sched: 0, count: 0 }

  const ords = new Set(cards.map((c) => c.ord))
  const kind: CardKind = cloze ? 'cloze' : ords.has(1) ? 'reverse' : model?.typeIn ? 'type' : 'basic'
  const card: CardState = { id: nanoid(8), due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, kind }
  if (note.tags.length) card.tags = note.tags.map((t) => t.toLowerCase())
  let sched = 0
  const x: Record<string, Sched> = {}
  for (const c of cards) {
    const ord = cloze ? (c.ord === 0 ? '' : `c${c.ord + 1}`) : c.ord === 0 ? '' : c.ord === 1 && kind === 'reverse' ? 'r' : null
    if (ord === null) continue
    const s = schedFromAnki(c, col.crt, col.revlog.get(c.id))
    if (!s) continue
    if (s.reps || s.due) sched++
    if (ord) x[ord] = s
    else Object.assign(card, s)
  }
  if (Object.keys(x).length) card.x = x

  const summary = inline.length ? inline : [txt(htmlText(flds[0] ?? '') || '(ảnh)')]
  const body: JSONContent[] = [...frontMedia, ...back.flatMap((b) => b.blocks)]
  const count = cloze ? Math.max(1, cards.length) : kind === 'reverse' ? 2 : 1
  return {
    node: {
      type: 'details',
      attrs: { open: false, card },
      content: [
        { type: 'detailsSummary', content: summary },
        { type: 'detailsContent', content: body.length ? body : [para()] },
      ],
    },
    media: [...front.images, ...front.sounds, ...back.flatMap((b) => [...b.images, ...b.sounds])],
    sched,
    count,
  }
}
