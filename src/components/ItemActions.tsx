import { useEffect, useMemo, useState } from 'react'
import { Check, House } from 'lucide-react'
import { db, trashPage, type PageMeta } from '@/db'
import { goHome, pageTitle, restoreAndOpen, toast, usePages } from '@/lib/app'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { subjectIdFor, type Subject } from '@/subjects/model'
import { renameSubject, useSubjects } from '@/subjects/store'
import { moveTargets } from './moveTargets'
import { PageIcon } from './shell'
import { ShareDialog } from './SharePopover'
import { SpaceIcon } from './concepts'

/* Thao tác dùng chung cho mọi loại mục (dòng cây ở thanh bên, Yêu thích, không gian, thẻ trong thư mục, bộ thẻ ở Ôn tập):
 * mở, đổi tên, yêu thích, chuyển đến, chia sẻ, chuyển vào thùng rác (có Hoàn tác). */

/** Mở menu "…" nằm trong `scope` (chuột phải, Shift+F10, phím Menu) — cùng một menu với nút "…" */
export function openRowMenu(scope: HTMLElement | null) {
  const trigger = scope?.querySelector<HTMLElement>('[data-row-menu]')
  if (!trigger) return false
  trigger.focus()
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  return true
}

/** Props gắn lên phần tử bao một mục: chuột phải và Shift+F10 mở menu "…" của mục */
export const menuKeys = {
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (!el.querySelector('[data-row-menu]')) return
    e.preventDefault()
    // macOS bắn contextmenu lúc NHẤN chuột: mở menu ngay thì lần NHẢ chuột rơi vào một mục và chọn luôn mục đó
    // (menu Radix chọn mục khi nhả chuột) → chờ nhả rồi mới mở. Windows bắn sau khi nhả → mở ngay.
    if (e.buttons) window.addEventListener('pointerup', () => setTimeout(() => openRowMenu(el)), { once: true, capture: true })
    else openRowMenu(el)
  },
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      if (openRowMenu(e.currentTarget)) e.preventDefault()
    }
  },
}

export async function toggleFavorite(meta: Pick<PageMeta, 'id' | 'favorite'>) {
  await db.pages.update(meta.id, { favorite: meta.favorite ? 0 : 1 })
}

export async function trashWithUndo(meta: Pick<PageMeta, 'id' | 'title' | 'kind'>, what = '') {
  await trashPage(meta.id)
  if (location.pathname.includes(meta.id)) goHome()
  toast(`Đã chuyển ${what}“${pageTitle(meta)}” vào thùng rác.`, { label: 'Hoàn tác', run: () => restoreAndOpen(meta.id) })
}

export type ItemDialog = 'rename' | 'move' | 'share' | null

/** Hộp thoại của một mục. Đặt trong dòng (cây React) → chặn click/phím lan lên dòng để không mở trang. */
export function ItemDialogs({ meta, open, onClose }: { meta: PageMeta; open: ItemDialog; onClose: () => void }) {
  if (!open) return null
  const set = (o: boolean) => !o && onClose()
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      {open === 'rename' && <RenameDialog meta={meta} open onOpenChange={set} />}
      {open === 'move' && <MoveDialog meta={meta} open onOpenChange={set} />}
      {open === 'share' && <ShareDialog meta={meta} open onOpenChange={set} />}
    </span>
  )
}

/* ---------- Đổi tên ---------- */

export function RenameDialog({ meta, open, onOpenChange }: { meta: PageMeta; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState(meta.title)
  useEffect(() => {
    if (open) setName(meta.title)
  }, [open, meta.title])
  const save = async () => {
    const title = name.trim()
    if (title !== meta.title) {
      // không gian: đổi tên thư mục kéo theo tên danh sách việc của không gian
      const rec = meta.kind === 'folder' ? await db.items.get(subjectIdFor(meta.id)) : undefined
      if (rec && !rec.deleted) await renameSubject({ ...(rec.data as object), id: rec.id } as Subject, title)
      else await db.pages.update(meta.id, { title, updatedAt: Date.now() })
    }
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Đổi tên</DialogTitle>
          <DialogDescription className="sr-only">Nhập tên mới rồi nhấn Enter.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
          className="grid gap-4"
        >
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} placeholder={pageTitle({ ...meta, title: '' })} aria-label="Tên mới" />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Huỷ
            </Button>
            <Button type="submit">Lưu</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- Chuyển đến ---------- */

/** Đổi chỗ thật (khác Liên kết): trang chỉ nằm ở một nơi. Có Hoàn tác. */
export async function moveTo(meta: Pick<PageMeta, 'id' | 'title' | 'kind'>, target: Pick<PageMeta, 'id' | 'title' | 'kind'> | null) {
  const cur = await db.pages.get(meta.id)
  if (!cur) return
  const before = { parentId: cur.parentId, order: cur.order }
  await db.pages.update(meta.id, { parentId: target?.id ?? null, order: Date.now() })
  toast(`Đã chuyển “${pageTitle(meta)}” ${target ? `vào “${pageTitle(target)}”` : 'ra Trang của tôi'}.`, {
    label: 'Hoàn tác',
    run: () => void db.pages.update(meta.id, before),
  })
}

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
