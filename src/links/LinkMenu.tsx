import type { PageMeta } from '@/db'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { LinkIcon } from '@/components/concepts'

const pick = (mode: 'deck' | 'place', id: string) => void import('./open').then((m) => m.openLinkPicker(mode, id))

/** Mục menu ⋯ dùng chung (thanh bên, thanh trên, lưới thư mục): "Liên kết vào…" — khác hẳn "Chuyển đến…" (di chuyển).
 * Kèm một dòng giải thích ngay dưới, vì hai thao tác này dễ nhầm. */
export function LinkMenuItems({ meta }: { meta: Pick<PageMeta, 'id' | 'kind'> }) {
  if (meta.kind === 'notebook') return null
  return (
    <>
      <DropdownMenuItem onSelect={() => pick('place', meta.id)} className="items-start">
        <LinkIcon className="mt-0.5" />
        <span className="grid">
          Liên kết vào…
          <span className="text-xs text-muted-foreground">Giữ chỗ cũ, dùng thêm nơi khác</span>
        </span>
      </DropdownMenuItem>
      {meta.kind === 'folder' && (
        <DropdownMenuItem onSelect={() => pick('deck', meta.id)} className="items-start">
          <LinkIcon className="mt-0.5" />
          <span className="grid">
            Liên kết bộ thẻ vào đây…
            <span className="text-xs text-muted-foreground">Ôn ở đây, không di chuyển bộ</span>
          </span>
        </DropdownMenuItem>
      )}
    </>
  )
}
