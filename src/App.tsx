import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db'
import { goHome, readLocal, useRoute, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Sidebar } from '@/components/Sidebar'
import { Home } from '@/components/Home'
import { Trash } from '@/components/Trash'
import { CommandPalette } from '@/components/CommandPalette'
import { ShellContext } from '@/components/shell'
import { seedIfFirstRun } from '@/seed'

// Tách gói: trình soạn thảo và sổ tay chỉ tải khi cần
const DocView = lazy(() => import('@/editor/DocView').then((m) => ({ default: m.DocView })))
const NotebookView = lazy(() => import('@/components/Notebook').then((m) => ({ default: m.NotebookView })))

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
  const isMobile = useIsMobile()
  const [desktopOpen, setDesktopOpen] = useState(() => readLocal('fn:shell', { sidebar: true }).sidebar)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const sidebarOpen = isMobile ? mobileOpen : desktopOpen

  const toggleSidebar = useCallback(() => {
    if (isMobile) setMobileOpen((o) => !o)
    else
      setDesktopOpen((o) => {
        writeLocal('fn:shell', { sidebar: !o })
        return !o
      })
  }, [isMobile])

  useEffect(() => {
    seedIfFirstRun()
  }, [])

  // Đóng ngăn kéo trên điện thoại khi chuyển trang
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
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSidebar])

  const pageId = route.name === 'page' ? route.id : null
  const meta = useLiveQuery(() => (pageId ? db.pages.get(pageId) : undefined), [pageId])

  let view: React.ReactNode
  if (route.name === 'trash') view = <Trash />
  else if (route.name === 'page') {
    if (meta === undefined) view = null
    else if (!meta || meta.trashed) view = <Missing />
    else view = meta.kind === 'notebook' ? <NotebookView meta={meta} /> : <DocView meta={meta} />
  } else view = <Home />

  return (
    <ShellContext.Provider value={{ sidebarOpen, toggleSidebar, openPalette: () => setPaletteOpen(true), isMobile }}>
      <div className="flex h-dvh overflow-hidden">
        {/* Máy tính: thanh bên co giãn mượt; điện thoại: ngăn kéo phủ lên */}
        {isMobile ? (
          <>
            <div
              className={cn('fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] transition-opacity duration-200', mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0')}
              onClick={() => setMobileOpen(false)}
              aria-hidden
            />
            <div
              className={cn(
                'fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] shadow-2xl transition-transform duration-250 ease-out',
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
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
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
