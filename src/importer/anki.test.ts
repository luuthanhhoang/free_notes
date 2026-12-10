import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { strToU8, zipSync } from 'fflate'
import type { JSONContent } from '@tiptap/react'
import type { CardState } from '@/lib/flashcards'
import { DAY } from '@/review/fsrs'
import { expand } from '@/review/model'
import { parseApkg, schedFromAnki } from './anki'
import { htmlToBlocks } from './html'
import { MEDIA } from './model'

let SQL: SqlJsStatic
beforeAll(async () => {
  const req = createRequire(import.meta.url)
  const wasm = readFileSync(req.resolve('sql.js/dist/sql-wasm.wasm'))
  SQL = await initSqlJs({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer })
})

/* ---------- Dựng gói Anki giả ---------- */

const CRT = Math.floor(new Date('2026-01-01T04:00:00+07:00').getTime() / 1000)
const NOW = Date.UTC(2026, 11, 10)

interface NoteSpec {
  id: number
  mid: number
  flds: string[]
  tags?: string
  cards: { ord: number; did: number; type?: number; queue?: number; due?: number; ivl?: number; factor?: number; reps?: number; lapses?: number; flags?: number; data?: string; odid?: number; odue?: number }[]
}

const BASIC = 1001
const REVERSE = 1002
const CLOZE = 1003

const notes: NoteSpec[] = [
  // thẻ mới, có ảnh + âm thanh ở mặt sau
  { id: 1, mid: BASIC, flds: ['<b>apple</b>', 'quả táo<br><img src="apple.jpg"> [sound:apple.mp3]'], tags: ' fruit Vocab ', cards: [{ ord: 0, did: 11 }] },
  // thẻ ôn (SM-2), có cờ đỏ
  { id: 2, mid: BASIC, flds: ['dog', 'con chó'], cards: [{ ord: 0, did: 11, type: 2, queue: 2, due: 300, ivl: 12, factor: 2300, reps: 5, lapses: 1, flags: 1 }] },
  // hai chiều: chiều thuận đã học (FSRS), chiều ngược bị tạm ngưng
  {
    id: 3,
    mid: REVERSE,
    flds: ['cat', 'con mèo'],
    cards: [
      { ord: 0, did: 12, type: 2, queue: 2, due: 320, ivl: 30, factor: 2500, reps: 7, data: '{"s":41.5,"d":4.2,"dr":0.9}' },
      { ord: 1, did: 12, type: 0, queue: -1 },
    ],
  },
  // cloze hai chỗ trống, chỗ thứ hai đang học trong ngày
  {
    id: 4,
    mid: CLOZE,
    flds: ['Thủ đô của {{c1::Pháp}} là {{c2::Paris::thành phố}}', 'Ghi chú thêm'],
    cards: [
      { ord: 0, did: 12, type: 0, queue: 0, due: 5 },
      { ord: 1, did: 12, type: 1, queue: 1, due: Math.floor(NOW / 1000) + 600, reps: 1 },
    ],
  },
  // thẻ đang nằm trong deck lọc → về deck gốc
  { id: 5, mid: BASIC, flds: ['bird', 'con chim'], cards: [{ ord: 0, did: 99, odid: 11, type: 2, queue: 2, due: 0, odue: 280, ivl: 4, reps: 2 }] },
]

const decks: Record<number, string[]> = { 1: ['Default'], 11: ['English', 'Animals'], 12: ['English', 'Mixed'], 99: ['Filtered'] }

function fillCommon(db: InstanceType<SqlJsStatic['Database']>) {
  db.run('create table notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld text, csum integer, flags integer, data text)')
  db.run(
    'create table cards (id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text)',
  )
  db.run('create table revlog (id integer primary key, cid integer, usn integer, ease integer, ivl integer, lastIvl integer, factor integer, time integer, type integer)')
  let cid = 100
  for (const n of notes) {
    db.run('insert into notes values (?,?,?,?,?,?,?,?,?,?,?)', [n.id, 'g' + n.id, n.mid, 0, 0, n.tags ?? '', n.flds.join('\x1f'), n.flds[0], 0, 0, ''])
    for (const c of n.cards) {
      const id = ++cid
      db.run('insert into cards values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [
        id,
        n.id,
        c.did,
        c.ord,
        0,
        0,
        c.type ?? 0,
        c.queue ?? 0,
        c.due ?? n.id,
        c.ivl ?? 0,
        c.factor ?? 0,
        c.reps ?? 0,
        c.lapses ?? 0,
        0,
        c.odue ?? 0,
        c.odid ?? 0,
        c.flags ?? 0,
        c.data ?? '',
      ])
      if (c.reps) {
        db.run('insert into revlog values (?,?,?,?,?,?,?,?,?)', [Date.UTC(2026, 0, 3) + id, id, 0, 3, 1, 0, 2500, 5000, 0])
        db.run('insert into revlog values (?,?,?,?,?,?,?,?,?)', [Date.UTC(2026, 5, 1) + id, id, 0, 3, 10, 1, 2500, 5000, 1])
      }
    }
  }
}

