import type { FocusSession, StudyEvent, Task, TaskList } from '@/lib/planner'

/* Phố Mực — mô hình thuần: mỗi phiên tập trung dựng một công trình trong khu phố của môn/việc đó.
 * Mọi thứ suy ra từ các phiên đã lưu (items kind 'focus'), không lưu thêm gì. */

const MIN = 60_000

/* ---------- Công trình ---------- */

export type BuildingKind =
  | 'house' // ~25 phút
  | 'shop' // ~45 phút: cửa hàng / quán
  | 'cafe'
  | 'bookshop'
  | 'school' // ~60 phút
  | 'station'
  | 'library' // ≥ 90 phút
  | 'clocktower'
  | 'observatory'
  | 'ruin' // bỏ dở

export type Tier = 0 | 1 | 2 | 3 | 4

export const BUILDING_NAMES: Record<BuildingKind, string> = {
  house: 'Nhà nhỏ',
  shop: 'Cửa hàng',
  cafe: 'Quán nước',
  bookshop: 'Hiệu sách',
  school: 'Trường học',
  station: 'Nhà ga',
  library: 'Thư viện',
  clocktower: 'Tháp đồng hồ',
  observatory: 'Đài thiên văn',
  ruin: 'Đống đổ nát',
}

/** Bậc công trình theo số phút tập trung thật */
export function tierOf(minutes: number): Tier {
  if (minutes >= 85) return 4
  if (minutes >= 55) return 3
  if (minutes >= 35) return 2
  return 1
}

/** Phút tập trung thật của phiên (trừ tạm dừng nếu có) */
export const focusedMinutes = (s: Pick<FocusSession, 'start' | 'end' | 'focused'>) => Math.max(0, Math.round((s.focused ?? s.end - s.start) / MIN))

/** Băm chuỗi ổn định (FNV-1a) — để chọn biến thể mà không cần random */
export function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Phong cách khu phố: công trình bậc 2/3/4 mang kiểu riêng */
export type DistrictStyle = 'classic' | 'letters' | 'science' | 'travel'
const STYLE_KINDS: Record<DistrictStyle, Record<2 | 3 | 4, BuildingKind[]>> = {
  classic: { 2: ['shop', 'cafe'], 3: ['school'], 4: ['library', 'clocktower'] },
  letters: { 2: ['bookshop', 'cafe'], 3: ['school'], 4: ['library'] },
  science: { 2: ['shop'], 3: ['school'], 4: ['observatory', 'clocktower'] },
  travel: { 2: ['cafe', 'shop'], 3: ['station'], 4: ['clocktower'] },
}
export const STYLES = Object.keys(STYLE_KINDS) as DistrictStyle[]

/** Công trình nào bị khoá theo cấp (xem progress.ts → REWARDS) — kiểu bị khoá thay bằng kiểu cơ bản */
export type Unlocked = (k: BuildingKind) => boolean

export function buildingFor(s: Pick<FocusSession, 'id' | 'start' | 'end' | 'focused' | 'result'>, style: DistrictStyle = 'classic', unlocked: Unlocked = () => true): BuildingKind {
  if (s.result === 'withered') return 'ruin'
  const t = tierOf(focusedMinutes(s))
  if (t === 1) return 'house'
  const opts = STYLE_KINDS[style][t as 2 | 3 | 4].filter(unlocked)
  const base: BuildingKind = t === 2 ? 'shop' : t === 3 ? 'school' : 'library'
  return opts.length ? opts[hash(s.id) % opts.length] : base
}

/* ---------- Khu phố (môn học) ---------- */

export interface District {
  key: string
  name: string
  color: string
  style: DistrictStyle
}

export interface Lookup {
  tasks?: Task[]
  lists?: TaskList[]
  events?: StudyEvent[]
}

/** Nối vào sau: Trang môn học có thể đăng ký bộ ánh xạ riêng (trả null để dùng cách mặc định) */
export type SubjectResolver = (s: FocusSession, look: Lookup) => { key: string; name: string; color?: string; style?: DistrictStyle } | null
let subjectResolver: SubjectResolver | null = null
export const setSubjectResolver = (r: SubjectResolver | null) => {
  subjectResolver = r
}

export const COMMON: District = { key: 'chung', name: 'Khu trung tâm', color: '#8a7f72', style: 'classic' }
const PALETTE = ['#2f80ed', '#16a34a', '#e0603a', '#9a7ad6', '#0ea5e9', '#d4a017', '#ec4899', '#64748b']

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')

