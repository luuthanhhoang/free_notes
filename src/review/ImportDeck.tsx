import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, FileUp, Loader2, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { db } from '@/db'
import { openPage, pickFile, toast } from '@/lib/app'
import { importDeck, parseDeckFile, type ParsedDeck } from './deckImport'
import { importErrorText } from '@/importer/errors'
import { htmlText } from '@/importer/html'
import { STARTER_DECKS } from './starterDecks'

/* “Nhập bộ thẻ”: từ tệp Anki (.apkg → bộ nhập Anki), CSV / TSV / JSON (xem trước rồi mới tạo), hoặc một bộ có sẵn của Mực.
 * Có `parentId` → bộ thẻ được tạo ngay trong thư mục / môn đó thay vì ở gốc. */

export function ImportDeckDialog({ onClose, parentId = null, placeTitle }: { onClose: () => void; parentId?: string | null; placeTitle?: string }) {
  const [parsed, setParsed] = useState<(ParsedDeck & { file: string }) | null>(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // bộ có sẵn đã thêm (theo tên trang còn sống) — tránh thêm trùng
  const existing = useLiveQuery(async () => new Set((await db.pages.filter((p) => !p.trashed && !p.deleted).toArray()).map((p) => p.title)), [])

  const choose = async () => {
    const f = await pickFile('.csv,.tsv,.txt,.json,.apkg,.colpkg')
    if (!f) return
    if (/\.(apkg|colpkg)$/i.test(f.name)) {
      onClose()
      void import('@/importer/open').then((m) => m.openImporter({ parentId, only: 'anki', files: [f], title: placeTitle }))
      return
    }
    setErr(null)
    try {
      const d = await parseDeckFile(f)
      setParsed({ ...d, file: f.name })
      setTitle(d.title)
    } catch (e) {
      setParsed(null)
      setErr(importErrorText(e, f.name))
    }
  }

  const create = async (d: ParsedDeck & { icon?: string; description?: string }, key: string) => {
    setBusy(key)
    try {
      const id = await importDeck(d, parentId)
      onClose()
      toast(`Đã thêm ${d.cards.length} thẻ vào “${d.title}”`, { label: 'Mở trang', run: () => openPage(id) })
    } catch (e) {
      toast(`Không tạo được bộ thẻ: ${importErrorText(e)}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{placeTitle ? `Nhập bộ thẻ vào “${placeTitle}”` : 'Nhập bộ thẻ'}</DialogTitle>
          <DialogDescription>Mỗi bộ là một trang thẻ ghi nhớ, tự vào lịch ôn. Sửa thẻ ngay trong trang như ghi chú bình thường.</DialogDescription>
        </DialogHeader>

        {parsed ? (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Tên bộ thẻ</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink-soft"
              />
            </label>
            <div className="overflow-hidden rounded-xl border">
              <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
                <span className="truncate">{parsed.file}</span>
                <span className="shrink-0 tabular-nums">{parsed.cards.length} thẻ</span>
              </div>
              <ul className="thin-scroll max-h-52 divide-y overflow-y-auto text-[13px]">
                {parsed.cards.slice(0, 50).map((c, i) => (
                  <li key={i} className="grid grid-cols-2 gap-3 px-3 py-1.5">
                    <span className="truncate font-medium">{c.html ? htmlText(c.front) : c.front}</span>
                    <span className="truncate text-muted-foreground">{c.html ? htmlText(c.back) : c.back}</span>
                  </li>
                ))}
              </ul>
            </div>
            {parsed.missingMedia ? (
              <p className="text-xs text-muted-foreground">
                Thẻ nhắc tới {parsed.missingMedia} ảnh / âm thanh nhưng tệp văn bản không chứa các tệp này nên sẽ bỏ qua. Muốn giữ, trong Anki chọn Xuất → “Anki Deck Package (.apkg)” kèm media rồi nhập tệp đó.
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setParsed(null)}>
                Chọn tệp khác
              </Button>
              <Button onClick={() => create({ title: title.trim() || parsed.title, cards: parsed.cards }, 'file')} disabled={!!busy}>
                {busy === 'file' ? <Loader2 className="animate-spin" /> : <Check />} Tạo bộ {parsed.cards.length} thẻ
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <button
              onClick={choose}
              className="flex w-full items-center gap-3 rounded-xl border border-dashed p-4 text-left transition-colors hover:border-ink/40 hover:bg-accent/50"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-card text-ink shadow-card">
                <FileUp className="size-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">Chọn tệp Anki (.apkg), CSV, TSV hoặc JSON</span>
                <span className="block text-xs text-muted-foreground">Anki: .apkg giữ deck con, ảnh, âm thanh, lịch ôn; tệp .txt xuất từ Anki cũng đọc được. Excel / Google Sheets: Tải xuống → CSV; cột 1 mặt trước, cột 2 mặt sau, cột 4 ví dụ.</span>
              </span>
            </button>
            {err && <p className="text-sm text-destructive">{err}</p>}

            <div>
              <div className="mb-1.5 eyebrow">Bộ có sẵn</div>
              <div className="divide-y overflow-hidden rounded-xl border">
                {STARTER_DECKS.map((d) => {
                  const added = existing?.has(d.title)
                  return (
                    <div key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                      <span className="text-lg leading-none">{d.icon}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{d.title}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {d.cards.length} thẻ · {d.description}
                        </div>
                      </div>
                      <Button size="sm" variant={added ? 'ghost' : 'outline'} className="shrink-0 rounded-full" disabled={!!busy || added} onClick={() => create(d, d.id)}>
                        {busy === d.id ? <Loader2 className="animate-spin" /> : added ? <Check /> : <Plus />}
                        {added ? 'Đã thêm' : 'Thêm'}
                      </Button>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
