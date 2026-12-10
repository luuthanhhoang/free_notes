import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import Dexie from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { GUEST_DB, copyAllFrom, db, openStandalone } from '@/db'
import { goHome, readLocal, toast, useRoute, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Sidebar } from '@/components/Sidebar'
import { Home } from '@/components/Home'
import { Trash } from '@/components/Trash'
import type { SettingsTab } from '@/components/Settings'
import { ShellContext } from '@/components/shell'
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
import { firstSync, useAuth } from '@/sync/auth'
import { seedIfFirstRun } from '@/seed'
import { FocusWidget } from '@/focus/FocusWidget'
import { PwaLayer } from '@/pwa/PwaLayer'

// Tách gói: chỉ tải khi cần
const DocView = lazy(() => import('@/editor/DocView').then((m) => ({ default: m.DocView })))
const NotebookView = lazy(() => import('@/components/Notebook').then((m) => ({ default: m.NotebookView })))
const AuthPage = lazy(() => import('@/components/auth/AuthPage').then((m) => ({ default: m.AuthPage })))
const PublicPage = lazy(() => import('@/components/PublicPage').then((m) => ({ default: m.PublicPage })))
const FolderView = lazy(() => import('@/components/FolderView'))
const TemplateGallery = lazy(() => import('@/components/TemplateGallery'))
const FocusPage = lazy(() => import('@/focus/FocusPage'))
const TasksPage = lazy(() => import('@/planner/TasksPage'))
const CalendarPage = lazy(() => import('@/planner/CalendarPage'))
const ReviewPage = lazy(() => import('@/review/ReviewPage'))
const RecordingsPage = lazy(() => import('@/audio/RecordingsPage'))
const AudioLayer = lazy(() => import('@/audio/AudioLayer'))
const SubjectPage = lazy(() => import('@/subjects/SubjectPage'))
const RecapPage = lazy(() => import('@/recap/RecapPage'))
// Các lớp ít dùng ngay lúc mở: bảng lệnh và Cài đặt nạp khi mở lần đầu (và nạp sẵn lúc rảnh),
// tra cứu và nhắc hẹn gắn vào sau lần vẽ đầu
const loadPalette = () => import('@/components/CommandPalette')
const loadSettings = () => import('@/components/Settings')
const CommandPalette = lazy(() => loadPalette().then((m) => ({ default: m.CommandPalette })))
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })))
const LookupLayer = lazy(() => import('@/lookup/LookupLayer').then((m) => ({ default: m.LookupLayer })))
const Reminders = lazy(() => import('@/planner/Reminders').then((m) => ({ default: m.Reminders })))

/** Chạy khi trình duyệt rảnh (Safari chưa có requestIdleCallback → hẹn giờ) */
function whenIdle(fn: () => void, timeout = 2000): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout })
    return () => window.cancelIdleCallback(id)
  }
  const id = setTimeout(fn, 600)
  return () => clearTimeout(id)
}

/** true từ lần đầu `on` bật trở đi — để chỉ gắn hộp thoại sau lần mở đầu tiên rồi giữ luôn */
function useLatch(on: boolean) {
  const [latched, setLatched] = useState(on)
  if (on && !latched) setLatched(true)
  return latched || on
}