/** Bộ sưu tập kiểu cũ (lược đồ 11, collection.anki2) */
function legacyCollection(): Uint8Array {
  const db = new SQL.Database()
  db.run('create table col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text)')
  const models = {
    [BASIC]: { name: 'Basic', type: 0, flds: [{ name: 'Front', ord: 0 }, { name: 'Back', ord: 1 }], tmpls: [{ qfmt: '{{Front}}', ord: 0 }] },
    [REVERSE]: { name: 'Basic (and reversed card)', type: 0, flds: [{ name: 'Front', ord: 0 }, { name: 'Back', ord: 1 }], tmpls: [{ qfmt: '{{Front}}', ord: 0 }, { qfmt: '{{Back}}', ord: 1 }] },
    [CLOZE]: { name: 'Cloze', type: 1, flds: [{ name: 'Text', ord: 0 }, { name: 'Back Extra', ord: 1 }], tmpls: [{ qfmt: '{{cloze:Text}}', ord: 0 }] },
  }
  const dj = Object.fromEntries(Object.entries(decks).map(([id, path]) => [id, { id: Number(id), name: path.join('::') }]))
  db.run('insert into col values (1,?,0,0,11,0,0,0,?,?,?,?,?)', [CRT, '{}', JSON.stringify(models), JSON.stringify(dj), '{}', '{}'])
  fillCommon(db)
  const out = db.export()
  db.close()
  return out
}

