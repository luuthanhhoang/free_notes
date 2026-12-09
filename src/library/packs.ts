import { nanoid } from 'nanoid'
import type { JSONContent } from '@tiptap/react'
import { createPage, db, type DictEntry, type InstalledPack, type PackKind } from '@/db'
import { supabase } from '@/lib/supabase'
import { newCard, notifyCardsChanged, collectCards } from '@/lib/flashcards'

/* Gói thư viện: từ điển (tra ở mọi nơi), bộ thẻ (thành trang thẻ ghi nhớ), mẫu trang.
 * Cùng một định dạng cho gói có sẵn, gói cộng đồng và tệp tự nhập. */

export interface DictItem {
  term: string
  mean: string
  ipa?: string
  pos?: string
  ex?: string
}
export interface DeckItem {
  front: string
  back: string
  ex?: string
  /** từ vựng / collocation / idiom… */
  tag?: string
}
export type PackData = { entries: DictItem[] } | { cards: DeckItem[] } | { title: string; icon?: string; doc: JSONContent }

export interface Pack {
  id: string
  kind: PackKind
  title: string
  description: string
  lang?: string
  tags?: string[]
  author?: string
  icon?: string
  size: number
  installs?: number
  data?: PackData
}

export const KIND_LABEL: Record<PackKind, string> = { dictionary: 'Từ điển', deck: 'Bộ thẻ', template: 'Mẫu trang' }

export const sizeOf = (kind: PackKind, data: PackData) =>
  kind === 'dictionary' ? (data as { entries: DictItem[] }).entries.length : kind === 'deck' ? (data as { cards: DeckItem[] }).cards.length : 1

/* ---------- Dựng nội dung trang ---------- */

const text = (t: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
const para = (...c: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(c.length ? { content: c } : {}) })

/** Một thẻ ghi nhớ (khối thu gọn có `card`) */
export function cardNode(front: string, back: { mean: string; ipa?: string; ex?: string; tag?: string; pos?: string }): JSONContent {
  const body: JSONContent[] = []
  const head: JSONContent[] = []
  if (back.ipa) head.push(text(back.ipa + '  ', [{ type: 'code' }]))
  if (back.pos) head.push(text(back.pos + ' · ', [{ type: 'italic' }]))
  head.push(text(back.mean))
  body.push(para(...head))
  if (back.ex) body.push(para(text('“' + back.ex + '”', [{ type: 'italic' }])))
  return {
    type: 'details',
    attrs: { open: false, card: newCard() },
    content: [
      { type: 'detailsSummary', content: [text(front, [{ type: 'bold' }]), ...(back.tag ? [text('  ' + back.tag, [{ type: 'highlight' }])] : [])] },
      { type: 'detailsContent', content: body },
    ],
  }
}

/** Đổi mọi thẻ trong tài liệu về thẻ mới (khi chia sẻ / cài mẫu) */
function resetCards(doc: JSONContent): JSONContent {
  const walk = (n: JSONContent): JSONContent => ({
    ...n,
    ...(n.attrs?.card ? { attrs: { ...n.attrs, card: newCard() } } : {}),
    ...(n.content ? { content: n.content.map(walk) } : {}),
  })
  return walk(structuredClone(doc))
}

/* ---------- Cài / gỡ ---------- */

export async function installPack(pack: Pack & { data: PackData }, source: InstalledPack['source']): Promise<InstalledPack> {
  let pageId: string | undefined
  if (pack.kind === 'dictionary') {
    const entries = (pack.data as { entries: DictItem[] }).entries
    await db.dict.where('pack').equals(pack.id).delete()
    const rows: DictEntry[] = []
    entries.forEach((e, i) => {
      const term = e.term?.trim()
      if (!term || !e.mean?.trim()) return
      rows.push({ id: `${pack.id}:${i}`, pack: pack.id, w: term.toLowerCase(), term, ipa: e.ipa, pos: e.pos, mean: e.mean.trim(), ex: e.ex })
    })
    for (let i = 0; i < rows.length; i += 2000) await db.dict.bulkPut(rows.slice(i, i + 2000))
  } else if (pack.kind === 'deck') {
    const cards = (pack.data as { cards: DeckItem[] }).cards
    pageId = await createPage('doc', null, {
      title: pack.title,
      icon: pack.icon ?? '🗂️',
      doc: {
        type: 'doc',
        content: [
          { type: 'callout', attrs: { emoji: '💡' }, content: [para(text(pack.description || 'Bộ thẻ từ Thư viện.'), text(' Mở “Ôn tập” ở thanh bên để học theo lịch.'))] },
          ...cards.map((c) => cardNode(c.front, { mean: c.back, ex: c.ex, tag: c.tag })),
          para(),
        ],
      },
    })
    notifyCardsChanged()
  } else {
    const d = pack.data as { title: string; icon?: string; doc: JSONContent }
    pageId = await createPage('doc', null, { title: d.title || pack.title, icon: d.icon ?? pack.icon ?? '📄', doc: resetCards(d.doc) })
  }
  const rec: InstalledPack = {
    id: pack.id,
    kind: pack.kind,
    title: pack.title,
    description: pack.description,
    lang: pack.lang,
    author: pack.author,
    size: sizeOf(pack.kind, pack.data),
    installedAt: Date.now(),
    source,
    pageId,
  }
  await db.packs.put(rec)
  if (source === 'community') void supabase?.rpc('pack_installed', { pack_id: pack.id })
  return rec
}

