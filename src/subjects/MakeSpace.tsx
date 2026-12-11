import { useState } from 'react'
import { FolderClosed } from 'lucide-react'
import { db, type PageMeta } from '@/db'
import { pageTitle, toast } from '@/lib/app'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SpaceIcon, SPACE_IS_LABEL } from '@/components/concepts'
import { makeSpacePlan, subjectIdFor, type Subject } from './model'
import { goSubject, markSubject, unmarkSubject } from './store'

/* "Biến thành không gian" dùng chung (thanh bên, trang thư mục, trang không gian).
 * Thư mục ở gốc → làm ngay. Thư mục nằm trong thư mục khác (vd "Family" trong "IELTS SPEAKING") → hỏi trước:
 * nếu giữ chỗ cũ, nó hiện cả trong thư mục cha lẫn ở mục Không gian; người dùng dễ tưởng là bản sao. */

async function finish(folderId: string, lifted: { parentId: string | null; order: number } | null) {
  await markSubject(folderId)
  goSubject(folderId)
  const f = await db.pages.get(folderId)
  toast(`“${pageTitle(f)}” đã là không gian${lifted ? ' và được chuyển ra ngoài cùng' : ''}.`, {
    label: 'Hoàn tác',
    run: async () => {
      const rec = await db.items.get(subjectIdFor(folderId))
      if (rec) await unmarkSubject({ ...(rec.data as object), id: rec.id } as Subject)
      if (lifted) await db.pages.update(folderId, lifted)
    },
  })
}

export function useMakeSpace() {
  const [ask, setAsk] = useState<{ folder: PageMeta; parent: PageMeta } | null>(null)

  const makeSpace = async (folderId: string) => {
    const pages = await db.pages.toArray()
    const plan = makeSpacePlan(folderId, pages)
    const folder = pages.find((p) => p.id === folderId)
    if (!folder) return
    if (plan.nested) setAsk({ folder, parent: plan.parent })
    else await finish(folderId, null)
  }

  const keep = async () => {
    if (!ask) return
    setAsk(null)
    await finish(ask.folder.id, null)
  }
  const lift = async () => {
    if (!ask) return
    const { folder } = ask
    setAsk(null)
    const before = { parentId: folder.parentId, order: folder.order }
    await db.pages.update(folder.id, { parentId: null, order: Date.now() })
    await finish(folder.id, before)
  }

  const dialog = ask && (
    // nằm trong dòng cây / thẻ (cây React): chặn click lan lên → không mở trang phía dưới
    <span className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <Dialog open onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <span className="mb-1 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
              <SpaceIcon className="size-5" />
            </span>
            <DialogTitle>Biến “{pageTitle(ask.folder)}” thành không gian?</DialogTitle>
            <DialogDescription>{SPACE_IS_LABEL}</DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm leading-relaxed">
            <p className="flex items-center gap-1.5 font-medium">
              <FolderClosed className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">
                Đang nằm trong “{pageTitle(ask.parent)}”
              </span>
            </p>
            <p className="mt-1 text-muted-foreground">
              Nếu giữ chỗ cũ, “{pageTitle(ask.folder)}” vẫn nằm trong “{pageTitle(ask.parent)}” và hiện thêm ở mục Không gian, kèm dòng “nằm trong {pageTitle(ask.parent)}”. Đó là cùng một thư mục, không phải bản sao.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => void keep()}>
              Giữ chỗ cũ
            </Button>
            <Button autoFocus onClick={() => void lift()}>
              Chuyển ra ngoài làm không gian
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  )

  return { makeSpace, dialog }
}