/* protobuf tối thiểu để dựng dữ liệu kiểu mới */
const varint = (n: number) => {
  const out: number[] = []
  while (n > 127) {
    out.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return out
}
const pbBytes = (field: number, b: Uint8Array) => [...varint(field * 8 + 2), ...varint(b.length), ...b]
const pbInt = (field: number, v: number) => [...varint(field * 8), ...varint(v)]

/** Khung zstd chỉ gồm khối thô (không nén) — đủ để kiểm tra đường giải nén */
function zstdRaw(data: Uint8Array): Uint8Array {
  const out: number[] = [0x28, 0xb5, 0x2f, 0xfd, 0xa0, ...[0, 8, 16, 24].map((s) => (data.length >>> s) & 0xff)]
  const MAX = 128 * 1024
  for (let i = 0; i < data.length || i === 0; i += MAX) {
    const chunk = data.subarray(i, i + MAX)
    const last = i + MAX >= data.length ? 1 : 0
    const h = (chunk.length << 3) | last
    out.push(h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff, ...chunk)
    if (!data.length) break
  }
  return new Uint8Array(out)
}

/** Bộ sưu tập kiểu mới (lược đồ 18, collection.anki21b nén zstd) */
function modernCollection(): Uint8Array {
  const db = new SQL.Database()
  db.run('create table col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text)')
  db.run("insert into col values (1,?,0,0,18,0,0,0,'','','','','')", [CRT])
  db.run('create table notetypes (id integer primary key, name text, mtime_secs integer, usn integer, config blob)')
  db.run('create table fields (ntid integer, ord integer, name text, config blob)')
  db.run('create table templates (ntid integer, ord integer, name text, mtime_secs integer, usn integer, config blob)')
  db.run('create table decks (id integer primary key, name text, mtime_secs integer, usn integer, common blob, kind blob)')
  const nt = (id: number, name: string, kind: number, fields: string[], tmpls: string[]) => {
    db.run('insert into notetypes values (?,?,0,0,?)', [id, name, new Uint8Array(kind ? pbInt(1, kind) : [])])
    fields.forEach((f, i) => db.run('insert into fields values (?,?,?,?)', [id, i, f, new Uint8Array()]))
    tmpls.forEach((q, i) => db.run('insert into templates values (?,?,?,0,0,?)', [id, i, 'Card ' + (i + 1), new Uint8Array(pbBytes(1, strToU8(q)))]))
  }
  nt(BASIC, 'Basic', 0, ['Front', 'Back'], ['{{Front}}'])
  nt(REVERSE, 'Basic (and reversed card)', 0, ['Front', 'Back'], ['{{Front}}', '{{Back}}'])
  nt(CLOZE, 'Cloze', 1, ['Text', 'Back Extra'], ['{{cloze:Text}}'])
  for (const [id, path] of Object.entries(decks)) db.run('insert into decks values (?,?,0,0,?,?)', [Number(id), path.join('\x1f'), new Uint8Array(), new Uint8Array()])
  fillCommon(db)
  const out = db.export()
  db.close()
  return out
}

const IMG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
const SND = new Uint8Array([0x49, 0x44, 0x33, 9, 9])

function legacyApkg() {
  return zipSync({ 'collection.anki2': legacyCollection(), media: strToU8(JSON.stringify({ 0: 'apple.jpg', 1: 'apple.mp3' })), 0: IMG, 1: SND })
}
function modernApkg() {
  const entry = (name: string, size: number) => new Uint8Array([...pbBytes(1, strToU8(name)), ...pbInt(2, size)])
  const media = new Uint8Array([...pbBytes(1, entry('apple.jpg', IMG.length)), ...pbBytes(1, entry('apple.mp3', SND.length))])
  // bản mới kèm collection.anki2 "hãy cập nhật Anki" — phải bỏ qua
  const dummy = new SQL.Database()
  dummy.run('create table col (crt integer, models text, decks text)')
  dummy.run("insert into col values (0, '{}', '{}')")
  return zipSync({
    'collection.anki2': dummy.export(),
    'collection.anki21b': zstdRaw(modernCollection()),
    media: zstdRaw(media),
    0: zstdRaw(IMG),
    1: SND,
  })
}

/* ---------- Kiểm tra ---------- */

const cardsOf = (doc?: JSONContent) => (doc?.content ?? []).filter((n) => n.type === 'details')
const textOf = (nodes: JSONContent[] = []): string => nodes.map((n) => (n.text ?? '') + textOf(n.content)).join('')

describe.each([
  ['kiểu cũ (.anki2)', legacyApkg],
  ['kiểu mới (.anki21b + zstd)', modernApkg],
])('nhập Anki %s', (_name, build) => {
  it('deck → trang, deck con → trang con; đếm thẻ để xem trước', () => {
    const plan = parseApkg(build(), SQL, 'Tiếng Anh.apkg')
    const titles = plan.pages.map((p) => p.title)
    expect(titles).toEqual(['English', 'Animals', 'Mixed'])
    const [root, animals, mixed] = plan.pages
    expect(root.parentId).toBeNull()
    expect(animals.parentId).toBe(root.id)
    expect(mixed.parentId).toBe(root.id)
    expect(animals.cards).toBe(3)
    expect(mixed.cards).toBe(2)
    expect(plan.stats).toMatchObject({ pages: 3, notes: 5, cards: 7, images: 1, audio: 1 })
    expect(plan.stats.scheduled).toBe(4)
    expect(plan.warnings).toEqual([])
    expect(Object.keys(plan.media).sort()).toEqual(['apple.jpg', 'apple.mp3'])
    expect([...plan.media['apple.jpg'].data]).toEqual([...IMG])
  })

  it('trường: mặt trước/sau, định dạng, ảnh và âm thanh, nhãn', () => {
    const plan = parseApkg(build(), SQL)
    const animals = plan.pages.find((p) => p.title === 'Animals')!
    const [apple] = cardsOf(animals.doc)
    const [summary, body] = apple.content!
    expect(summary.content).toEqual([{ type: 'text', text: 'apple', marks: [{ type: 'bold' }] }])
    expect(body.content!.map((n) => n.type)).toEqual(['paragraph', 'image', 'audioBlock'])
    expect(textOf(body.content!.slice(0, 1))).toBe('quả táo')
    expect(body.content![1].attrs!.src).toBe(MEDIA + 'apple.jpg')
    expect(body.content![2].attrs!.memoId).toBe(MEDIA + 'apple.mp3')
    const card = apple.attrs!.card as CardState
    expect(card).toMatchObject({ kind: 'basic', due: 0, reps: 0, tags: ['fruit', 'vocab'] })
  })

  it('lịch ôn SM-2, cờ, deck lọc', () => {
    const plan = parseApkg(build(), SQL)
    const animals = plan.pages.find((p) => p.title === 'Animals')!
    const [, dog, bird] = cardsOf(animals.doc).map((n) => n.attrs!.card as CardState)
    expect(dog).toMatchObject({ due: (CRT + 300 * 86400) * 1000, ivl: 12, ease: 2.3, reps: 5, lapses: 1, flag: 1, fr: Date.UTC(2026, 0, 3) + 102, lr: Date.UTC(2026, 5, 1) + 102 })
    expect(bird).toMatchObject({ due: (CRT + 280 * 86400) * 1000, ivl: 4, reps: 2 })
    // Mực tự chuyển SM-2 sang FSRS khi ôn
    const [item] = expand({ pageId: 'x', card: dog, front: [], back: [] })
    expect(item.sched).toMatchObject({ v: 2, st: 2, s: 12 })
  })

  it('hai chiều + FSRS + tạm ngưng; cloze với chỗ trống anh em', () => {
    const plan = parseApkg(build(), SQL)
    const mixed = plan.pages.find((p) => p.title === 'Mixed')!
    const [cat, cloze] = cardsOf(mixed.doc)
    const c = cat.attrs!.card as CardState
    expect(c.kind).toBe('reverse')
    expect(c).toMatchObject({ v: 2, st: 2, s: 41.5, d: 4.2, ivl: 30, due: (CRT + 320 * 86400) * 1000 })
    expect(c.fd).toBe(c.due)
    expect(c.x?.r).toMatchObject({ susp: 1, reps: 0, due: 0 })
    const items = expand({ pageId: 'x', card: c, front: cat.content![0].content!, back: cat.content![1].content! })
    expect(items.map((i) => i.ord)).toEqual(['', 'r'])
    expect(items[0].sched.s).toBe(41.5) // giữ nguyên lịch FSRS

    const z = cloze.attrs!.card as CardState
    expect(z.kind).toBe('cloze')
    expect(textOf(cloze.content![0].content)).toBe('Thủ đô của {{c1::Pháp}} là {{c2::Paris::thành phố}}')
    expect(textOf(cloze.content![1].content)).toBe('Ghi chú thêm')
    expect(z.due).toBe(0)
    expect(z.x?.c2).toMatchObject({ reps: 1, ivl: 0, due: (Math.floor(NOW / 1000) + 600) * 1000 })
    const zi = expand({ pageId: 'x', card: z, front: cloze.content![0].content!, back: [] })
    expect(zi.map((i) => [i.ord, i.cloze])).toEqual([
      ['', 1],
      ['c2', 2],
    ])
    expect(zi[1].sched.st).toBe(1) // đang học
  })
})

describe('schedFromAnki', () => {
  const base = { id: 1, nid: 1, did: 1, ord: 0, type: 0, queue: 0, due: 0, ivl: 0, factor: 0, reps: 0, lapses: 0, flags: 0, data: '' }
  it('thẻ mới không có gì đặc biệt → null (lịch mặc định)', () => {
    expect(schedFromAnki(base, CRT)).toBeNull()
  })
  it('học lại (relearning) giữ số lần quên, hạn theo ngày', () => {
    const s = schedFromAnki({ ...base, type: 3, queue: 3, due: 10, ivl: 5, factor: 2100, reps: 9, lapses: 2 }, CRT)!
    expect(s).toMatchObject({ due: (CRT + 10 * 86400) * 1000, ivl: 0, lapses: 2, ease: 2.1 })
    const [it0] = expand({ pageId: 'x', card: { id: 'a', ...s }, front: [], back: [] })
    expect(it0.sched.st).toBe(3)
  })
  it('FSRS ôn: lr suy từ hạn và khoảng cách khi không có nhật ký', () => {
    const s = schedFromAnki({ ...base, type: 2, queue: 2, due: 100, ivl: 20, factor: 2500, reps: 4, data: '{"s":25,"d":6}' }, CRT)!
    expect(s.lr).toBe(s.due - 20 * DAY)
  })
})

describe('htmlToBlocks', () => {
  it('đoạn, danh sách, thực thể, bỏ style/script, liên kết an toàn', () => {
    const r = htmlToBlocks('<style>.x{}</style><div>A&nbsp;&amp; <i>b</i></div><ul><li>một</li><li>hai</li></ul><a href="javascript:x">c</a> <a href="https://x.y">d</a>')
    expect(r.blocks.map((b) => textOf(b.content))).toEqual(['A & b', '• một', '• hai', 'c d'])
    const last = r.blocks[3].content!
    expect(last.find((n) => n.text === 'd')?.marks).toEqual([{ type: 'link', attrs: { href: 'https://x.y' } }])
    expect(last.find((n) => n.text?.startsWith('c'))?.marks).toBeUndefined()
  })
})