/** Gỡ gói. Trang đã tạo từ bộ thẻ / mẫu là của bạn nên được giữ lại. */
export async function uninstallPack(id: string) {
  await db.dict.where('pack').equals(id).delete()
  await db.packs.delete(id)
}

/* ---------- Tra từ trên máy ---------- */

/** Các dạng gốc có thể của một từ tiếng Anh: studies → study, taken → take… */
export function lemmas(raw: string): string[] {
  const w = raw.toLowerCase().trim().replace(/[’']/g, "'").replace(/^[^\p{L}]+|[^\p{L}']+$/gu, '')
  const out = new Set([w])
  if (w.includes(' ')) return [...out]
  const add = (s: string) => s.length > 1 && out.add(s)
  if (w.endsWith("'s")) add(w.slice(0, -2))
  if (w.endsWith('ies')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('es')) add(w.slice(0, -2))
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1))
  if (w.endsWith('ied')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ed')) {
    add(w.slice(0, -2))
    add(w.slice(0, -1))
    if (/(.)\1ed$/.test(w)) add(w.slice(0, -3))
  }
  if (w.endsWith('ing')) {
    add(w.slice(0, -3))
    add(w.slice(0, -3) + 'e')
    if (/(.)\1ing$/.test(w)) add(w.slice(0, -4))
  }
  if (w.endsWith('ly')) add(w.slice(0, -2))
  if (w.endsWith('er')) add(w.slice(0, -2))
  if (w.endsWith('est')) add(w.slice(0, -3))
  return [...out]
}

export async function lookupLocal(raw: string): Promise<(DictEntry & { packTitle: string })[]> {
  if (!(await db.dict.count())) return []
  const rows = await db.dict.where('w').anyOf(lemmas(raw)).limit(30).toArray()
  if (!rows.length) return []
  const packs = new Map((await db.packs.toArray()).map((p) => [p.id, p.title]))
  return rows.map((r) => ({ ...r, packTitle: packs.get(r.pack) ?? '' }))
}

/* ---------- Nhập từ tệp ---------- */

/** CSV/TSV: cột 1 = từ/cụm (mặt trước), cột 2 = nghĩa, cột 3 = phiên âm, cột 4 = ví dụ. JSON: định dạng gói Mực. */
export async function parsePackFile(file: File, kind: 'dictionary' | 'deck'): Promise<Pack & { data: PackData }> {
  const raw = await file.text()
  const base = file.name.replace(/\.[^.]+$/, '')
  if (/\.json$/i.test(file.name)) {
    const j = JSON.parse(raw)
    if (j && j.kind && j.data) {
      const p = j as Pack & { data: PackData }
      return { ...p, id: 'file-' + nanoid(8), size: sizeOf(p.kind, p.data) }
    }
    const arr: Record<string, string>[] = Array.isArray(j) ? j : j.entries ?? j.cards ?? []
    return fromRows(arr.map((o) => [o.term ?? o.front ?? o.word ?? '', o.mean ?? o.back ?? o.meaning ?? '', o.ipa ?? '', o.ex ?? o.example ?? '']), kind, base)
  }
  const sep = /\.tsv$/i.test(file.name) || raw.split('\n', 1)[0].includes('\t') ? '\t' : ','
  const rows = raw
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => splitRow(l, sep))
  // bỏ dòng tiêu đề nếu có
  if (rows[0] && /^(term|word|front|từ|tu)$/i.test(rows[0][0]?.trim())) rows.shift()
  return fromRows(rows, kind, base)
}

function splitRow(line: string, sep: string): string[] {
  if (sep === '\t') return line.split('\t')
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === sep) out.push(cur), (cur = '')
    else cur += ch
  }
  out.push(cur)
  return out
}