/** Gợi ý phong cách theo tên môn (văn → hiệu sách, lý/hoá/toán → đài thiên văn, địa/ngoại ngữ → nhà ga) */
export function styleFor(name: string): DistrictStyle {
  const n = norm(name)
  if (/(văn|sử|đọc|viết|thơ|ngữ văn|literature|history)/.test(n)) return 'letters'
  if (/(địa|anh|tiếng|ngoại ngữ|english|nhật|hàn|trung|pháp|du lịch|geo)/.test(n)) return 'travel'
  if (/(toán|lý|vật lý|hoá|hóa|sinh|khoa học|tin|math|physics|chem|bio|code|lập trình)/.test(n)) return 'science'
  return STYLES[hash(n) % STYLES.length]
}

/**
 * Phiên thuộc khu phố nào:
 * 1. bộ ánh xạ môn học (nếu đã cắm vào)
 * 2. danh sách việc của việc đã gắn
 * 3. thẻ đầu tiên của việc
 * 4. buổi học (lịch)
 * 5. nhãn phiên
 * 6. khu trung tâm
 */
export function districtOf(s: FocusSession, look: Lookup = {}): District {
  const sub = subjectResolver?.(s, look)
  if (sub) return { key: 'm:' + sub.key, name: sub.name, color: sub.color ?? PALETTE[hash(sub.key) % PALETTE.length], style: sub.style ?? styleFor(sub.name) }
  const task = s.taskId ? look.tasks?.find((t) => t.id === s.taskId) : undefined
  const list = task?.listId ? look.lists?.find((l) => l.id === task.listId) : undefined
  if (list) return { key: 'l:' + list.id, name: list.name, color: list.color, style: styleFor(list.name) }
  const tag = task?.tags?.[0]
  if (tag) return mk('t:' + norm(tag), '#' + tag)
  const ev = s.eventId ? look.events?.find((e) => e.id === s.eventId) : undefined
  if (ev) return { key: 'e:' + norm(ev.title), name: ev.title, color: ev.color, style: styleFor(ev.title) }
  const label = task?.title ?? s.label
  if (label?.trim()) return mk('n:' + norm(label), label.trim())
  return COMMON
}
const mk = (key: string, name: string): District => ({ key, name, color: PALETTE[hash(key) % PALETTE.length], style: styleFor(name) })

/* ---------- Bản đồ: xếp chỗ ổn định, không chồng nhau ---------- */

/*
 * Lưới ô (lot). Đường chạy dọc/ngang mỗi BLOCK+1 ô, chia thành các khối 3×3 ô.
 * Khối (bx, by) gồm các ô x ∈ [bx·4, bx·4+2], y ∈ [by·4, by·4+2]; ô có x≡3 hoặc y≡3 (mod 4) là đường.
 * Sông chạy dọc theo cột khối RIVER_BX (cả khối đó là nước, đường đi qua thành cầu).
 * Khối (0,0) là công viên.
 * Phiên được xếp theo thứ tự thời gian: khu phố đầu tiên chiếm khối gần trung tâm nhất,
 * khi đầy thì nhận khối trống gần “khối nhà” của nó nhất → thêm phiên mới không làm xê dịch công trình cũ.
 */
export const BLOCK = 3
export const STRIDE = BLOCK + 1
export const RIVER_BX = 2
export const PARK: [number, number] = [0, 0]

/** Thứ tự ô trong một khối: giữa trước, rồi bốn góc, rồi bốn cạnh */
const LOT_ORDER: [number, number][] = [
  [1, 1],
  [0, 0],
  [2, 2],
  [2, 0],
  [0, 2],
  [1, 0],
  [0, 1],
  [2, 1],
  [1, 2],
]

/** Các khối theo vòng xoáy từ tâm (bỏ công viên và sông) */
export function spiral(n: number): [number, number][] {
  const out: [number, number][] = []
  for (let r = 0; out.length < n && r < 64; r++) {
    const ring: [number, number][] = []
    for (let bx = -r; bx <= r; bx++)
      for (let by = -r; by <= r; by++) if (Math.max(Math.abs(bx), Math.abs(by)) === r) ring.push([bx, by])
    // trong một vòng: gần tâm trước, rồi theo góc — xác định hoàn toàn
    ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]))
    for (const b of ring) if (!isReserved(b)) out.push(b)
  }
  return out.slice(0, n)
}
export const isReserved = ([bx, by]: [number, number]) => bx === RIVER_BX || (bx === PARK[0] && by === PARK[1])

