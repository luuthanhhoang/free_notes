import type { PageMeta } from '@/db'
import { openPage, pageTitle, relativeTime } from '@/lib/app'
import { Preview } from './FolderView'
import { PageIcon } from './shell'

/** Kệ "Gần đây" trên trang chủ: ảnh xem trước thật của trang/sổ, không chỉ là tên */
export default function RecentShelf({ pages }: { pages: PageMeta[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
      {pages.map((p) => (
        <li key={p.id}>
          <button onClick={() => openPage(p.id)} className="group block w-full text-left outline-none">
            <div className="relative aspect-[4/3] overflow-hidden rounded-lg border bg-paper shadow-sheet transition-transform duration-200 group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-ring">
              {/* cắt phần đầu trang: đủ để nhận ra, gọn trong khổ ngang */}
              <div className="absolute inset-x-0 top-0">
                <div className="aspect-[3/4]">
                  <Preview meta={p} childCount={0} />
                </div>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <PageIcon meta={p} size={14} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{pageTitle(p)}</span>
            </div>
            <div className="pl-5 text-xs text-muted-foreground">Sửa {relativeTime(p.updatedAt)}</div>
          </button>
        </li>
      ))}
    </ul>
  )
}
