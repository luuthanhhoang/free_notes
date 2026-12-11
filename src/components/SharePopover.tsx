import { useState } from 'react'
import { Check, Copy, ExternalLink, Globe, Lock } from 'lucide-react'
import { db, type PageMeta } from '@/db'
import { navigate, shareUrl } from '@/lib/router'
import { pageTitle, usePages } from '@/lib/app'
import { cloudEnabled } from '@/lib/supabase'
import { useAuth, useSync } from '@/sync/auth'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
// chỉ nằm trong nội dung popover / hộp thoại → dùng bản nạp cùng Radix
import { SwitchInContent as Switch } from '@/components/ui/lazy'

/* Chia sẻ bằng đường dẫn công khai, chỉ xem. Bật ở một thư mục / không gian / bộ thẻ → mọi trang bên trong
   (kể cả trang thêm sau) cũng xem được. Máy chủ tính theo cả cây: xem supabase/migrations/…_share_tree.sql */

export const canShare = cloudEnabled

/** Thư mục / trang cha gần nhất đang bật chia sẻ (trang này được xem nhờ nó), nếu có */
function sharedAncestor(meta: PageMeta, pages: PageMeta[] | undefined): PageMeta | null {
  if (!pages) return null
  const byId = new Map(pages.map((p) => [p.id, p]))
  let cur = meta.parentId ? byId.get(meta.parentId) : undefined
  for (let i = 0; cur && i < 64; i++) {
    if (cur.trashed || cur.deleted) return null
    if (cur.isPublic) return cur
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return null
}

/** Nút “Chia sẻ” ở thanh trên của trang */
export function SharePopover({ meta }: { meta: PageMeta }) {
  const pages = usePages()
  if (!canShare) return null
  const on = !!meta.isPublic || !!sharedAncestor(meta, pages)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1.5 px-2.5">
          {on ? <Globe className="text-ink" /> : null}
          Chia sẻ
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <ShareBody meta={meta} />
      </PopoverContent>
    </Popover>
  )
}

/** Hộp thoại chia sẻ, mở từ menu “…” (thư mục, không gian, bộ thẻ, trang) */
export function ShareDialog({ meta, open, onOpenChange }: { meta: PageMeta; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <DialogHeader className="p-4 pb-1">
          <DialogTitle className="truncate">Chia sẻ “{pageTitle(meta)}”</DialogTitle>
          <DialogDescription>Ai có đường dẫn đều xem được, không cần tài khoản. Người xem không sửa được.</DialogDescription>
        </DialogHeader>
        <ShareBody meta={meta} />
      </DialogContent>
    </Dialog>
  )
}

function ShareBody({ meta }: { meta: PageMeta }) {
  const { user } = useAuth()
  const sync = useSync()
  const pages = usePages()
  const [copied, setCopied] = useState(false)
  // đọc bản mới nhất (meta truyền vào có thể là bản cũ khi menu đã đóng)
  const live = pages?.find((p) => p.id === meta.id) ?? meta
  const via = live.isPublic ? null : sharedAncestor(live, pages)
  const on = !!live.isPublic
  const shared = on || !!via
  const url = shareUrl(live.id)
  const waiting = shared && sync.pending > 0
  const isFolder = live.kind === 'folder'
  const kids = (pages ?? []).filter((p) => p.parentId === live.id && !p.trashed && !p.deleted).length

  const copy = async () => {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  if (!user)
    return (
      <div className="p-4">
        <p className="font-medium">Đăng nhập để chia sẻ</p>
        <p className="mt-1 text-sm text-muted-foreground">Trang cần được lưu lên tài khoản thì người khác mới mở được.</p>
        <div className="mt-4 flex gap-2">
          <Button size="sm" onClick={() => navigate('/signup')}>
            Tạo tài khoản
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate('/login')}>
            Đăng nhập
          </Button>
        </div>
      </div>
    )

  return (
    <>
      {via ? (
        <div className="flex items-start gap-3 p-4">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-ink-soft text-ink">
            <Globe size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Đang được chia sẻ cùng “{pageTitle(via)}”</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">Tắt chia sẻ ở “{pageTitle(via)}” để trang này riêng tư trở lại.</span>
          </span>
        </div>
      ) : (
        <label className="flex cursor-pointer items-start gap-3 p-4">
          <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${on ? 'bg-ink-soft text-ink' : 'bg-muted text-muted-foreground'}`}>
            {on ? <Globe size={16} /> : <Lock size={16} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{on ? 'Ai có đường dẫn đều xem được' : 'Chỉ mình bạn'}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {isFolder
                ? `Gồm mọi trang bên trong${kids ? ` (${kids} mục)` : ''}, kể cả trang thêm sau.`
                : kids
                  ? 'Trang con cũng xem được. Người xem không sửa được.'
                  : on
                    ? 'Người xem không sửa được.'
                    : 'Bật để tạo đường dẫn chỉ xem.'}
            </span>
          </span>
          <Switch checked={on} onCheckedChange={(v) => db.pages.update(live.id, { isPublic: v ? 1 : 0 })} aria-label="Chia sẻ công khai" />
        </label>
      )}
      {shared && (
        <div className="border-t p-3">
          <div className="flex items-center gap-1.5">
            <input
              aria-label="Liên kết chia sẻ"
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="h-8 min-w-0 flex-1 rounded-md border bg-muted/50 px-2 text-xs text-muted-foreground outline-none"
            />
            <Button size="icon-sm" variant="outline" onClick={copy} aria-label="Sao chép đường dẫn">
              {copied ? <Check /> : <Copy />}
            </Button>
            <Button size="icon-sm" variant="outline" asChild>
              <a href={url} target="_blank" rel="noreferrer" aria-label="Mở trang chia sẻ">
                <ExternalLink />
              </a>
            </Button>
          </div>
          {waiting && <p className="mt-2 text-xs text-muted-foreground">Đang lưu lên máy chủ… đường dẫn sẽ hoạt động sau vài giây.</p>}
        </div>
      )}
    </>
  )
}