function fromRows(rows: string[][], kind: 'dictionary' | 'deck', title: string): Pack & { data: PackData } {
  const clean = rows.map((r) => r.map((x) => (x ?? '').trim())).filter((r) => r[0] && r[1])
  if (!clean.length) throw new Error('Không tìm thấy dòng nào có đủ “từ” và “nghĩa”.')
  const data: PackData =
    kind === 'dictionary'
      ? { entries: clean.map(([term, mean, ipa, ex]) => ({ term, mean, ipa: ipa || undefined, ex: ex || undefined })) }
      : { cards: clean.map(([front, back, , ex]) => ({ front, back, ex: ex || undefined })) }
  return { id: 'file-' + nanoid(8), kind, title, description: `Nhập từ tệp · ${clean.length} mục`, size: clean.length, data }
}

/* ---------- Đóng góp từ trang của mình ---------- */

/** Bộ thẻ từ các thẻ ghi nhớ trong một trang */
export async function deckFromPage(pageId: string): Promise<{ cards: DeckItem[] }> {
  const all = (await collectCards()).filter((c) => c.pageId === pageId)
  const plain = (nodes: JSONContent[]): string => nodes.map((n) => (n.text ?? '') + (n.content ? plain(n.content) : '') + (n.type === 'paragraph' ? '\n' : '')).join('')
  return { cards: all.map((c) => ({ front: plain(c.front).trim(), back: plain(c.back).trim() })).filter((c) => c.front && c.back) }
}

export async function templateFromPage(pageId: string) {
  const [meta, c] = await Promise.all([db.pages.get(pageId), db.contents.get(pageId)])
  if (!meta || !c?.doc) throw new Error('Trang này không có nội dung văn bản.')
  return { title: meta.title, icon: meta.icon || undefined, doc: resetCards(c.doc) }
}

/* ---------- Thư viện cộng đồng (Supabase) ---------- */

const LIST_COLS = 'id, kind, title, description, lang, tags, author_name, size, installs, created_at, owner'

export interface CommunityPack extends Pack {
  owner: string
  createdAt: string
}

const fromRow = (r: Record<string, unknown>): CommunityPack => ({
  id: r.id as string,
  kind: r.kind as PackKind,
  title: r.title as string,
  description: (r.description as string) ?? '',
  lang: (r.lang as string) || undefined,
  tags: (r.tags as string[]) ?? [],
  author: (r.author_name as string) || 'Ẩn danh',
  size: (r.size as number) ?? 0,
  installs: (r.installs as number) ?? 0,
  owner: r.owner as string,
  createdAt: r.created_at as string,
})

export async function listCommunity(opts: { kind?: PackKind | 'all'; q?: string; sort?: 'popular' | 'new' } = {}): Promise<CommunityPack[]> {
  if (!supabase) return []
  let q = supabase.from('packs').select(LIST_COLS).eq('published', true).limit(60)
  if (opts.kind && opts.kind !== 'all') q = q.eq('kind', opts.kind)
  if (opts.q?.trim()) q = q.or(`title.ilike.%${opts.q.trim().replace(/[%,()]/g, ' ')}%,description.ilike.%${opts.q.trim().replace(/[%,()]/g, ' ')}%`)
  q = opts.sort === 'new' ? q.order('created_at', { ascending: false }) : q.order('installs', { ascending: false }).order('created_at', { ascending: false })
  const { data, error } = await q
  if (error) throw error
  return (data ?? []).map(fromRow)
}

export async function fetchPackData(id: string): Promise<PackData> {
  if (!supabase) throw new Error('Chưa kết nối máy chủ.')
  const { data, error } = await supabase.from('packs').select('data').eq('id', id).single()
  if (error) throw error
  return data.data as PackData
}

export async function publishPack(p: { kind: PackKind; title: string; description: string; lang?: string; tags?: string[]; author: string; data: PackData }) {
  if (!supabase) throw new Error('Cần đăng nhập để đóng góp lên Thư viện.')
  const id = nanoid(12)
  const { error } = await supabase.from('packs').insert({
    id,
    kind: p.kind,
    title: p.title.trim(),
    description: p.description.trim(),
    lang: p.lang ?? '',
    tags: p.tags ?? [],
    author_name: p.author,
    size: sizeOf(p.kind, p.data),
    data: p.data,
  })
  if (error) throw error
  return id
}

export async function deleteCommunityPack(id: string) {
  if (!supabase) return
  const { error } = await supabase.from('packs').delete().eq('id', id)
  if (error) throw error
}
