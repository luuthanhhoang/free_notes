import type { Editor, Range } from '@tiptap/react'
import {
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  NotebookPen,
  FilePlus2,
  PenLine,
  Quote,
  Type,
  FileUp,
  AtSign,
  ChevronRightSquare,
  Layers,
  Sigma,
  SquareFunction,
  Table2,
  Mic,
  type LucideIcon,
} from 'lucide-react'
import { createPage, db } from '@/db'
import { newCard, notifyCardsChanged } from '@/lib/flashcards'
import { importPdf } from '@/ink/pdf'
import { normalize, pageTitle, pickFile, toast } from '@/lib/app'
import { insertAudioBlock } from '@/audio/nodes'
import { recState, startMemo } from '@/audio/store'
import { newMemoId } from '@/audio/memos'
import { defaultTitle } from '@/audio/logic'

export interface SlashItem {
  id: string
  title: string
  hint: string
  group: 'Cơ bản' | 'Nâng cao' | 'Viết tay & tệp' | 'Trang'
  keywords: string
  Icon: LucideIcon
  run: (editor: Editor, range: Range, ctx: { pageId: string; openMath: (kind: 'inline' | 'block') => void }) => unknown
}

/** Thu nhỏ ảnh trước khi lưu → trang vẫn nhẹ, mở nhanh */
export async function imageToDataUrl(file: File, max = 1800): Promise<string> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const type = file.type === 'image/png' ? 'image/png' : 'image/webp'
  return c.toDataURL(type, 0.86)
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'p', title: 'Văn bản', hint: 'Đoạn văn thường', group: 'Cơ bản', keywords: 'text doan van paragraph', Icon: Type,
    run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { id: 'h1', title: 'Tiêu đề lớn', hint: 'Gõ nhanh: #', group: 'Cơ bản', keywords: 'h1 heading tieu de', Icon: Heading1,
    run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1 }).run() },
  { id: 'h2', title: 'Tiêu đề vừa', hint: 'Gõ nhanh: ##', group: 'Cơ bản', keywords: 'h2 heading tieu de', Icon: Heading2,
    run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 2 }).run() },
  { id: 'h3', title: 'Tiêu đề nhỏ', hint: 'Gõ nhanh: ###', group: 'Cơ bản', keywords: 'h3 heading tieu de', Icon: Heading3,
    run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 3 }).run() },
  { id: 'todo', title: 'Việc cần làm', hint: 'Gõ nhanh: [ ]', group: 'Cơ bản', keywords: 'todo task checkbox viec can lam', Icon: CheckSquare,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { id: 'ul', title: 'Danh sách', hint: 'Gõ nhanh: -', group: 'Cơ bản', keywords: 'bullet list danh sach gach dau dong', Icon: List,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { id: 'ol', title: 'Danh sách đánh số', hint: 'Gõ nhanh: 1.', group: 'Cơ bản', keywords: 'number ordered list danh so', Icon: ListOrdered,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { id: 'quote', title: 'Trích dẫn', hint: 'Gõ nhanh: >', group: 'Cơ bản', keywords: 'quote trich dan', Icon: Quote,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { id: 'callout', title: 'Khung ghi chú', hint: 'Làm nổi bật một ý', group: 'Cơ bản', keywords: 'callout ghi chu noi bat luu y', Icon: Lightbulb,
    run: (e, r) => e.chain().focus().deleteRange(r).wrapIn('callout').run() },
  { id: 'code', title: 'Đoạn mã', hint: 'Gõ nhanh: ```', group: 'Cơ bản', keywords: 'code ma lap trinh', Icon: Code2,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { id: 'hr', title: 'Đường kẻ', hint: 'Gõ nhanh: ---', group: 'Cơ bản', keywords: 'divider hr duong ke phan cach', Icon: Minus,
    run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },

  { id: 'table', title: 'Bảng', hint: '3 × 3, thêm hàng/cột khi cần', group: 'Nâng cao', keywords: 'table bang cot hang', Icon: Table2,
    run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'toggle', title: 'Khối thu gọn', hint: 'Ẩn/hiện nội dung bên trong', group: 'Nâng cao', keywords: 'toggle details thu gon an hien collapse', Icon: ChevronRightSquare,
    run: (e, r) => {
      e.chain().focus().deleteRange(r).run()
      // Tự chèn khối đang mở sẵn → Enter ở tiêu đề đi thẳng vào nội dung bên trong
      const { $from } = e.state.selection
      if ($from.parent.content.size > 0 || $from.depth !== 1) return e.chain().setDetails().run()
      const start = $from.before()
      e.chain()
        .insertContentAt(
          { from: start, to: $from.after() },
          { type: 'details', attrs: { open: true }, content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [{ type: 'paragraph' }] }] },
        )
        .setTextSelection(start + 2)
        .run()
    } },
  { id: 'flashcard', title: 'Thẻ ghi nhớ', hint: 'Câu hỏi / trả lời để ôn tập', group: 'Nâng cao', keywords: 'flashcard the ghi nho on tap hoc thuoc anki cau hoi', Icon: Layers,
    run: (e, r) => {
      e.chain().focus().deleteRange(r).run()
      const { $from } = e.state.selection
      const empty = $from.depth === 1 && $from.parent.content.size === 0
      const at = empty ? $from.before() : $from.after(1)
      e.chain()
        .insertContentAt(empty ? { from: at, to: $from.after() } : at, {
          type: 'details',
          attrs: { open: true, card: newCard() },
          content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [{ type: 'paragraph' }] }],
        })
        .setTextSelection(at + 2)
        .run()
      notifyCardsChanged()
    } },
  { id: 'mathblock', title: 'Công thức', hint: 'LaTeX, gõ nhanh: $$$…$$$', group: 'Nâng cao', keywords: 'math cong thuc toan latex katex equation', Icon: SquareFunction,
    run: (e, r, { openMath }) => {
      e.chain().focus().deleteRange(r).run()
      openMath('block')
    } },
  { id: 'mathinline', title: 'Công thức trong dòng', hint: 'Gõ nhanh: $$…$$', group: 'Nâng cao', keywords: 'math inline cong thuc toan latex', Icon: Sigma,
    run: (e, r, { openMath }) => {
      e.chain().focus().deleteRange(r).run()
      openMath('inline')
    } },
  { id: 'mention', title: 'Nhắc tới trang', hint: 'Gõ nhanh: @', group: 'Nâng cao', keywords: 'mention nhac trang lien ket link @', Icon: AtSign,
    run: (e, r) => e.chain().focus().deleteRange(r).insertContent('@').run() },

  { id: 'ink', title: 'Khung vẽ tay', hint: 'Viết, vẽ sơ đồ ngay trong trang', group: 'Viết tay & tệp', keywords: 've tay draw ink but sketch hinh ve', Icon: PenLine,
    run: (e, r) => e.chain().focus().deleteRange(r).insertContent([{ type: 'inkBlock' }, { type: 'paragraph' }]).run() },
  { id: 'audio', title: 'Ghi âm', hint: 'Vừa ghi âm vừa ghi chú, chèn mốc thời gian', group: 'Viết tay & tệp', keywords: 'ghi am record audio voice micro thu am speaking luyen noi', Icon: Mic,
    run: async (e, r, { pageId }) => {
      e.chain().focus().deleteRange(r).run()
      const cur = recState()
      // Đang ghi (bắt đầu từ chỗ khác) → chèn bản đang ghi vào trang này
      if (cur.status !== 'idle' && cur.memoId) return insertAudioBlock(e, cur.memoId)
      const memoId = newMemoId()
      insertAudioBlock(e, memoId)
      const meta = await db.pages.get(pageId)
      startMemo({ memoId, pageId, title: defaultTitle(Date.now(), meta?.title ? pageTitle(meta) : undefined) })
    } },
  { id: 'image', title: 'Hình ảnh', hint: 'Tải ảnh từ máy', group: 'Viết tay & tệp', keywords: 'image anh hinh photo', Icon: ImagePlus,
    run: async (e, r) => {
      e.chain().focus().deleteRange(r).run()
      const f = await pickFile('image/*')
      if (!f) return
      e.chain().focus().setImage({ src: await imageToDataUrl(f) }).run()
    } },
  { id: 'pdf', title: 'PDF để chú thích', hint: 'Nhập PDF thành sổ con', group: 'Viết tay & tệp', keywords: 'pdf tai lieu chu thich annotate', Icon: FileUp,
    run: async (e, r, { pageId }) => {
      e.chain().focus().deleteRange(r).run()
      const f = await pickFile('application/pdf')
      if (!f) return
      try {
        const id = await importPdf(f, pageId)
        e.chain().focus().insertContent({ type: 'pageLink', attrs: { pageId: id } }).run()
      } catch {
        toast('Không mở được tệp PDF này. Hãy thử tệp khác.')
      }
    } },

  { id: 'subpage', title: 'Trang con', hint: 'Trang văn bản lồng bên trong', group: 'Trang', keywords: 'page trang con subpage', Icon: FilePlus2,
    run: async (e, r, { pageId }) => {
      const id = await createPage('doc', pageId)
      e.chain().focus().deleteRange(r).insertContent({ type: 'pageLink', attrs: { pageId: id } }).run()
    } },
  { id: 'subnotebook', title: 'Sổ viết tay con', hint: 'Sổ nhiều trang giấy để viết tay', group: 'Trang', keywords: 'notebook so tay viet tay goodnotes', Icon: NotebookPen,
    run: async (e, r, { pageId }) => {
      const id = await createPage('notebook', pageId)
      e.chain().focus().deleteRange(r).insertContent({ type: 'pageLink', attrs: { pageId: id } }).run()
    } },
]

export function filterSlash(query: string) {
  const q = normalize(query)
  if (!q) return SLASH_ITEMS
  // Bỏ khoảng trắng khi so → gõ "congthuc" hay "cong thuc" đều ra
  const squash = (t: string) => t.replace(/\s+/g, '')
  const qs = squash(q)
  return SLASH_ITEMS.filter((i) => {
    const t = normalize(i.title)
    return t.includes(q) || i.keywords.includes(q) || squash(t).includes(qs) || squash(i.keywords).includes(qs)
  })
}
