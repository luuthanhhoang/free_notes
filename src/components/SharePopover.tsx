import { useState } from 'react'
import { Check, Copy, ExternalLink, Globe, Lock } from 'lucide-react'
import { db, type PageMeta } from '@/db'
import { navigate, shareUrl } from '@/lib/router'
import { cloudEnabled } from '@/lib/supabase'
import { useAuth, useSync } from '@/sync/auth'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'

/** Chia sẻ một trang bằng đường dẫn công khai, chỉ xem */
export function SharePopover({ meta }: { meta: PageMeta }) {
  const { user } = useAuth()
  const sync = useSync()
  const [copied, setCopied] = useState(false)
  if (!cloudEnabled) return null
  const on = !!meta.isPublic
  const url = shareUrl(meta.id)
  const waiting = on && sync.pending > 0

  const copy = async () => {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1.5 px-2.5">
          {on ? <Globe className="text-ink" /> : null}
          Chia sẻ
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        {!user ? (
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
        ) : (
          <>
            <label className="flex cursor-pointer items-start gap-3 p-4">
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${on ? 'bg-ink-soft text-ink' : 'bg-muted text-muted-foreground'}`}>
                {on ? <Globe size={16} /> : <Lock size={16} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{on ? 'Ai có đường dẫn đều xem được' : 'Chỉ mình bạn'}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {on ? 'Người xem không sửa được. Trang con vẫn riêng tư.' : 'Bật để tạo đường dẫn chỉ xem.'}
                </span>
              </span>
              <Switch checked={on} onCheckedChange={(v) => db.pages.update(meta.id, { isPublic: v ? 1 : 0 })} aria-label="Chia sẻ công khai" />
            </label>
            {on && (
              <div className="border-t p-3">
                <div className="flex items-center gap-1.5">
                  <input aria-label="Liên kết chia sẻ"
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
        )}
      </PopoverContent>
    </Popover>
  )
}
