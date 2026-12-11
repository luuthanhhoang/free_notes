import { useMemo } from 'react'
import { Check, House } from 'lucide-react'
import { type PageMeta } from '@/db'
import { pageTitle, usePages } from '@/lib/app'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { useSubjects } from '@/subjects/store'
import { moveTargets } from './moveTargets'
import { PageIcon } from './shell'
import { SpaceIcon } from './concepts'
import { moveTo } from './ItemActions'

/* Hộp thoại “Chuyển đến…” (nạp lười từ ItemActions) */

export function MoveDialog({ meta, open, onOpenChange }: { meta: PageMeta; open: boolean; onOpenChange: (o: boolean) => void }) {
  const pages = usePages()
  const subjects = useSubjects()
  const colors = useMemo(() => new Map((subjects ?? []).map((s) => [s.folderId, s.color])), [subjects])
  const byId = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages])
  const targets = useMemo(() => (pages ? moveTargets(meta.id, pages, new Set(colors.keys()), pageTitle) : []), [pages, meta.id, colors])
  const live = byId.get(meta.id) ?? meta
  const go = async (id: string | null) => {
    onOpenChange(false)
    await moveTo(live, id ? (byId.get(id) ?? null) : null)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="p-4 pb-2">
          <DialogTitle className="truncate">Chuyển “{pageTitle(live)}” đến…</DialogTitle>
          <DialogDescription>Đổi chỗ thật: mục chỉ nằm ở một nơi. Muốn dùng một bộ thẻ ở nhiều nơi thì chọn Liên kết vào.</DialogDescription>
        </DialogHeader>
        <Command className="rounded-none! border-t">
          <CommandInput placeholder="Tìm thư mục hoặc không gian…" autoFocus />
          <CommandList className="max-h-80">
            <CommandEmpty>Không có thư mục nào khớp.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="Trang của tôi (ngoài cùng)" disabled={!live.parentId} onSelect={() => void go(null)}>
                <House /> Trang của tôi (ngoài cùng)
                {!live.parentId && <Here />}
              </CommandItem>
              {targets.map((t) => (
                <CommandItem key={t.id} value={`${t.path.join(' / ')} ${t.id}`} disabled={t.here} onSelect={() => void go(t.id)}>
                  {t.space ? (
                    <span className="grid size-4 place-items-center">
                      <span className="size-2.5 rounded-[3px]" style={{ background: colors.get(t.id) }} />
                    </span>
                  ) : (
                    <PageIcon meta={byId.get(t.id)} size={15} />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {t.path.length > 1 && <span className="text-muted-foreground">{t.path.slice(0, -1).join(' / ')} / </span>}
                    {t.path[t.path.length - 1]}
                  </span>
                  {t.space && !t.here && <SpaceIcon className="text-muted-foreground" aria-label="Không gian" />}
                  {t.here && <Here />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function Here() {
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <Check className="size-3" /> đang ở đây
    </span>
  )
}
