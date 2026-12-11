import { describe, expect, it } from 'vitest'
import { allDone, isFreshVault, readSeedIds, seedIds, userPages, welcomeSteps, welcomeVisibility, type PageFact } from './welcome'

const pg = (id: string, parentId: string | null, kind = 'doc', title = id, extra: Partial<PageFact> = {}): PageFact => ({ id, parentId, kind, title, ...extra })
const seed = [pg('w', null, 'doc', 'Bắt đầu với Mực'), pg('nb', 'w', 'notebook', 'Sổ nháp')]

describe('nhận trang tạo sẵn', () => {
  it('nhận theo tên và vị trí khi kho cũ chưa lưu id', () => {
    expect([...seedIds(seed)].sort()).toEqual(['nb', 'w'])
  })
  it('“Sổ nháp” của người dùng ở chỗ khác không phải trang tạo sẵn', () => {
    const s = seedIds([...seed, pg('mine', null, 'notebook', 'Sổ nháp')])
    expect(s.has('mine')).toBe(false)
  })
  it('id đã lưu được dùng dù trang đã đổi tên', () => {
    const s = seedIds([pg('w', null, 'doc', 'Đã đổi tên')], ['w'])
    expect(s.has('w')).toBe(true)
  })
})

describe('kho mới', () => {
  it('chỉ có trang tạo sẵn → mới', () => {
    expect(isFreshVault(seed, seedIds(seed))).toBe(true)
  })
  it('kho rỗng hẳn (tài khoản đang kéo dữ liệu về) → chưa coi là mới', () => {
    expect(isFreshVault([], new Set())).toBe(false)
  })
  it('có trang của người dùng → không mới', () => {
    const pages = [...seed, pg('a', null)]
    expect(isFreshVault(pages, seedIds(pages))).toBe(false)
  })
  it('trang của người dùng nằm trong thùng rác thì không tính', () => {
    const pages = [...seed, pg('a', null, 'doc', 'a', { trashed: 1 })]
    expect(isFreshVault(pages, seedIds(pages))).toBe(true)
  })
  it('userPages bỏ trang tạo sẵn và trang đã xoá', () => {
    const pages = [...seed, pg('a', null), pg('b', null, 'doc', 'b', { deleted: 1 })]
    expect(userPages(pages, seedIds(pages)).map((p) => p.id)).toEqual(['a'])
  })
})

describe('điều kiện hiện thẻ chào', () => {
  it('kho mới, chưa bắt đầu → hiện và lưu bắt đầu', () => {
    expect(welcomeVisibility({}, true)).toEqual({ show: true, start: true })
  })
  it('kho cũ, chưa bắt đầu → không hiện', () => {
    expect(welcomeVisibility({}, false)).toEqual({ show: false, start: false })
  })
  it('đã bắt đầu → vẫn hiện khi kho hết trống (đang làm các bước)', () => {
    expect(welcomeVisibility({ started: 1 }, false)).toEqual({ show: true, start: false })
  })
  it('đã ẩn → không bao giờ hiện lại, kể cả kho trống', () => {
    expect(welcomeVisibility({ started: 1, dismissed: 2 }, true).show).toBe(false)
    expect(welcomeVisibility({ dismissed: 2 }, true).show).toBe(false)
  })
})

describe('bước đã xong', () => {
  const seeds = seedIds(seed)
  it('chưa làm gì → chưa bước nào xong', () => {
    const s = welcomeSteps({ spaces: 0, cards: 0, pages: seed, seeds }, {})
    expect(s).toEqual({ space: false, deck: false, notebook: false })
    expect(allDone(s)).toBe(false)
  })
  it('sổ nháp tạo sẵn không tính là đã mở sổ', () => {
    expect(welcomeSteps({ spaces: 0, cards: 0, pages: seed, seeds }, {}).notebook).toBe(false)
  })
  it('có không gian, có thẻ, có sổ của người dùng → xong cả ba', () => {
    const pages = [...seed, pg('n2', null, 'notebook')]
    const s = welcomeSteps({ spaces: 1, cards: 12, pages, seeds: seedIds(pages) }, {})
    expect(s).toEqual({ space: true, deck: true, notebook: true })
    expect(allDone(s)).toBe(true)
  })
  it('đã mở sổ từ thẻ chào → bước sổ xong', () => {
    expect(welcomeSteps({ spaces: 0, cards: 0, pages: seed, seeds }, { notebook: 5 }).notebook).toBe(true)
  })
})

describe('readSeedIds', () => {
  it('đọc mảng id đã lưu (readLocal làm hỏng mảng nên không dùng được)', () => {
    expect(readSeedIds(JSON.stringify(['a', 'b']))).toEqual(['a', 'b'])
    expect(readSeedIds(null)).toEqual([])
    expect(readSeedIds('{"0":"a"}')).toEqual([])
    expect(readSeedIds('hỏng')).toEqual([])
  })
})
