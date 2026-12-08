import { useMemo } from 'react'
import { FileUp } from 'lucide-react'
import { modKey, openPage, pageTitle, relativeTime, usePages } from '@/lib/app'
import { Kbd } from '@/components/ui/kbd'
import { PageIcon, useShell } from './shell'
import { SidebarToggle } from './Topbar'
import { newPage, newPdf } from './Sidebar'

function greeting() {
  const h = new Date().getHours()
  if (h < 11) return 'Chào buổi sáng'
  if (h < 14) return 'Chào buổi trưa'
  if (h < 18) return 'Chào buổi chiều'
  return 'Chào buổi tối'
}

export function Home() {
  const pages = usePages()
  const { openPalette } = useShell()
  const recent = useMemo(
    () => (pages ?? []).filter((p) => !p.trashed).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8),
    [pages],
  )

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center px-3">
        <SidebarToggle />
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pt-10 pb-24 sm:px-10 lg:pt-20">
          <h1 className="font-heading text-4xl font-semibold tracking-tight text-balance">{greeting()}.</h1>
          <p className="mt-2 text-muted-foreground">
            Hôm nay bạn muốn gõ, viết tay hay đánh dấu tài liệu?{' '}
            <button onClick={openPalette} className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
              Tìm nhanh <Kbd>{modKey} K</Kbd>
            </button>
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            <Tile title="Trang văn bản" desc="Gõ “/” để chèn danh sách, việc cần làm, khung vẽ tay." onClick={() => newPage('doc')}>
              <div className="space-y-2 p-4">
                <div className="h-2.5 w-2/3 rounded-full bg-zinc-800" />
                <div className="h-1.5 w-full rounded-full bg-zinc-900/15" />
                <div className="h-1.5 w-5/6 rounded-full bg-zinc-900/15" />
                <div className="flex items-center gap-1.5 pt-1">
                  <span className="size-2.5 rounded-[3px] border border-ink bg-ink" />
                  <div className="h-1.5 w-1/2 rounded-full bg-zinc-900/15" />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] border border-zinc-900/30" />
                  <div className="h-1.5 w-2/5 rounded-full bg-zinc-900/15" />
                </div>
              </div>
            </Tile>
            <Tile title="Sổ viết tay" desc="Giấy kẻ, ô vuông hay chấm. Hỗ trợ lực nhấn của bút." onClick={() => newPage('notebook')}>
              <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
                {[28, 46, 64, 82, 100].map((y) => (
                  <line key={y} x1="0" x2="200" y1={y} y2={y} stroke="var(--paper-line)" strokeWidth="1" />
                ))}
                <line x1="30" x2="30" y1="0" y2="120" stroke="var(--paper-margin)" />
                <path
                  d="M42 40c6-12 14-14 16-6s-8 12-4 4 10-10 14-4 2 8 8 2 8-8 12-2M44 60c10-4 20 2 30-2s16 2 26-1 18 3 30 0"
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path d="M44 78h70" stroke="#ffd43b" strokeOpacity=".6" strokeWidth="9" strokeLinecap="round" />
              </svg>
            </Tile>
            <Tile title="Chú thích PDF" desc="Mở giáo trình, tài liệu rồi viết, tô sáng trực tiếp." onClick={() => newPdf()}>
              <div className="relative h-full p-4">
                <FileUp className="absolute top-3 right-3 size-4 text-muted-foreground" />
                <div className="space-y-2 pt-1">
                  <div className="h-1.5 w-full rounded-full bg-zinc-900/15" />
                  <div className="relative h-1.5 w-11/12 rounded-full bg-zinc-900/15">
                    <span className="absolute -inset-y-1 left-3 w-1/2 rounded-sm bg-[#ffd43b]/60" />
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-900/15" />
                  <div className="h-1.5 w-3/4 rounded-full bg-zinc-900/15" />
                </div>
                <svg viewBox="0 0 100 30" className="absolute bottom-3 left-4 h-7 w-24" aria-hidden>
                  <path d="M4 20c8-10 14 6 22-4s12 8 20-2" fill="none" stroke="#d1323f" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </div>
            </Tile>
          </div>

          {recent.length > 0 && (
            <section className="mt-14">
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">Mở gần đây</h2>
              <ul className="divide-y divide-border/70">
                {recent.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => openPage(p.id)}
                      className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent"
                    >
                      <PageIcon meta={p} size={17} />
                      <span className="min-w-0 flex-1 truncate">{pageTitle(p)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(p.updatedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function Tile({ title, desc, onClick, children }: { title: string; desc: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="group text-left outline-none"
    >
      <div className="h-32 overflow-hidden rounded-xl border bg-paper shadow-sm transition-[transform,box-shadow] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
        {children}
      </div>
      <div className="mt-3 font-medium">{title}</div>
      <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{desc}</p>
    </button>
  )
}
