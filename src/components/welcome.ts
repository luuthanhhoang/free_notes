/* Thẻ chào lần đầu ở trang chủ — phần logic thuần (không đụng DB, dễ test).
 *
 * Khi nào hiện: kho mới (khách mới hoặc tài khoản mới, chưa có trang nào của người dùng).
 *  - Lúc tạo trang hướng dẫn lần đầu (seed.ts) → ghi `started` cho kho đó: chắc chắn là kho mới, và với tài khoản
 *    thì việc này chỉ xảy ra SAU lần đồng bộ đầu → không nhầm kho đang kéo dữ liệu về là kho trống.
 *  - Kho đã có trang hướng dẫn từ trước bản này nhưng ngoài nó ra chưa có gì → cũng coi là mới (bắt đầu từ đó).
 *  - Đã bấm Ẩn → không bao giờ hiện lại ở kho đó.
 * Một khi đã bắt đầu, thẻ vẫn hiện khi người dùng làm từng bước (kho hết trống) để thấy bước nào xong. */

export interface WelcomeState {
  /** lúc bắt đầu hiện thẻ chào */
  started?: number
  /** lúc bấm Ẩn */
  dismissed?: number
  /** đã mở sổ viết tay từ thẻ chào */
  notebook?: number
}

export interface PageFact {
  id: string
  parentId: string | null
  kind: string
  title: string
  trashed?: 0 | 1
  deleted?: 0 | 1
}

export const SEED_TITLE = 'Bắt đầu với Mực'
export const SEED_NOTEBOOK = 'Sổ nháp'

/** Các trang do Mực tạo sẵn (trang hướng dẫn + sổ nháp). Có id đã lưu thì dùng; kho cũ thì nhận theo tên và vị trí. */
export function seedIds(pages: readonly PageFact[], stored: readonly string[] = []): Set<string> {
  const ids = new Set(stored)
  for (const p of pages) if (!p.parentId && p.kind === 'doc' && p.title === SEED_TITLE) ids.add(p.id)
  for (const p of pages) if (p.parentId && ids.has(p.parentId) && p.kind === 'notebook' && p.title === SEED_NOTEBOOK) ids.add(p.id)
  return ids
}

const alive = (p: PageFact) => !p.trashed && !p.deleted

/** Trang của chính người dùng (bỏ trang hướng dẫn, sổ nháp, thứ đã xoá) */
export function userPages<P extends PageFact>(pages: readonly P[], seeds: Set<string>): P[] {
  return pages.filter((p) => alive(p) && !seeds.has(p.id))
}

/** Kho mới: có trang hướng dẫn của Mực nhưng ngoài nó ra chưa có gì. Kho rỗng hẳn (đang kéo dữ liệu về) KHÔNG tính. */
export function isFreshVault(pages: readonly PageFact[], seeds: Set<string>): boolean {
  return pages.some((p) => alive(p) && seeds.has(p.id)) && userPages(pages, seeds).length === 0
}

/** Hiện thẻ chào không; `start` = lần đầu thấy kho mới → lưu `started` để thẻ ở lại khi người dùng bắt đầu tạo đồ */
export function welcomeVisibility(state: WelcomeState, fresh: boolean): { show: boolean; start: boolean } {
  if (state.dismissed) return { show: false, start: false }
  if (state.started) return { show: true, start: false }
  return fresh ? { show: true, start: true } : { show: false, start: false }
}

export interface WelcomeFacts {
  /** số không gian còn hiệu lực */
  spaces: number
  /** số thẻ ghi nhớ trong các trang còn sống */
  cards: number
  pages: readonly PageFact[]
  seeds: Set<string>
}

export interface WelcomeSteps {
  space: boolean
  deck: boolean
  notebook: boolean
}

/** Bước nào đã xong — tự đánh dấu theo dữ liệu, không cần người dùng tích */
export function welcomeSteps(f: WelcomeFacts, state: WelcomeState): WelcomeSteps {
  return {
    space: f.spaces > 0,
    deck: f.cards > 0,
    notebook: !!state.notebook || userPages(f.pages, f.seeds).some((p) => p.kind === 'notebook'),
  }
}

export const allDone = (s: WelcomeSteps) => s.space && s.deck && s.notebook

export const welcomeKey = (dbName: string) => `fn:welcome:${dbName}`
export const seedKey = (dbName: string) => `fn:seed-ids:${dbName}`

/** Id trang hướng dẫn đã lưu. Không dùng readLocal (chỉ hợp với đối tượng: nó gộp mảng thành {0:…,1:…}) */
export function readSeedIds(raw: string | null): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