export interface Placed {
  session: FocusSession
  district: District
  kind: BuildingKind
  /** toạ độ ô trên bản đồ */
  x: number
  y: number
}

export interface TownLayout {
  buildings: Placed[]
  /** khối của từng khu phố */
  blocks: { district: District; bx: number; by: number }[]
  districts: District[]
  /** khung bao (theo khối), đã gồm công viên và một vòng đệm */
  bounds: { minBx: number; maxBx: number; minBy: number; maxBy: number }
}

/** unlockedFor: kiểu công trình đã mở khoá TẠI THỜI ĐIỂM phiên đó kết thúc → công trình dựng rồi không đổi kiểu */
export function layoutTown(sessions: FocusSession[], look: Lookup = {}, unlockedFor: (s: FocusSession) => Unlocked = () => () => true): TownLayout {
  const sorted = sessions.slice().sort((a, b) => a.end - b.end || a.id.localeCompare(b.id))
  const free = spiral(400)
  const taken = new Set<string>()
  const byDistrict = new Map<string, { d: District; blocks: [number, number][]; used: number }>()
  const blocks: TownLayout['blocks'] = []
  const buildings: Placed[] = []

  const claim = (home: [number, number] | null): [number, number] => {
    let best: [number, number] | null = null
    let bestD = Infinity
    for (const b of free) {
      const k = b.join(',')
      if (taken.has(k)) continue
      if (!home) {
        best = b
        break
      }
      const dist = Math.abs(b[0] - home[0]) + Math.abs(b[1] - home[1])
      if (dist < bestD) {
        bestD = dist
        best = b
      }
    }
    if (!best) throw new Error('Phố đã kín chỗ')
    taken.add(best.join(','))
    return best
  }

  for (const s of sorted) {
    const d = districtOf(s, look)
    let e = byDistrict.get(d.key)
    if (!e) {
      e = { d, blocks: [], used: 0 }
      byDistrict.set(d.key, e)
    }
    const slot = e.used % (BLOCK * BLOCK)
    if (slot === 0) {
      const b = claim(e.blocks[0] ?? null)
      e.blocks.push(b)
      blocks.push({ district: e.d, bx: b[0], by: b[1] })
    }
    const [bx, by] = e.blocks[e.blocks.length - 1]
    const [lx, ly] = LOT_ORDER[slot]
    buildings.push({ session: s, district: e.d, kind: buildingFor(s, e.d.style, unlockedFor(s)), x: bx * STRIDE + lx, y: by * STRIDE + ly })
    e.used++
  }

  const all = [...blocks.map((b) => [b.bx, b.by]), PARK]
  const bounds = {
    minBx: Math.min(...all.map((b) => b[0]), -1),
    maxBx: Math.max(...all.map((b) => b[0]), RIVER_BX),
    minBy: Math.min(...all.map((b) => b[1]), -1),
    maxBy: Math.max(...all.map((b) => b[1]), 1),
  }
  return { buildings, blocks, districts: [...byDistrict.values()].map((e) => e.d), bounds }
}

/* ---------- Tháng, mùa, ngủ đông ---------- */

export const monthRange = (y: number, m: number) => ({ from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() })
export const sessionsInMonth = (sessions: FocusSession[], y: number, m: number) => {
  const { from, to } = monthRange(y, m)
  return sessions.filter((s) => s.end >= from && s.end < to)
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export const SEASON_NAMES: Record<Season, string> = { spring: 'Mùa xuân', summer: 'Mùa hạ', autumn: 'Mùa thu', winter: 'Mùa đông' }
/** Theo tháng (0 = tháng 1): xuân 1–3, hạ 4–6, thu 7–9, đông 10–12 */
export const seasonOf = (month: number): Season => (month <= 2 ? 'spring' : month <= 5 ? 'summer' : month <= 8 ? 'autumn' : 'winter')

/** Phố “ngủ đông” khi quá `days` ngày không có phiên nào hoàn thành — không mất gì, chỉ ngủ */
export function isDormant(sessions: FocusSession[], now = Date.now(), days = 3) {
  let last = 0
  for (const s of sessions) if (s.result === 'grown' && s.end > last) last = s.end
  return last > 0 && now - last > days * 86_400_000
}
