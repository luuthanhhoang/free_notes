import { useEffect, useState, type ReactNode } from 'react'
import Dexie from 'dexie'
import { Cloud, CloudOff, Download, HardDrive, Laptop, Loader2, LogOut, Moon, Palette, RefreshCw, Sun, Upload, UserRound } from 'lucide-react'
import { GUEST_DB, copyAllFrom, exportBackup, importBackup, openStandalone } from '@/db'
import { authErrorText, cloudEnabled } from '@/lib/supabase'
import { navigate } from '@/lib/router'
import { pickFile, relativeTime, toast } from '@/lib/app'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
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
import { deleteAccount, fetchUsage, updateEmail, updatePassword, updateProfile, useAuth, useSync } from '@/sync/auth'
import { syncNow } from '@/sync/engine'
import { Avatar } from './Avatar'

export type SettingsTab = 'account' | 'sync' | 'appearance'

export function SettingsDialog({ open, tab, onOpenChange, onTab }: { open: boolean; tab: SettingsTab; onOpenChange: (o: boolean) => void; onTab: (t: SettingsTab) => void }) {
  const tabs: { id: SettingsTab; label: string; Icon: typeof UserRound }[] = [
    { id: 'account', label: 'Tài khoản', Icon: UserRound },
    { id: 'sync', label: 'Đồng bộ & dữ liệu', Icon: HardDrive },
    { id: 'appearance', label: 'Giao diện', Icon: Palette },
  ]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(40rem,90dvh)] max-w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl sm:flex-row">
        <DialogTitle className="sr-only">Cài đặt</DialogTitle>
        <DialogDescription className="sr-only">Quản lý tài khoản, đồng bộ và giao diện</DialogDescription>
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b bg-sidebar p-2 sm:w-52 sm:flex-col sm:border-r sm:border-b-0 sm:p-3">
          <p className="hidden px-2 pt-1 pb-2 text-xs font-medium text-muted-foreground sm:block">Cài đặt</p>
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => onTab(id)}
              className={cn(
                'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap transition-colors hover:bg-sidebar-accent',
                tab === id ? 'bg-sidebar-accent font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </nav>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
          {tab === 'account' && <AccountTab onClose={() => onOpenChange(false)} />}
          {tab === 'sync' && <SyncTab />}
          {tab === 'appearance' && <AppearanceTab />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Section({ title, desc, children, danger }: { title: string; desc?: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className="border-b py-5 first:pt-0 last:border-b-0">
      <h3 className={cn('text-sm font-semibold', danger && 'text-destructive')}>{title}</h3>
      {desc && <p className="mt-1 text-sm text-muted-foreground">{desc}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/* ---------- Tài khoản ---------- */

function AccountTab({ onClose }: { onClose: () => void }) {
  const { user, profile, signOut, refreshProfile } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmOut, setConfirmOut] = useState<number | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [typed, setTyped] = useState('')

  useEffect(() => setName(profile?.display_name ?? ''), [profile?.display_name])

  if (!cloudEnabled || !user) {
    return (
      <div>
        <h2 className="font-heading text-2xl font-semibold">Dùng Mực trên mọi thiết bị</h2>
        <p className="mt-2 max-w-md text-muted-foreground">
          Bạn đang dùng chế độ khách: ghi chú chỉ nằm trên trình duyệt này. Tạo tài khoản miễn phí để tự động đồng bộ và chia sẻ trang.
        </p>
        {cloudEnabled ? (
          <div className="mt-6 flex gap-2">
            <Button className="bg-ink text-white hover:bg-ink/90 dark:text-background" onClick={() => (onClose(), navigate('/signup'))}>
              Tạo tài khoản
            </Button>
            <Button variant="outline" onClick={() => (onClose(), navigate('/login'))}>
              Đăng nhập
            </Button>
          </div>
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">Bản cài đặt này chưa kết nối máy chủ đồng bộ.</p>
        )}
      </div>
    )
  }

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast(authErrorText(err))
    } finally {
      setBusy(null)
    }
  }

  const doSignOut = async (force = false) => {
    setBusy('out')
    const r = await signOut({ force })
    setBusy(null)
    if (!r.ok) setConfirmOut(r.pending ?? 0)
    else onClose()
  }

  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <Avatar name={profile?.display_name || user.email || ''} url={profile?.avatar_url} size={56} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{profile?.display_name || 'Chưa đặt tên'}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>

      <Section title="Tên hiển thị">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run('name', async () => {
              await updateProfile(user.id, { display_name: name.trim() })
              await refreshProfile()
              toast('Đã lưu tên hiển thị.')
            })
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" maxLength={80} />
          <Button type="submit" variant="outline" disabled={busy === 'name' || name.trim() === (profile?.display_name ?? '')}>
            {busy === 'name' && <Loader2 className="animate-spin" />} Lưu
          </Button>
        </form>
      </Section>

      <Section title="Email" desc="Đổi email cần xác nhận qua thư gửi tới địa chỉ mới.">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run('email', async () => {
              await updateEmail(email)
              toast(`Đã gửi thư xác nhận tới ${email.trim()}.`)
            })
          }}
        >
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="max-w-xs" />
          <Button type="submit" variant="outline" disabled={busy === 'email' || email.trim() === user.email}>
            {busy === 'email' && <Loader2 className="animate-spin" />} Đổi email
          </Button>
        </form>
      </Section>

      <Section title="Mật khẩu" desc="Dùng ít nhất 8 ký tự. Tài khoản đăng nhập bằng Google cũng có thể đặt mật khẩu tại đây.">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run('pw', async () => {
              if (pw.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.')
              await updatePassword(pw)
              setPw('')
              toast('Đã đổi mật khẩu.')
            })
          }}
        >
          <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Mật khẩu mới" autoComplete="new-password" className="max-w-xs" />
          <Button type="submit" variant="outline" disabled={busy === 'pw' || !pw}>
            {busy === 'pw' && <Loader2 className="animate-spin" />} Đổi mật khẩu
          </Button>
        </form>
      </Section>

      <Section title="Đăng xuất" desc="Ghi chú đã đồng bộ được gỡ khỏi trình duyệt này để giữ riêng tư. Đăng nhập lại là có ngay.">
        <Button variant="outline" onClick={() => doSignOut()} disabled={busy === 'out'}>
          {busy === 'out' ? <Loader2 className="animate-spin" /> : <LogOut />} Đăng xuất
        </Button>
      </Section>

      <Section title="Xoá tài khoản" desc="Xoá vĩnh viễn tài khoản cùng toàn bộ trang, sổ và tệp trên máy chủ. Không thể hoàn tác." danger>
        <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
          Xoá tài khoản…
        </Button>
      </Section>

      <AlertDialog open={confirmOut !== null} onOpenChange={(o) => !o && setConfirmOut(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Còn {confirmOut} thay đổi chưa đồng bộ</AlertDialogTitle>
            <AlertDialogDescription>
              Có vẻ bạn đang mất kết nối. Đăng xuất bây giờ sẽ làm mất những thay đổi này. Nên đợi có mạng rồi thử lại.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Ở lại</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => doSignOut(true)}>
              Vẫn đăng xuất
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={(o) => (setConfirmDelete(o), setTyped(''))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá vĩnh viễn tài khoản?</AlertDialogTitle>
            <AlertDialogDescription>
              Mọi ghi chú, sổ viết tay và tệp PDF của {user.email} sẽ bị xoá khỏi máy chủ. Gõ <b>XOÁ</b> để xác nhận.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="XOÁ" autoFocus />
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ tài khoản</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={typed.trim().toUpperCase() !== 'XOÁ' || busy === 'delete'}
              onClick={(e) => {
                e.preventDefault()
                run('delete', async () => {
                  await deleteAccount(user.id)
                  onClose()
                  navigate('/', { replace: true })
                  toast('Đã xoá tài khoản.')
                })
              }}
            >
              {busy === 'delete' && <Loader2 className="animate-spin" />} Xoá vĩnh viễn
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/* ---------- Đồng bộ & dữ liệu ---------- */

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

function SyncTab() {
  const { user } = useAuth()
  const sync = useSync()
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof fetchUsage>>>(null)
  const [guestCount, setGuestCount] = useState(0)

  useEffect(() => {
    if (user) fetchUsage().then(setUsage)
  }, [user, sync.lastSyncedAt])

  useEffect(() => {
    if (!user) return
    const g = openStandalone(GUEST_DB)
    g.pages.filter((p) => !p.deleted).count().then(setGuestCount).finally(() => g.close())
  }, [user])

  const importGuest = async () => {
    const g = openStandalone(GUEST_DB)
    try {
      const n = await copyAllFrom(g)
      g.close()
      await Dexie.delete(GUEST_DB)
      setGuestCount(0)
      toast(`Đã đưa ${n} trang vào tài khoản.`)
    } catch {
      g.close()
      toast('Không chép được ghi chú. Hãy thử lại.')
    }
  }

  return (
    <div>
      {user ? (
        <Section title="Đồng bộ">
          <div className="flex flex-wrap items-center gap-3">
            <SyncBadge />
            <span className="text-sm text-muted-foreground">
              {sync.pending > 0 ? `${sync.pending} thay đổi đang chờ` : sync.lastSyncedAt ? `Lần cuối ${relativeTime(sync.lastSyncedAt)}` : ''}
            </span>
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => syncNow()} disabled={sync.status === 'syncing'}>
              <RefreshCw className={cn(sync.status === 'syncing' && 'animate-spin')} /> Đồng bộ ngay
            </Button>
          </div>
          {sync.status === 'error' && <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">Lỗi đồng bộ: {sync.error}. Mực sẽ tự thử lại.</p>}
          {usage && (
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              {[
                ['Trang', usage.pages.toLocaleString('vi-VN')],
                ['Tệp PDF', usage.files.toLocaleString('vi-VN')],
                ['Dung lượng', mb(usage.file_bytes + usage.content_bytes)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border px-3 py-2.5">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </Section>
      ) : (
        <Section title="Đồng bộ" desc="Đang ở chế độ khách: ghi chú chỉ lưu trên trình duyệt này.">
          {cloudEnabled && (
            <Button className="bg-ink text-white hover:bg-ink/90 dark:text-background" onClick={() => navigate('/signup')}>
              <Cloud /> Bật đồng bộ bằng tài khoản miễn phí
            </Button>
          )}
        </Section>
      )}

      {user && guestCount > 0 && (
        <Section title="Ghi chú từ chế độ khách" desc={`Trình duyệt này còn ${guestCount} trang tạo trước khi bạn đăng nhập.`}>
          <Button variant="outline" onClick={importGuest}>
            <Upload /> Đưa vào tài khoản
          </Button>
        </Section>
      )}

      <Section title="Sao lưu" desc="Tải toàn bộ ghi chú về một tệp để cất giữ, hoặc khôi phục từ tệp đã tải.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => exportBackup().then(() => toast('Đã tải bản sao lưu về máy.'))}>
            <Download /> Tải bản sao lưu
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              const f = await pickFile('application/json,.json')
              if (!f) return
              try {
                toast(`Đã khôi phục ${await importBackup(f)} trang.`)
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Không đọc được bản sao lưu.')
              }
            }}
          >
            <Upload /> Khôi phục từ tệp
          </Button>
        </div>
      </Section>
    </div>
  )
}

export function SyncBadge({ compact }: { compact?: boolean }) {
  const s = useSync()
  const map = {
    off: { Icon: CloudOff, label: 'Chỉ trên máy', cls: 'text-muted-foreground' },
    idle: { Icon: Cloud, label: s.pending ? 'Chờ đồng bộ' : 'Đã đồng bộ', cls: 'text-emerald-600 dark:text-emerald-400' },
    syncing: { Icon: RefreshCw, label: 'Đang đồng bộ', cls: 'text-ink' },
    offline: { Icon: CloudOff, label: 'Ngoại tuyến', cls: 'text-amber-600 dark:text-amber-400' },
    error: { Icon: CloudOff, label: 'Lỗi đồng bộ', cls: 'text-destructive' },
  }[s.status]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', map.cls)} title={map.label}>
      <map.Icon className={cn('size-3.5', s.status === 'syncing' && 'animate-spin')} />
      {!compact && map.label}
    </span>
  )
}

/* ---------- Giao diện ---------- */

function AppearanceTab() {
  const { theme, setTheme } = useTheme()
  const opts = [
    { id: 'light', label: 'Sáng', Icon: Sun },
    { id: 'dark', label: 'Tối', Icon: Moon },
    { id: 'system', label: 'Theo hệ thống', Icon: Laptop },
  ]
  return (
    <Section title="Chủ đề" desc="Trang giấy luôn giữ màu trắng để nét mực hiển thị đúng như khi in.">
      <div className="grid grid-cols-3 gap-3">
        {opts.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTheme(id)}
            className={cn(
              'flex flex-col items-center gap-2 rounded-xl border px-3 py-4 text-sm transition-colors hover:bg-accent',
              theme === id && 'border-ink bg-ink-soft text-ink hover:bg-ink-soft',
            )}
            aria-pressed={theme === id}
          >
            <Icon className="size-5" />
            {label}
          </button>
        ))}
      </div>
    </Section>
  )
}
