import { lazy, Suspense, useEffect, useState } from 'react'
import { Download, Share, SquarePlus, X } from 'lucide-react'
import { newPage } from '@/components/Sidebar'
import { Button } from '@/components/ui/button'
import { readLocal, useRoute, writeLocal } from '@/lib/app'
import { cloudEnabled } from '@/lib/supabase'
import { isIOS, isStandalone, isTouch } from './env'
import { consumeLaunch } from './launch'

/* Lớp PWA trong không gian làm việc: chạy lối tắt trên icon app + gợi ý cài lên màn hình chính.
 * Gợi ý chỉ hiện trên máy cảm ứng, không hiện khi đã chạy như app, đóng một lần là thôi. */

// Ghi nhanh: gói riêng, nạp ngay sau khi app hiện (không chặn lần vẽ đầu) → mở thanh ghi nhanh tức thì
const CaptureLayer = lazy(() => import('@/capture/CaptureLayer'))

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const KEY = 'fn:install-hint'
type HintState = { visits: number; done?: 'dismissed' | 'installed' }

// Bắt sự kiện thật sớm (Chrome có thể bắn trước khi React kịp gắn)
let deferred: BIPEvent | null = null
const bipListeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // tự hiện gợi ý của Mực thay cho thanh mặc định
    deferred = e as BIPEvent
    bipListeners.forEach((l) => l())
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    writeLocal(KEY, { ...readLocal<HintState>(KEY, { visits: 0 }), done: 'installed' })
    bipListeners.forEach((l) => l())
  })
}

export function PwaLayer() {
  // Lối tắt "Trang mới" / "Sổ viết tay mới" (mục "Ôn tập" do nút Ôn tập ở thanh bên tự mở)
  useEffect(() => {
    if (consumeLaunch('new-doc')) void newPage('doc')
    else if (consumeLaunch('new-notebook')) void newPage('notebook')
  }, [])
  return (
    <>
      <InstallHint />
      <Suspense fallback={null}>
        <CaptureLayer />
      </Suspense>
    </>
  )
}

function InstallHint() {
  const route = useRoute()
  const [kind, setKind] = useState<'android' | 'ios' | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (isStandalone() || !isTouch()) return
    const st = readLocal<HintState>(KEY, { visits: 0 })
    if (st.done) return
    // Đếm lượt mở; gợi ý từ lần mở thứ hai, hoặc sau một lúc dùng ở lần đầu — không chặn người mới
    writeLocal(KEY, { ...st, visits: st.visits + 1 })
    const t = window.setTimeout(() => setReady(true), st.visits >= 1 ? 2500 : 60_000)
    const pick = () => setKind(deferred ? 'android' : isIOS() ? 'ios' : null)
    pick()
    bipListeners.add(pick)
    return () => {
      clearTimeout(t)
      bipListeners.delete(pick)
    }
  }, [])

  if (!ready || !kind || route.name !== 'home') return null

  const close = (done: HintState['done'] = 'dismissed') => {
    writeLocal(KEY, { ...readLocal<HintState>(KEY, { visits: 0 }), done })
    setKind(null)
  }

  const install = async () => {
    if (!deferred) return
    const e = deferred
    deferred = null
    await e.prompt()
    const { outcome } = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
    close(outcome === 'accepted' ? 'installed' : 'dismissed')
  }

  return (
    // Đặt ở mép trên: mép dưới dành cho thông báo (toast) và thanh công cụ
    <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div
        role="dialog"
        aria-label="Cài Mực lên màn hình chính"
        className="pointer-events-auto relative w-full max-w-sm rounded-xl border bg-popover p-4 pr-10 text-popover-foreground shadow-float animate-in fade-in-0 slide-in-from-top-4 duration-300"
      >
        <button
          onClick={() => close()}
          aria-label="Đóng gợi ý"
          className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
        <div className="flex gap-3">
          <img src="/icons/icon-192.png" alt="" className="size-10 shrink-0 rounded-[10px]" />
          <div className="min-w-0">
            <p className="text-sm font-medium">Dùng Mực như một ứng dụng</p>
            {kind === 'android' ? (
              <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">Mở nhanh từ màn hình chính, toàn màn hình, dùng được khi mất mạng.</p>
            ) : (
              <ol className="mt-1 space-y-1 text-[13px] leading-5 text-muted-foreground">
                <li className="flex items-center gap-1.5">
                  1. Chạm <Share className="size-3.5 text-foreground" aria-label="Chia sẻ" /> <span className="text-foreground">Chia sẻ</span>
                </li>
                <li className="flex items-center gap-1.5">
                  2. Chọn <SquarePlus className="size-3.5 text-foreground" aria-hidden /> <span className="text-foreground">Thêm vào MH chính</span>
                </li>
                <li className="pt-1 text-xs leading-4">
                  {cloudEnabled
                    ? 'App trên màn hình chính có kho dữ liệu riêng với Safari: đăng nhập để mang ghi chú sang.'
                    : 'App trên màn hình chính có kho dữ liệu riêng với Safari: tạo bản sao lưu trong Cài đặt rồi khôi phục trong app.'}
                </li>
              </ol>
            )}
          </div>
        </div>
        {kind === 'android' && (
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => close()}>
              Để sau
            </Button>
            <Button size="sm" onClick={install}>
              <Download /> Cài đặt
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
