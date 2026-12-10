import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Link2 } from 'lucide-react'
import type { JSONContent } from '@tiptap/react'
import { db } from '@/db'
import { openPage, pageTitle, usePages } from '@/lib/app'
import { cn } from '@/lib/utils'
import { PageIcon } from '@/components/shell'

/* Liên kết ngược: những trang có “@nhắc tới” trang này, kèm câu chứa lời nhắc */

interface Ref {
  pageId: string
  snippets: string[]
}

function inlineText(n: JSONContent, target: string, titles: Map<string, string>): string {
  if (n.type === 'text') return n.text ?? ''
  if (n.type === 'pageMention') {
    const id = n.attrs?.pageId as string
    const t = titles.get(id) ?? 'trang'
    return id === target ? `⟦${t}⟧` : `@${t}`
  }
  if (n.type === 'inlineMath') return n.attrs?.latex ?? ''
  return (n.content ?? []).map((c) => inlineText(c, target, titles)).join('')
}

/** Tìm các khối văn bản có nhắc tới trang đích */
function findSnippets(doc: JSONContent, target: string, titles: Map<string, string>): string[] {
  const out: string[] = []
  const walk = (n: JSONContent) => {
    const kids = n.content ?? []
    const textblock = kids.some((c) => c.type === 'text' || c.type === 'pageMention')
    if (textblock) {
      if (kids.some((c) => c.type === 'pageMention' && c.attrs?.pageId === target)) out.push(inlineText(n, target, titles))
      return
    }
    kids.forEach(walk)
  }
  walk(doc)
  return out
}

export function Backlinks({ pageId }: { pageId: string }) {
  const pages = usePages()
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [open, setOpen] = useState(true)

  const live = useMemo(() => new Map((pages ?? []).filter((p) => !p.trashed && !p.deleted).map((p) => [p.id, p])), [pages])
  const titles = useMemo(() => new Map([...live.values()].map((p) => [p.id, pageTitle(p)])), [live])
  // Danh sách trang đổi mỗi lần chính trang này lưu (updatedAt) → bỏ qua lần lưu của trang đang mở,
  // vẫn quét lại khi trang khác đổi (có thể vừa thêm lời nhắc) hoặc đổi tên
  const docsKey = useMemo(
    () =>
      [...live.values()]
        .map((p) => `${p.id}\u0001${p.kind}\u0001${titles.get(p.id)}\u0001${p.id === pageId ? '' : p.updatedAt}`)
        .join('\u0002'),
    [live, titles, pageId],
  )
  const latest = useRef({ live, titles })
  latest.current = { live, titles }

  useEffect(() => {
    let alive = true
    const scan = async () => {
      const { live, titles } = latest.current
      const needle = `"pageId":"${pageId}"`
      const found: Ref[] = []
      // Chỉ đọc trang văn bản còn sống (sổ viết tay/PDF không có lời nhắc, đọc lên rất nặng)
      const ids = [...live.values()].filter((p) => p.kind === 'doc' && p.id !== pageId).map((p) => p.id)
      for (const c of await db.contents.bulkGet(ids)) {
        if (!c?.doc) continue
        const json = JSON.stringify(c.doc)
        if (!json.includes(needle)) continue
        const snippets = findSnippets(c.doc, pageId, titles)
        if (snippets.length) found.push({ pageId: c.id, snippets })
      }
      if (alive) setRefs(found)
    }
    // Quét lúc rảnh: không giành CPU với lúc dựng trình soạn thảo (liên kết ngược nằm cuối trang)
    const idle = typeof window.requestIdleCallback === 'function'
    const handle = idle ? window.requestIdleCallback(() => void scan(), { timeout: 1500 }) : window.setTimeout(() => void scan(), 300)
    // Quay lại tab/cửa sổ → quét lại (có thể vừa thêm lời nhắc ở trang khác)
    const onFocus = () => document.visibilityState === 'visible' && scan()
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      alive = false
      if (idle) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [pageId, docsKey])

  const shown = (refs ?? []).filter((r) => live.has(r.pageId))
  if (!shown.length) return null

  return (
    <section aria-label="Liên kết ngược" className="mt-10 border-t pt-4">
      <button
        onClick={() => setOpen((o) => !o)}
        className="-ml-1 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={open}
      >
        <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        <Link2 className="size-3.5" />
        Được nhắc tới ở {shown.length} trang
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {shown.map((r) => {
            const p = live.get(r.pageId)!
            return (
              <li key={r.pageId}>
                <button
                  onClick={() => openPage(r.pageId)}
                  className="w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <PageIcon meta={p} size={14} />
                    <span className="truncate">{pageTitle(p)}</span>
                  </span>
                  {r.snippets.slice(0, 2).map((s, i) => (
                    <Snippet key={i} text={s} />
                  ))}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Câu chứa lời nhắc; tên trang này được tô đậm */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(⟦[^⟧]*⟧)/)
  return (
    <p className="mt-1 line-clamp-2 pl-[22px] text-[13px] leading-snug text-muted-foreground">
      {parts.map((p, i) =>
        p.startsWith('⟦') ? (
          <mark key={i} className="rounded bg-ink-soft px-0.5 font-medium text-ink">
            {p.slice(1, -1)}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  )
}
