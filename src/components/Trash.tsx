import { useMemo, useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { deleteForever, restorePage, type PageMeta } from '@/db'
import { openPage, pageTitle, relativeTime, toast, usePages } from '@/lib/app'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { PageIcon } from './shell'
import { SidebarToggle } from './Topbar'

export function Trash() {
  const pages = usePages()
  const [confirm, setConfirm] = useState<PageMeta | 'all' | null>(null)

  // Chỉ hiện gốc của mỗi nhánh đã xoá
  const items = useMemo(() => {
    const all = pages ?? []
    const byId = new Map(all.map((p) => [p.id, p]))
    return all
      .filter((p) => p.trashed && !(p.parentId && byId.get(p.parentId)?.trashed))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [pages])

  const doDelete = async () => {
    if (!confirm) return
    const list = confirm === 'all' ? items : [confirm]
    for (const p of list) await deleteForever(p.id)
    toast(confirm === 'all' ? 'Đã dọn sạch thùng rác.' : `Đã xoá vĩnh viễn “${pageTitle(confirm)}”.`)
    setConfirm(null)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center px-3">
        <SidebarToggle />
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pt-10 pb-24 sm:px-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="font-heading text-3xl font-semibold tracking-tight">Thùng rác</h1>
              <p className="mt-1 text-sm text-muted-foreground">Trang ở đây vẫn khôi phục được cho tới khi bạn xoá vĩnh viễn.</p>
            </div>
            {items.length > 0 && (
              <Button variant="destructive" size="sm" onClick={() => setConfirm('all')}>
                Dọn sạch
              </Button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="mt-16 text-center text-muted-foreground">
              <Trash2 className="mx-auto mb-3 size-8 opacity-40" strokeWidth={1.5} />
              Thùng rác trống.
            </div>
          ) : (
            <ul className="mt-8 divide-y divide-border/70">
              {items.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <PageIcon meta={p} size={17} />
                  <span className="min-w-0 flex-1 truncate">{pageTitle(p)}</span>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{relativeTime(p.updatedAt)}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await restorePage(p.id)
                      toast(`Đã khôi phục “${pageTitle(p)}”.`, { label: 'Mở', run: () => openPage(p.id) })
                    }}
                  >
                    <RotateCcw /> Khôi phục
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Xoá vĩnh viễn" onClick={() => setConfirm(p)}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'all' ? `Xoá vĩnh viễn ${items.length} mục?` : `Xoá vĩnh viễn “${confirm ? pageTitle(confirm) : ''}”?`}
            </AlertDialogTitle>
            <AlertDialogDescription>Trang, các trang con và tệp PDF đính kèm sẽ bị xoá khỏi máy. Không thể hoàn tác.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ lại</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={doDelete}>
              Xoá vĩnh viễn
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
