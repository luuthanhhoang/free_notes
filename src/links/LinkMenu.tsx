import { Link2 } from 'lucide-react'
import type { PageMeta } from '@/db'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

const pick = (mode: 'deck' | 'place', id: string) => void import('./open').then((m) => m.openLinkPicker(mode, id))

/** Mục menu ⋯ dùng chung (thanh bên, thanh trên, lưới thư mục): "Liên kết vào…" — khác hẳn "Chuyển vào…" (di chuyển) */
export function LinkMenuItems({ meta }: { meta: Pick<PageMeta, 'id' | 'kind'> }) {
  if (meta.kind === 'notebook') return null
  return (
    <>
      <DropdownMenuItem onSelect={() => pick('place', meta.id)}>
        <Link2 /> Liên kết vào…
      </DropdownMenuItem>
      {meta.kind === 'folder' && (
        <DropdownMenuItem onSelect={() => pick('deck', meta.id)}>
          <Link2 /> Liên kết bộ thẻ vào đây…
        </DropdownMenuItem>
      )}
    </>
  )
}
