import { useLiveQuery } from 'dexie-react-hooks'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { deleteRemoteFiles } from '@/sync/engine'
import { purgeDue } from './logic'

/* Bản ghi âm độc lập (như app Ghi âm của iPhone) và đề luyện nói.
 * Siêu dữ liệu nằm trong bảng items (kind 'memo' / 'prompt', đồng bộ như việc/lịch);
 * âm thanh nằm trong bảng files → đồng bộ lên Storage giống PDF và ghi âm của sổ tay. */

export type Criterion = 'fluency' | 'vocab' | 'grammar' | 'pron'

export interface Memo {
  id: string
  title: string
  fileId: string
  createdAt: number
  /** độ dài (ms) của tệp gốc */
  duration: number
  /** dạng sóng thu gọn (0–1) để vẽ danh sách mà không cần giải mã tệp */
  wave?: number[]
  /** mốc đánh dấu trong lúc ghi (ms) */
  marks?: number[]
  tags?: string[]
  favorite?: boolean
  /** cắt không phá huỷ: chỉ phát trong khoảng này */
  trim?: { start: number; end: number } | null
  /** ghi từ trang nào (để quay lại ghi chú) */
  pageId?: string | null
  /** lần thử của đề luyện nói nào */
  promptId?: string | null
  note?: string
  /** phiên âm tự động (Web Speech API, nếu trình duyệt hỗ trợ) */
  transcript?: string
  /** tự chấm theo 4 tiêu chí IELTS (0–9) */
  scores?: Partial<Record<Criterion, number>>
  /** đang ở "Đã xoá gần đây" từ lúc nào */
  trashedAt?: number | null
}

export interface SpeakPrompt {
  id: string
  title: string
  /** đề bài / cue card; mỗi dòng bắt đầu bằng "-" là một ý gợi ý */
  text: string
  /** 0 = tự do; 1, 2, 3 = IELTS Speaking Part */
  part: 0 | 1 | 2 | 3
  prepSec: number
  speakSec: number
  createdAt: number
  /** đề mẫu nào (để không thêm trùng) */
  sample?: string
}

type Data = Record<string, unknown>
const toMemo = (r: { id: string; data: Data }) => ({ ...(r.data as object), id: r.id }) as Memo
const toPrompt = (r: { id: string; data: Data }) => ({ ...(r.data as object), id: r.id }) as SpeakPrompt
const strip = <T extends { id: string }>(v: T) => {
  const { id: _id, ...rest } = v
  return rest as Data
}

export function useMemos(): Memo[] | undefined {
  return useLiveQuery(async () => (await db.items.where('kind').equals('memo').toArray()).filter((r) => !r.deleted).map(toMemo), [])
}
export function useMemoRec(id: string | null | undefined): Memo | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null
    const r = await db.items.get(id)
    return r && !r.deleted && r.kind === 'memo' ? toMemo(r) : null
  }, [id])
}
export async function getMemo(id: string): Promise<Memo | null> {
  const r = await db.items.get(id)
  return r && !r.deleted && r.kind === 'memo' ? toMemo(r) : null
}
export async function putMemo(m: Memo) {
  await db.items.put({ id: m.id, kind: 'memo', data: strip(m), deleted: 0 })
}
export async function patchMemo(id: string, patch: Partial<Omit<Memo, 'id'>>) {
  const cur = await db.items.get(id)
  if (!cur || cur.deleted) return
  await db.items.update(id, { data: { ...cur.data, ...patch } })
}

/** Chuyển vào "Đã xoá gần đây" (khôi phục được trong 30 ngày) */
export const trashMemo = (id: string) => patchMemo(id, { trashedAt: Date.now() })
export const restoreMemo = (id: string) => patchMemo(id, { trashedAt: null })

