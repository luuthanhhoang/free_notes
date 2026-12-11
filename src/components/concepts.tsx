import { FileText, FolderClosed, LayoutDashboard, Layers, Link2, NotebookPen, type LucideIcon } from 'lucide-react'

/* Một chỗ cho tên và biểu tượng các khái niệm của Mực (xem docs/khai-niem.md).
 * Cùng một thứ → cùng tên, cùng biểu tượng ở thanh bên, trang thư mục, trang không gian, Ôn tập, bảng lệnh.
 * Lưu ý: GraduationCap là "thi / kiểm tra" (lịch), không dùng cho không gian. */

export const SpaceIcon: LucideIcon = LayoutDashboard
export const DeckIcon: LucideIcon = Layers
export const LinkIcon: LucideIcon = Link2

export const CONCEPTS = {
  page: { name: 'Trang', Icon: FileText, hint: 'Ghi chú gõ phím: chữ, bảng, công thức, thẻ ghi nhớ.' },
  notebook: { name: 'Sổ viết tay', Icon: NotebookPen, hint: 'Viết bằng bút trên giấy, chú thích PDF.' },
  folder: { name: 'Thư mục', Icon: FolderClosed, hint: 'Chứa trang, sổ và thư mục khác. Mỗi thứ chỉ nằm ở một thư mục.' },
  space: { name: 'Không gian', Icon: SpaceIcon, hint: 'Một thư mục được gắn nhãn để có trang tổng quan, việc, lịch và màu riêng. Không sao chép gì.' },
  deck: { name: 'Bộ thẻ', Icon: DeckIcon, hint: 'Trang (hoặc cây trang) có thẻ ghi nhớ; ôn ở mục Ôn tập.' },
  link: { name: 'Liên kết', Icon: LinkIcon, hint: 'Dùng một bộ thẻ ở nơi khác mà không di chuyển nó.' },
} as const

/** Câu giải thích ngắn đặt ngay chỗ dễ nhầm */
export const SPACE_IS_LABEL = 'Không gian chỉ là nhãn gắn lên thư mục: không sao chép gì, thư mục vẫn ở chỗ cũ.'
export const LINK_VS_MOVE = 'Liên kết: bộ thẻ vẫn ở chỗ cũ, chỉ được tính thêm ở đây. Muốn đổi chỗ thật thì dùng Chuyển đến.'
