import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSONContent } from '@tiptap/react'
import { cloudEnabled, loadSupabase } from '@/lib/supabase'
import { navigate } from '@/lib/router'
import { relativeTime } from '@/lib/app'
import type { NotebookData } from '@/db'
import { InkSurface } from '@/ink/InkSurface'
import { PdfLayer } from '@/ink/pdf'
import { ChevronLeft, FileText, FolderClosed, NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/button'

const ReadOnlyDoc = lazy(() => import('@/editor/DocView').then((m) => ({ default: m.ReadOnlyDoc })))

interface Shared {
  id: string
  user_id: string
  parent_id: string | null
  kind: 'doc' | 'notebook' | 'folder'
  title: string
  icon: string
  updated_at: number
  doc: JSONContent | null
  notebook: NotebookData | null
}

/** Trang con / mục trong thư mục đã chia sẻ (máy chủ chỉ trả những mục nằm trong cây được chia sẻ) */
interface Child {
  id: string
  kind: 'doc' | 'notebook' | 'folder'
  title: string
  icon: string
  updated_at: number
}

const open = (id: string) => navigate(`/s/${id}`)

const NOOP_SETTINGS = { tool: 'pen' as const, color: '#000', size: 3, eraserSize: 10, penOnly: true }

/** Trang chia sẻ công khai: ai có đường dẫn cũng xem được, không cần đăng nhập */
export function PublicPage({ id }: { id: string }) {
  const [page, setPage] = useState<Shared | null | undefined>(undefined)
  const [kids, setKids] = useState<Child[]>([])
  const [parent, setParent] = useState<Child | null>(null)

  useEffect(() => {
    if (!cloudEnabled) return setPage(null)
    let alive = true
    setPage(undefined)
    setKids([])
    setParent(null)
    ;(async () => {
      const supabase = (await loadSupabase())!
      // Máy chủ chỉ trả trang khi nó hoặc một thư mục cha đang bật chia sẻ (RLS is_shared_page)
      const [{ data: meta }, { data: content }] = await Promise.all([
        supabase.from('pages').select('id, user_id, parent_id, kind, title, icon, updated_at, trashed, deleted').eq('id', id).maybeSingle(),
        supabase.from('page_contents').select('doc, notebook').eq('id', id).maybeSingle(),
      ])
      if (!alive) return
      if (!meta || meta.trashed || meta.deleted || (meta.kind !== 'folder' && !content)) return setPage(null)
      setPage({ ...meta, doc: content?.doc ?? null, notebook: content?.notebook ?? null })
      const [{ data: children }, { data: up }] = await Promise.all([
        supabase
          .from('pages')
          .select('id, kind, title, icon, updated_at')
          .eq('parent_id', id)
          .eq('user_id', meta.user_id)
          .eq('trashed', false)
          .eq('deleted', false)
          .order('sort_order'),
        meta.parent_id
          ? supabase.from('pages').select('id, kind, title, icon, updated_at').eq('id', meta.parent_id).eq('user_id', meta.user_id).eq('trashed', false).eq('deleted', false).maybeSingle()
          : Promise.resolve({ data: null }),
      ])
      if (!alive) return
      setKids((children ?? []) as Child[])
      setParent((up as Child | null) ?? null)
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
      ) : page.kind === 'notebook' ? (
        <>
          <SharedNotebook page={page} parent={parent} />
          {kids.length > 0 && (
            <div className="mx-auto max-w-[46rem] px-6 pb-24">
              <Children kids={kids} />
            </div>
          )}
        </>
      ) : (
        <article className="mx-auto w-full max-w-[46rem] px-6 pt-12 pb-32 sm:px-12 lg:pt-20">
          <Title page={page} parent={parent} />
          {page.kind === 'doc' && <Suspense fallback={null}>{page.doc && <ReadOnlyDoc content={page.doc} />}</Suspense>}
          {page.kind === 'folder' && kids.length === 0 ? (
            <p className="text-sm text-muted-foreground">Thư mục này chưa có trang nào.</p>
          ) : (
            <Children kids={kids} heading={page.kind === 'folder' ? undefined : 'Trang con'} />
          )}
        </article>
      )}
    </div>
  )
}

function Children({ kids, heading }: { kids: Child[]; heading?: string }) {
  if (!kids.length) return null
  return (
    <section className={heading ? 'mt-12 border-t pt-6' : ''}>
      {heading && <h2 className="mb-2 text-xs font-medium text-muted-foreground">{heading}</h2>}
      <ul className="grid gap-0.5">
        {kids.map((k) => (
          <li key={k.id}>
            <button onClick={() => open(k.id)} className="flex h-10 w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-accent">
              <span className="grid size-5 shrink-0 place-items-center text-muted-foreground">
                {k.icon ? <span className="text-base leading-none">{k.icon}</span> : k.kind === 'folder' ? <FolderClosed className="size-4" /> : k.kind === 'notebook' ? <NotebookPen className="size-4" /> : <FileText className="size-4" />}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{k.title || 'Trang chưa đặt tên'}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(Number(k.updated_at))}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Title({ page, parent }: { page: Shared; parent?: Child | null }) {
  return (
    <header className="mb-6">
      {parent && (
        <button onClick={() => open(parent.id)} className="mb-4 inline-flex max-w-full items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ChevronLeft className="size-4 shrink-0" />
          <span className="truncate">{parent.title || 'Trang chưa đặt tên'}</span>
        </button>
      )}
      {page.icon && <div className="mb-3 text-[3.25rem] leading-none">{page.icon}</div>}
      <h1 className="font-heading text-[2.5rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance">{page.title || 'Trang chưa đặt tên'}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Cập nhật {relativeTime(Number(page.updated_at))}</p>
    </header>
  )
}

function SharedNotebook({ page, parent }: { page: Shared; parent: Child | null }) {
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
        <Title page={page} parent={parent} />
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