/** Xoá hẳn: bỏ siêu dữ liệu và tệp âm thanh (trên máy và trên máy chủ nếu đang đăng nhập) */
export async function deleteMemoForever(m: Pick<Memo, 'id' | 'fileId'>) {
  await db.items.update(m.id, { deleted: 1, data: {} })
  await db.files.delete(m.fileId)
  // Không có mạng → để Cài đặt › Dọn tệp xử lý sau
  deleteRemoteFiles([m.fileId]).catch(() => {})
}

/** Dọn thùng rác quá 30 ngày (gọi khi mở trang Ghi âm) */
export async function purgeOldMemos() {
  const all = (await db.items.where('kind').equals('memo').toArray()).filter((r) => !r.deleted).map(toMemo)
  for (const m of purgeDue(all)) await deleteMemoForever(m)
}

export const newMemoId = () => nanoid(12)

/* ---------- Đề luyện nói ---------- */

export function usePrompts(): SpeakPrompt[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.items.where('kind').equals('prompt').toArray())
        .filter((r) => !r.deleted)
        .map(toPrompt)
        .sort((a, b) => b.createdAt - a.createdAt),
    [],
  )
}
export async function getPrompt(id: string): Promise<SpeakPrompt | null> {
  const r = await db.items.get(id)
  return r && !r.deleted && r.kind === 'prompt' ? toPrompt(r) : null
}
export async function putPrompt(p: Omit<SpeakPrompt, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) {
  const id = p.id ?? nanoid(12)
  await db.items.put({ id, kind: 'prompt', data: strip({ ...p, id, createdAt: p.createdAt ?? Date.now() }), deleted: 0 })
  return id
}
export async function removePrompt(id: string) {
  await db.items.update(id, { deleted: 1, data: {} })
}

/** Đề mẫu tự soạn theo dạng IELTS Speaking (không chép từ bộ đề có bản quyền) */
export const SAMPLE_PROMPTS: Omit<SpeakPrompt, 'id' | 'createdAt'>[] = [
  {
    sample: 'p2-place',
    part: 2,
    prepSec: 60,
    speakSec: 120,
    title: 'A quiet place you like to visit',
    text: 'Describe a quiet place you like to spend time in.\n- where it is\n- how often you go there\n- what you do there\nand explain why you enjoy being there.',
  },
  {
    sample: 'p2-skill',
    part: 2,
    prepSec: 60,
    speakSec: 120,
    title: 'A skill you learned recently',
    text: 'Describe a skill you learned in the last few years.\n- what the skill is\n- how you learned it\n- how long it took\nand explain how you feel about this skill now.',
  },
  {
    sample: 'p2-person',
    part: 2,
    prepSec: 60,
    speakSec: 120,
    title: 'A person who gave you good advice',
    text: 'Describe a person who once gave you useful advice.\n- who this person is\n- what the advice was\n- when you received it\nand explain why it was useful to you.',
  },
  {
    sample: 'p1-study',
    part: 1,
    prepSec: 0,
    speakSec: 45,
    title: 'Work or study',
    text: 'Do you work or are you a student? What do you enjoy most about it? Is there anything you would like to change?',
  },
  {
    sample: 'p1-weekend',
    part: 1,
    prepSec: 0,
    speakSec: 45,
    title: 'Weekends',
    text: 'What do you usually do at the weekend? Did you do anything special last weekend?',
  },
  {
    sample: 'p3-tech',
    part: 3,
    prepSec: 0,
    speakSec: 60,
    title: 'Technology and learning',
    text: 'Do you think technology has made it easier or harder for young people to concentrate? Why?',
  },
]

export const PART_PRESETS: Record<SpeakPrompt['part'], { prepSec: number; speakSec: number; label: string }> = {
  0: { prepSec: 0, speakSec: 60, label: 'Tự do' },
  1: { prepSec: 0, speakSec: 45, label: 'Part 1' },
  2: { prepSec: 60, speakSec: 120, label: 'Part 2' },
  3: { prepSec: 0, speakSec: 60, label: 'Part 3' },
}