function useIsMobile() {
  const q = '(max-width: 767px)'
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

export default function App() {
  const route = useRoute()
  const { dbName } = useAuth()

  // Trang đăng nhập và trang chia sẻ công khai: toàn màn hình, không có thanh bên
  if (route.name === 'login' || route.name === 'signup' || route.name === 'forgot' || route.name === 'reset') {
    return (
      <Suspense fallback={null}>
        <AuthPage mode={route.name} />
      </Suspense>
    )
  }
  if (route.name === 'share') {
    return (
      <Suspense fallback={null}>
        <PublicPage id={route.id} />
      </Suspense>
    )
  }
  // Đổi tài khoản → dựng lại toàn bộ không gian làm việc trên kho dữ liệu mới
  return <Workspace key={dbName} />
}

function Workspace() {
  const route = useRoute()
  const { user } = useAuth()
  const isMobile = useIsMobile()
  const [desktopOpen, setDesktopOpen] = useState(() => readLocal('fn:shell', { sidebar: true }).sidebar)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Thư viện mẫu: chỉ tải gói khi mở lần đầu
  const [templates, setTemplates] = useState<{ open: boolean; parentId: string | null; loaded: boolean }>({
    open: false,
    parentId: null,
    loaded: false,
  })
  const [settings, setSettings] = useState<{ open: boolean; tab: SettingsTab }>({ open: false, tab: 'account' })
  const [guestOffer, setGuestOffer] = useState(0)
  const sidebarOpen = isMobile ? mobileOpen : desktopOpen
  const paletteMounted = useLatch(paletteOpen)
  const settingsMounted = useLatch(settings.open)
  const [idle, setIdle] = useState(false)

  // Sau lần vẽ đầu: gắn lớp tra cứu + nhắc hẹn, nạp sẵn gói bảng lệnh và Cài đặt để mở lần đầu vẫn tức thì
  useEffect(
    () =>
      whenIdle(() => {
        setIdle(true)
        void loadPalette()
        void loadSettings()
      }),
    [],
  )

  const toggleSidebar = useCallback(() => {
    if (isMobile) setMobileOpen((o) => !o)
    else
      setDesktopOpen((o) => {
        writeLocal('fn:shell', { sidebar: !o })
        return !o
      })
  }, [isMobile])

  // Nhận dạng chữ viết tay cho ô tìm kiếm: chạy nền một lúc sau khi mở / đổi tài khoản
  useEffect(() => {
    import('@/ink/ocr').then((m) => m.scheduleOcr(8000))
  }, [])

  // Trang chào mừng: khách → ngay; tài khoản → sau lần đồng bộ đầu (tránh tạo trùng trên nhiều máy)
  useEffect(() => {
    let alive = true
    ;(async () => {
      if (user) {
        await firstSync
        if (!alive) return
        const guest = openStandalone(GUEST_DB)
        const n = await guest.pages.filter((p) => !p.deleted).count().catch(() => 0)
        guest.close()
        const dismissed = localStorage.getItem(`fn:guest-offer:${user.id}`)
        if (n > 0 && !dismissed) setGuestOffer(n)
        else seedIfFirstRun()
      } else seedIfFirstRun()
    })()
    return () => {
      alive = false
    }
  }, [user])

  useEffect(() => setMobileOpen(false), [route])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      } else if (mod && e.key === '\\') {
        e.preventDefault()
        toggleSidebar()
      } else if (mod && e.key === ',') {
        e.preventDefault()
        setSettings((s) => ({ ...s, open: true }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSidebar])

  const pageId = route.name === 'page' ? route.id : null
  const meta = useLiveQuery(async () => (pageId ? ((await db.pages.get(pageId)) ?? null) : undefined), [pageId])

  let view: React.ReactNode
  if (route.name === 'trash') view = <Trash />
  else if (route.name === 'focus') view = <FocusPage />
  else if (route.name === 'tasks') view = <TasksPage list={route.list} />
  else if (route.name === 'calendar') view = <CalendarPage />
  else if (route.name === 'review') view = <ReviewPage route={route} />
  else if (route.name === 'recordings') view = <RecordingsPage tab={route.tab} />
  else if (route.name === 'subject') view = <SubjectPage folderId={route.id} />
  else if (route.name === 'recap') view = <RecapPage period={route.period} />
  else if (route.name === 'page') {
    if (meta === undefined) view = null
    else if (!meta || meta.trashed || meta.deleted) view = <Missing />
    else
      view =
        meta.kind === 'notebook' ? <NotebookView meta={meta} /> : meta.kind === 'folder' ? <FolderView meta={meta} /> : <DocView meta={meta} />
  } else view = <Home />

  const acceptGuest = async () => {
    const g = openStandalone(GUEST_DB)
    try {
      const n = await copyAllFrom(g)
      g.close()
      await Dexie.delete(GUEST_DB)
      toast(`Đã đưa ${n} trang vào tài khoản. Chúng sẽ có mặt trên mọi thiết bị của bạn.`)
    } catch {
      g.close()
      toast('Không chép được ghi chú. Bạn có thể thử lại trong Cài đặt.')
    }
    setGuestOffer(0)
  }

  return (
    <ShellContext.Provider
      value={{
        sidebarOpen,
        toggleSidebar,
        openPalette: () => setPaletteOpen(true),
        openSettings: (tab = 'account') => setSettings({ open: true, tab }),
        openTemplates: (parentId = null) => setTemplates({ open: true, parentId, loaded: true }),
        isMobile,
      }}
    >
      <div className="flex h-full overflow-hidden">
        {isMobile ? (
          <>
            <div
              className={cn('fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] transition-opacity duration-200', mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0')}
              onClick={() => setMobileOpen(false)}
              aria-hidden
            />
            <div
              className={cn(
                'safe-drawer fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] shadow-2xl transition-transform duration-250 ease-out',
                mobileOpen ? 'translate-x-0' : '-translate-x-full',
              )}
            >
              <Sidebar route={route} />
            </div>
          </>
        ) : (
          <div
            className={cn(
              'shrink-0 overflow-hidden border-r border-sidebar-border transition-[width] duration-200 ease-out',
              desktopOpen ? 'w-64' : 'w-0 border-r-0',
            )}
            aria-hidden={!desktopOpen}
          >
            <div className="h-full w-64">
              <Sidebar route={route} />
            </div>
          </div>
        )}
        <main className="min-w-0 flex-1">
          <Suspense fallback={null}>{view}</Suspense>
        </main>
      </div>
      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        </Suspense>
      )}
      <FocusWidget hidden={route.name === 'focus'} />
      {idle && (
        <Suspense fallback={null}>
          <LookupLayer />
          <Reminders />
        </Suspense>
      )}
      <PwaLayer />
      <Suspense fallback={null}>
        <AudioLayer onRecordingsPage={route.name === 'recordings' && route.tab === 'memos'} />
      </Suspense>
      {templates.loaded && (
        <Suspense fallback={null}>
          <TemplateGallery
            open={templates.open}
            parentId={templates.parentId}
            onOpenChange={(open) => setTemplates((t) => ({ ...t, open }))}
          />
        </Suspense>
      )}
      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsDialog
            open={settings.open}
            tab={settings.tab}
            onOpenChange={(open) => setSettings((s) => ({ ...s, open }))}
            onTab={(tab) => setSettings({ open: true, tab })}
          />
        </Suspense>
      )}

      <AlertDialog open={guestOffer > 0}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Đưa {guestOffer} trang trên máy này vào tài khoản?</AlertDialogTitle>
            <AlertDialogDescription>
              Đây là các ghi chú bạn tạo trước khi đăng nhập. Đưa vào tài khoản để chúng được đồng bộ và có mặt trên mọi thiết bị.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (user) localStorage.setItem(`fn:guest-offer:${user.id}`, '1')
                setGuestOffer(0)
                seedIfFirstRun()
              }}
            >
              Để sau
            </AlertDialogCancel>
            <AlertDialogAction onClick={acceptGuest}>Đưa vào tài khoản</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ShellContext.Provider>
  )
}

function Missing() {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <p className="font-heading text-2xl font-semibold">Không tìm thấy trang này</p>
        <p className="mt-2 text-sm text-muted-foreground">Trang có thể đã bị chuyển vào thùng rác hoặc xoá vĩnh viễn.</p>
        <button onClick={goHome} className="mt-5 text-sm font-medium text-ink underline-offset-4 hover:underline">
          Về trang chủ
        </button>
      </div>
    </div>
  )
}
