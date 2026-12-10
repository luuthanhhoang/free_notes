import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSONContent } from '@tiptap/react'
import { cloudEnabled, loadSupabase } from '@/lib/supabase'
import { navigate } from '@/lib/router'
import { relativeTime } from '@/lib/app'
import type { NotebookData } from '@/db'
import { InkSurface } from '@/ink/InkSurface'
import { PdfLayer } from '@/ink/pdf'
import { Button } from '@/components/ui/button'

const ReadOnlyDoc = lazy(() => import('@/editor/DocView').then((m) => ({ default: m.ReadOnlyDoc })))

interface Shared {
  id: string
  user_id: string
  kind: 'doc' | 'notebook'
  title: string
  icon: string
  updated_at: number
  doc: JSONContent | null
  notebook: NotebookData | null
}

const NOOP_SETTINGS = { tool: 'pen' as const, color: '#000', size: 3, eraserSize: 10, penOnly: true }

/** Trang chia sẻ công khai: ai có đường dẫn cũng xem được, không cần đăng nhập */
export function PublicPage({ id }: { id: string }) {
  const [page, setPage] = useState<Shared | null | undefined>(undefined)

  useEffect(() => {
    if (!cloudEnabled) return setPage(null)
    let alive = true
    ;(async () => {
      const supabase = (await loadSupabase())!
      const [{ data: meta }, { data: content }] = await Promise.all([
        supabase.from('pages').select('id, user_id, kind, title, icon, updated_at').eq('id', id).eq('is_public', true).maybeSingle(),
        supabase.from('page_contents').select('doc, notebook').eq('id', id).maybeSingle(),
      ])
      if (!alive) return
      setPage(meta && content ? { ...meta, ...content } : null)
    })()
    return () => {
      alive = false
    }
  }, [id])

  useEffect(() => {
    if (page) document.title = `${page.title || 'Trang chưa đặt tên'} — Mực`
    return () => {
      document.title = 'Mực — sổ ghi chú'
    }
  }, [page])

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-border/60 bg-background/80 px-4 backdrop-blur-md">
        <button onClick={() => navigate('/')} className="flex items-center gap-2">
          <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
            <rect width="32" height="32" rx="8" className="fill-ink" />
            <path d="M9 22.5c3-1 5-5 7-9 1.5-3 3.5-4.5 5.5-4 1.5.5 1.5 2.5 0 4.5-2 3-5.5 5.5-8.5 7" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
          <span className="font-heading font-semibold">Mực</span>
        </button>
        <Button size="sm" variant="outline" onClick={() => navigate('/signup')}>
          Tạo ghi chú miễn phí
        </Button>
      </header>

      {page === undefined ? (
        <div className="mx-auto max-w-[46rem] space-y-3 px-6 pt-20" aria-busy>
          <div className="h-10 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-4 w-full animate-pulse rounded bg-muted" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
        </div>
      ) : page === null ? (
        <div className="grid place-items-center px-6 pt-32 text-center">
          <div>
            <p className="font-heading text-2xl font-semibold">Trang này không còn được chia sẻ</p>
            <p className="mt-2 text-sm text-muted-foreground">Chủ trang có thể đã tắt chia sẻ hoặc xoá trang.</p>
          </div>
        </div>
      ) : page.kind === 'doc' ? (
        <article className="mx-auto w-full max-w-[46rem] px-6 pt-12 pb-32 sm:px-12 lg:pt-20">
          <Title page={page} />
          <Suspense fallback={null}>{page.doc && <ReadOnlyDoc content={page.doc} />}</Suspense>
        </article>
      ) : (
        <SharedNotebook page={page} />
      )}
    </div>
  )
}

function Title({ page }: { page: Shared }) {
  return (
    <header className="mb-6">
      {page.icon && <div className="mb-3 text-[3.25rem] leading-none">{page.icon}</div>}
      <h1 className="font-heading text-[2.5rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance">{page.title || 'Trang chưa đặt tên'}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Cập nhật {relativeTime(Number(page.updated_at))}</p>
    </header>
  )
}

function SharedNotebook({ page }: { page: Shared }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(800)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.min(860, e.contentRect.width - 32)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const nb = page.notebook
  return (
    <div ref={ref} className="min-h-[calc(100dvh-3rem)] bg-desk pb-24">
      <div className="mx-auto px-4 pt-10" style={{ maxWidth: w + 32 }}>
        <Title page={page} />
      </div>
      <div className="flex flex-col items-center gap-6">
        {nb?.sheets.map((s) => (
          <div key={s.id} className="overflow-hidden rounded-[3px] shadow-sheet" style={{ width: w }}>
            <InkSurface
              width={s.width}
              height={s.height}
              displayWidth={w}
              strokes={s.strokes}
              items={s.items}
              ownerId={page.user_id}
              onChange={() => {}}
              settings={NOOP_SETTINGS}
              paper={s.pdfPage ? undefined : (s.paper ?? nb.paper)}
              readOnly
              background={nb.pdfId && s.pdfPage ? <PdfLayer pdfId={nb.pdfId} pageNum={s.pdfPage} displayWidth={w} ownerId={page.user_id} /> : undefined}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
