import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { ArrowRight, ChartNoAxesColumn, Search } from 'lucide-react'
import { goRecap, modKey, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/ui/kbd'
import { useShell } from './shell'
import { ScrollPage } from './ScrollPage'
import { newPage, newPdf } from './Sidebar'
import { WelcomeCard } from './WelcomeCard'

// Kệ "Gần đây" kéo theo phần xem trước sổ tay → tải sau, trang chủ vẫn mở tức thì
const RecentShelf = lazy(() => import('./RecentShelf'))
const TodayPanel = lazy(() => import('@/planner/TodayPanel'))
const HomeGoals = lazy(() => import('@/goals/HomeGoals'))

function greeting() {
  const h = new Date().getHours()
  if (h < 11) return 'Chào buổi sáng'
  if (h < 14) return 'Chào buổi trưa'
  if (h < 18) return 'Chào buổi chiều'
  return 'Chào buổi tối'
}

function todayLabel() {
  const s = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function Home() {
  const pages = usePages()
  const { openPalette, openTemplates } = useShell()
  const recent = useMemo(
    () => (pages ?? []).filter((p) => !p.trashed && !p.deleted && p.kind !== 'folder').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8),
    [pages],
  )

  return (
    <ScrollPage>
        <div className="mx-auto w-full max-w-4xl px-6 pt-6 pb-24 sm:px-10 lg:pt-14">
          <p className="text-sm text-muted-foreground">{todayLabel()}</p>
          <h1 className="relative mt-1 inline-block font-heading text-[2.6rem] leading-tight font-semibold tracking-[-0.015em] sm:text-5xl">
            {greeting()}.
            {/* Nét mực gạch chân — chuyển động duy nhất của trang, vẽ một lần khi mở */}
            <svg viewBox="0 0 300 18" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3.5 w-[88%]" aria-hidden>
              <path
                d="M3 11c38-6 76-8 116-5s80 6 118 1 44-5 60-3"
                fill="none"
                stroke="var(--ink)"
                strokeWidth="3.2"
                strokeLinecap="round"
                className="ink-draw"
                pathLength={1}
              />
            </svg>
          </h1>

          <button
            onClick={openPalette}
            className="mt-8 flex h-11 w-full max-w-md items-center gap-2.5 rounded-xl border bg-card px-3.5 text-left text-sm text-muted-foreground shadow-card transition-colors hover:border-foreground/20 hover:text-foreground"
          >
            <Search className="size-4" />
            <span className="flex-1">Tìm trang, sổ tay, nội dung…</span>
            <Kbd className="max-sm:hidden">{modKey} K</Kbd>
          </button>

          <WelcomeCard />

          <Suspense fallback={<div className="mt-10 h-24" />}>
            <HomeGoals />
          </Suspense>

          <Suspense fallback={<div className="mt-12 h-64" />}>
            <TodayPanel />
          </Suspense>

          {/* Tổng kết ngày: nổi hơn vào buổi tối */}
          <button
            onClick={() => goRecap()}
            className={cn(
              'group mt-3 flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm shadow-card transition-colors hover:border-foreground/20',
              new Date().getHours() >= 17 ? 'bg-card' : 'bg-transparent shadow-none',
            )}
          >
            <ChartNoAxesColumn className="size-4 shrink-0 text-ink" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">Tổng kết ngày</span>
              <span className="text-muted-foreground max-sm:hidden"> · hôm nay học được gì, ngày mai làm gì</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>

          {/* Mặt bàn với đồ dùng thật: mỗi thứ là một cách bắt đầu */}
          <section aria-labelledby="start" className="mt-12">
            <h2 id="start" className="mb-3 text-sm font-medium text-foreground/80">
              Bắt đầu
            </h2>
            <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-desk p-3 sm:p-4 md:grid-cols-4">
              <DeskItem title="Trang văn bản" desc="Gõ “/” để chèn bảng, việc cần làm, công thức" onClick={() => newPage('doc')}>
                <SheetArt />
              </DeskItem>
              <DeskItem title="Sổ viết tay" desc="Viết bằng bút, có lực nhấn" onClick={() => newPage('notebook')}>
                <NotebookArt />
              </DeskItem>
              <DeskItem title="Chú thích PDF" desc="Viết, tô sáng lên giáo trình" onClick={() => newPdf()}>
                <PdfArt />
              </DeskItem>
              <DeskItem title="Mẫu ghi chú" desc="Bài giảng, biên bản họp, nhật ký…" onClick={() => openTemplates()}>
                <TemplatesArt />
              </DeskItem>
            </div>
          </section>

          {recent.length > 0 && (
            <section aria-labelledby="recent" className="mt-14">
              <h2 id="recent" className="mb-4 text-sm font-medium text-foreground/80">
                Gần đây
              </h2>
              <Suspense fallback={<ShelfSkeleton n={Math.min(recent.length, 4)} />}>
                <RecentShelf pages={recent} />
              </Suspense>
            </section>
          )}
        </div>
    </ScrollPage>
  )
}

function DeskItem({ title, desc, onClick, children }: { title: string; desc: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="group flex flex-col items-center rounded-xl px-2 pt-5 pb-3 text-center outline-none transition-colors hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-background/30"
    >
      <div className="flex h-32 items-end justify-center transition-transform duration-200 ease-out group-hover:-translate-y-1 group-active:translate-y-0">
        {children}
      </div>
      <div className="mt-4 text-sm font-medium">{title}</div>
      <p className="mt-0.5 text-xs leading-snug text-muted-foreground text-balance">{desc}</p>
    </button>
  )
}

/* ---------- Đồ dùng trên bàn (vẽ bằng CSS/SVG, giữ nét chung: giấy trắng, mực tím, bút dạ vàng) ---------- */

const line = 'h-[3px] rounded-full bg-zinc-900/12'

function SheetArt() {
  return (
    <div className="relative h-[124px] w-[96px] rotate-[-2deg] bg-paper shadow-sheet [clip-path:polygon(0_0,78%_0,100%_17%,100%_100%,0_100%)]">
      {/* góc giấy gấp */}
      <span className="absolute top-0 right-0 size-[21px] bg-gradient-to-bl from-transparent from-50% to-zinc-200 to-50%" />
      <div className="space-y-2 p-3 pt-4">
        <div className="h-1.5 w-3/5 rounded-full bg-zinc-800" />
        <div className={line} />
        <div className={cn(line, 'w-5/6')} />
        <div className="flex items-center gap-1 pt-0.5">
          <span className="size-2 rounded-[2px] bg-ink" />
          <div className={cn(line, 'flex-1')} />
        </div>
        <div className="flex items-center gap-1">
          <span className="size-2 rounded-[2px] border border-zinc-900/30" />
          <div className={cn(line, 'w-2/3')} />
        </div>
      </div>
    </div>
  )
}

function NotebookArt() {
  return (
    <div className="relative h-[124px] w-[98px] rotate-[1.5deg] rounded-[3px_9px_9px_3px] bg-ink shadow-sheet">
      {/* gáy sổ */}
      <span className="absolute inset-y-0 left-0 w-2.5 rounded-l-[3px] bg-black/25" />
      {/* nhãn */}
      <div className="absolute top-5 left-6 right-4 space-y-1 rounded-[3px] bg-paper/95 px-2 py-2">
        <div className="h-1 w-4/5 rounded-full bg-zinc-800/70" />
        <div className="h-1 w-1/2 rounded-full bg-zinc-800/30" />
      </div>
      {/* dây thun */}
      <span className="absolute inset-y-0 right-4 w-1.5 bg-black/30" />
      <span className="absolute inset-y-0 right-4 w-px translate-x-px bg-white/20" />
    </div>
  )
}

function PdfArt() {
  return (
    <div className="relative h-[124px] w-[96px] rotate-[2.5deg] bg-paper shadow-sheet">
      {/* giấy dán đánh dấu */}
      <span className="absolute -top-2 right-3 h-5 w-3 rounded-[1px] bg-marker shadow-card" />
      <span className="absolute top-2 left-2 rounded-[2px] bg-[#d1323f] px-1 text-[7px] leading-3 font-bold text-white">PDF</span>
      <div className="space-y-2 p-3 pt-7">
        <div className={line} />
        <div className="relative">
          <div className={line} />
          <span className="absolute -inset-y-1 left-2 w-3/5 rounded-[2px] bg-marker/70 mix-blend-multiply" />
        </div>
        <div className={cn(line, 'w-11/12')} />
        <div className={line} />
        <div className={cn(line, 'w-3/4')} />
      </div>
      <svg viewBox="0 0 80 22" className="absolute bottom-2.5 left-2.5 h-4 w-16" aria-hidden>
        <path d="M3 15c7-9 12 5 19-3s11 7 18-1 10 6 17-1" fill="none" stroke="#d1323f" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </div>
  )
}

function TemplatesArt() {
  const card = 'absolute bottom-0 h-[112px] w-[84px] bg-paper shadow-sheet p-2 origin-bottom'
  return (
    <div className="relative h-[124px] w-[120px]">
      <div className={cn(card, 'left-1 -rotate-[9deg]')}>
        <div className="text-[10px] leading-none">📔</div>
      </div>
      <div className={cn(card, 'right-1 rotate-[8deg]')}>
        <div className="text-[10px] leading-none">📋</div>
      </div>
      <div className={cn(card, 'left-[18px] space-y-1.5')}>
        <div className="text-[11px] leading-none">🎓</div>
        <div className="h-1 w-4/5 rounded-full bg-zinc-800/70" />
        <div className={line} />
        <div className="grid grid-cols-2 gap-px pt-0.5">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="h-2.5 border border-zinc-900/15" />
          ))}
        </div>
        <div className={cn(line, 'w-2/3')} />
      </div>
    </div>
  )
}

function ShelfSkeleton({ n }: { n: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <div className="aspect-[4/3] animate-pulse rounded-lg bg-muted" />
          <div className="mt-2 h-3.5 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  )
}
