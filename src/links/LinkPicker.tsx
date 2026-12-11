import { useMemo, useState } from 'react'
import { Link2 } from 'lucide-react'
import type { PageMeta } from '@/db'
import { normalize, pageTitle, usePages } from '@/lib/app'
import { PageIcon } from '@/components/shell'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSubjects } from '@/subjects/store'
import { useCardItems } from '@/subjects/useSubjectCards'
import { wouldCycle } from './model'
import { linkDeck, useDeckGraph } from './store'

/* Bộ chọn liên kết (có tìm kiếm), hai chiều:
 *  - mode 'deck'  : đang ở một nơi (thư mục / môn) → chọn BỘ THẺ để liên kết vào đây
 *  - mode 'place' : đang ở một bộ thẻ → chọn THƯ MỤC / MÔN để liên kết bộ này vào
 * Liên kết không di chuyển trang. Muốn đổi chỗ thật thì dùng "Chuyển vào…". */

export type PickMode = 'deck' | 'place'

export default function LinkPicker({ mode, id, onClose }: { mode: PickMode; id: string; onClose: () => void }) {
  const pages = usePages()
  const items = useCardItems()
  const graph = useDeckGraph(pages)
  const subjects = useSubjects()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(true)
  const close = () => {
    setOpen(false)
    onClose()
  }

  const byId = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages])
  const color = useMemo(() => new Map((subjects ?? []).map((s) => [s.folderId, s.color])), [subjects])
  const live = (p?: PageMeta) => !!p && !p.trashed && !p.deleted

  // số thẻ theo cây thật (một bộ = trang/thư mục có thẻ trong cây con)
  const totals = useMemo(() => {
    const m = new Map<string, number>()
    for (const it of items ?? []) {
      let cur: string | null = it.pageId
      const seen = new Set<string>()
      while (cur && !seen.has(cur)) {
        seen.add(cur)
        m.set(cur, (m.get(cur) ?? 0) + 1)
        cur = byId.get(cur)?.parentId ?? null
      }
    }
    return m
  }, [items, byId])

  const where = (p: PageMeta) => {
    const names: string[] = []
    for (let cur = p.parentId ? byId.get(p.parentId) : undefined, i = 0; cur && i < 6; cur = cur.parentId ? byId.get(cur.parentId) : undefined, i++) names.unshift(pageTitle(cur))
    return names.join(' / ')
  }

  const rows = useMemo(() => {
    if (!pages || !graph) return null
    const n = normalize(q.trim().toLowerCase())
    const cands = pages.filter((p) => {
      if (p.id === id || !live(p)) return false
      if (mode === 'deck' ? !totals.get(p.id) : p.kind !== 'folder') return false
      return !n || normalize(pageTitle(p).toLowerCase()).includes(n)
    })
    return cands
      .map((p) => {
        const [from, to] = mode === 'deck' ? [id, p.id] : [p.id, id]
        const linked = graph.linked(from).includes(to)
        const state: 'ok' | 'linked' | 'inside' | 'cycle' = linked ? 'linked' : graph.contains(from, to) ? 'inside' : wouldCycle(graph, from, to) ? 'cycle' : 'ok'
        return { p, state, from, to }
      })
      .sort((a, b) => (a.state === 'ok' ? 0 : 1) - (b.state === 'ok' ? 0 : 1) || (color.has(b.p.id) ? 1 : 0) - (color.has(a.p.id) ? 1 : 0) || b.p.updatedAt - a.p.updatedAt)
      .slice(0, 60)
  }, [pages, graph, q, id, mode, totals, color]) // eslint-disable-line react-hooks/exhaustive-deps

  const self = byId.get(id)
  const note = { linked: 'đã liên kết', inside: mode === 'deck' ? 'đã có trong bộ' : 'đã gồm bộ này', cycle: 'tạo vòng lặp' } as const

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b px-4 pt-4 pb-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Link2 className="size-4 text-ink" />
            {mode === 'deck' ? `Liên kết bộ thẻ vào “${pageTitle(self)}”` : `Liên kết “${pageTitle(self)}” vào…`}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {mode === 'deck'
              ? 'Thẻ của bộ được tính vào đây và ôn cùng. Trang vẫn ở chỗ cũ; một bộ dùng được ở nhiều nơi.'
              : 'Chọn thư mục hoặc không gian. Trang vẫn ở chỗ cũ — muốn đổi chỗ thật thì dùng “Chuyển đến…”.'}
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder={mode === 'deck' ? 'Tìm bộ thẻ…' : 'Tìm thư mục, không gian…'} />
          <CommandList className="thin-scroll max-h-[min(55vh,24rem)]">
            <CommandEmpty>{!rows ? 'Đang tải…' : mode === 'deck' ? 'Không có bộ thẻ nào khớp.' : 'Không có thư mục nào khớp.'}</CommandEmpty>
            {rows && rows.length > 0 && (
              <CommandGroup heading={mode === 'deck' ? 'Bộ thẻ' : 'Thư mục và không gian'}>
                {rows.map(({ p, state, from, to }) => (
                  <CommandItem
                    key={p.id}
                    value={p.id}
                    disabled={state !== 'ok'}
                    onSelect={() => {
                      close()
                      void linkDeck(from, to)
                    }}
                    className="py-2"
                  >
                    <PageIcon meta={p} size={16} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{pageTitle(p)}</span>
                        {color.has(p.id) && <span className="size-2 shrink-0 rounded-full" style={{ background: color.get(p.id) }} title="Không gian" />}
                      </span>
                      {p.parentId && <span className="block truncate text-xs text-muted-foreground">{where(p)}</span>}
                    </span>
                    <CommandShortcut className="tracking-normal">{state === 'ok' ? (mode === 'deck' ? `${totals.get(p.id)} thẻ` : color.has(p.id) ? 'Không gian' : '') : note[state]}</CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
