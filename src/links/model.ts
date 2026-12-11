/* Liên kết (thuần, không đụng DB — dễ test)
 *
 * Một liên kết nối hai đầu mối bằng id mà KHÔNG di chuyển dữ liệu: "thư mục Family dùng bộ thẻ Từ vựng".
 * Nằm trong bảng items (kind 'link'), đồng bộ như việc/lịch. Id cố định theo (rel, from, to) → hai máy cùng
 * liên kết một cặp không sinh bản trùng; bỏ liên kết = deleted, liên kết lại = bật lại đúng bản ghi đó.
 *
 * `rel` cho biết loại quan hệ. Hiện có 'deck' (from = trang/thư mục/môn, to = trang/thư mục có thẻ). Sau này
 * việc cần làm, lịch, ghi âm chỉ cần thêm rel mới — lược đồ giữ nguyên.
 * Đầu mối đã xoá / ở thùng rác → liên kết tự ẩn (lọc lúc đọc, không sửa bản ghi), khôi phục thì hiện lại. */

export type LinkRel = 'deck'

export interface Link {
  id: string
  rel: LinkRel
  from: string
  to: string
  createdAt: number
}

export const linkIdFor = (rel: LinkRel, from: string, to: string) => `lnk-${rel}-${from}-${to}`

/** Liên kết còn hiệu lực: đúng loại, hai đầu còn sống, không tự trỏ vào mình, không trùng cặp */
export function liveLinks(raw: Iterable<Partial<Link> & { id: string }>, isLive: (id: string) => boolean, rel: LinkRel = 'deck'): Link[] {
  const out: Link[] = []
  const seen = new Set<string>()
  for (const l of raw) {
    if ((l.rel ?? 'deck') !== rel || !l.from || !l.to || l.from === l.to) continue
    const key = `${l.from}\u0000${l.to}`
    if (seen.has(key) || !isLive(l.from) || !isLive(l.to)) continue
    seen.add(key)
    out.push({ id: l.id, rel, from: l.from, to: l.to, createdAt: l.createdAt ?? 0 })
  }
  return out
}

/* ---------- Đồ thị bộ thẻ ----------
 * Bộ thẻ của một nơi = thẻ trong cây con của nó ∪ các bộ được liên kết vào bất kỳ nút nào trong cây con đó
 * (kể cả cây con của bộ được liên kết, và liên kết của chúng — bắc cầu). Coi liên kết from→to như "to là con
 * ảo của from": trang P thuộc bộ D khi đi NGƯỢC từ P qua cha thật hoặc qua liên kết mà gặp D.
 * Mỗi thẻ chỉ có một lần trong danh sách lượt ôn → dù tới được bằng nhiều đường cũng không đếm trùng. */

export interface DeckGraph {
  parentOf: (id: string) => string | null
  /** những nơi liên kết tới id (đầu from) */
  usedIn: (id: string) => string[]
  /** những bộ id liên kết tới (đầu to) */
  linked: (id: string) => string[]
  /** đường đi từ bộ `deck` xuống trang `pageId` (gồm cả hai đầu); rỗng nếu trang không thuộc bộ */
  pathTo: (deck: string, pageId: string) => string[]
  contains: (deck: string, pageId: string) => boolean
}

export function deckGraph(parentOf: (id: string) => string | null, links: readonly Pick<Link, 'from' | 'to'>[] = []): DeckGraph {
  const up = new Map<string, string[]>()
  const down = new Map<string, string[]>()
  for (const l of links) {
    if (l.from === l.to) continue
    const u = up.get(l.to) ?? (up.set(l.to, []), up.get(l.to)!)
    if (!u.includes(l.from)) u.push(l.from)
    const d = down.get(l.from) ?? (down.set(l.from, []), down.get(l.from)!)
    if (!d.includes(l.to)) d.push(l.to)
  }
  const cache = new Map<string, string[]>()
  const pathTo = (deck: string, pageId: string): string[] => {
    const key = `${deck}\u0000${pageId}`
    const hit = cache.get(key)
    if (hit) return hit
    // BFS đi lên (cha thật trước, rồi liên kết) → đường ngắn nhất; `seen` chặn chu trình
    const next = new Map<string, string | null>([[pageId, null]])
    const queue = [pageId]
    let found = false
    for (let i = 0; i < queue.length && !found; i++) {
      const cur = queue[i]
      if (cur === deck) {
        found = true
        break
      }
      const p = parentOf(cur)
      for (const u of p ? [p, ...(up.get(cur) ?? [])] : (up.get(cur) ?? [])) {
        if (next.has(u)) continue
        next.set(u, cur)
        queue.push(u)
      }
    }
    let path: string[] = []
    if (found || next.has(deck)) {
      path = [deck]
      for (let x = next.get(deck); x != null; x = next.get(x)) path.push(x)
    }
    cache.set(key, path)
    return path
  }
  return {
    parentOf,
    usedIn: (id) => up.get(id) ?? [],
    linked: (id) => down.get(id) ?? [],
    pathTo,
    contains: (deck, pageId) => pathTo(deck, pageId).length > 0,
  }
}

/** Có tạo chu trình không nếu thêm from→to (to đã chứa from) — vẫn cho phép, nhưng giao diện nên báo */
export const wouldCycle = (g: DeckGraph, from: string, to: string) => from === to || g.contains(to, from)

/* ---------- Danh sách bộ của một nơi (khu "Thẻ ôn tập" ở thư mục / môn) ---------- */

export interface PlaceDeck {
  id: string
  /** bộ được liên kết thẳng vào nơi này (bỏ liên kết được ở đây) */
  linked: boolean
  /** các bộ được liên kết vào bên trong bộ này (ở thư mục con) — để hiện "gồm cả …" */
  inner: string[]
}

/** Con trực tiếp (theo cây thật) rồi tới bộ liên kết thẳng vào nơi này. Chưa lọc theo số thẻ. */
export function placeDecks(place: string, pages: readonly { id: string; parentId: string | null; order: number; trashed?: 0 | 1; deleted?: 0 | 1 }[], links: readonly Pick<Link, 'from' | 'to'>[], g: DeckGraph): PlaceDeck[] {
  const kids = pages.filter((p) => p.parentId === place && !p.trashed && !p.deleted).sort((a, b) => a.order - b.order)
  const kidIds = new Set(kids.map((k) => k.id))
  const inner = new Map<string, string[]>()
  for (const l of links) {
    // nút con trực tiếp chứa đầu `from` theo cây thật
    let cur: string | null = l.from
    const seen = new Set<string>()
    while (cur && !seen.has(cur) && !kidIds.has(cur)) {
      seen.add(cur)
      cur = g.parentOf(cur)
    }
    if (cur && kidIds.has(cur)) inner.set(cur, [...(inner.get(cur) ?? []), l.to])
  }
  const out: PlaceDeck[] = kids.map((k) => ({ id: k.id, linked: false, inner: inner.get(k.id) ?? [] }))
  for (const to of g.linked(place)) if (!kidIds.has(to)) out.push({ id: to, linked: true, inner: [] })
  return out
}
