import { useMemo } from 'react'
import { Link2, Unlink } from 'lucide-react'
import type { PageMeta } from '@/db'
import { openPage, pageTitle } from '@/lib/app'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { unlinkDeck, useLinks } from './store'

/** Thanh trên của một bộ thẻ: "Dùng trong: Family · IELTS Writing" — bấm để đi tới, bỏ liên kết, hoặc liên kết thêm */
export function UsedIn({ meta, pages }: { meta: PageMeta; pages: PageMeta[] | undefined }) {
  const links = useLinks(pages)
  const byId = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages])
  const froms = (links ?? []).filter((l) => l.to === meta.id).map((l) => byId.get(l.from)).filter((p): p is PageMeta => !!p)
  if (!froms.length) return null
  const path = (p: PageMeta) => {
    const parent = p.parentId ? byId.get(p.parentId) : undefined
    return parent ? `${pageTitle(parent)} / ${pageTitle(p)}` : pageTitle(p)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex min-w-0 shrink items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground max-sm:hidden"
          title="Bộ thẻ này được liên kết vào các nơi này — trang vẫn ở chỗ cũ"
        >
          <Link2 className="size-3 shrink-0" />
          <span className="truncate">Dùng trong: {froms.map((p) => pageTitle(p)).join(' · ')}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Dùng trong</DropdownMenuLabel>
        {froms.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => openPage(p.id)}>
            <Link2 /> <span className="truncate">{path(p)}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void import('./open').then((m) => m.openLinkPicker('place', meta.id))}>
          <Link2 /> Liên kết vào…
        </DropdownMenuItem>
        {froms.map((p) => (
          <DropdownMenuItem key={'u' + p.id} onSelect={() => void unlinkDeck(p.id, meta.id)}>
            <Unlink /> <span className="truncate">Bỏ liên kết khỏi “{pageTitle(p)}”</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
