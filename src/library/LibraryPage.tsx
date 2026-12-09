import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Check, Download, FileUp, Library, Loader2, Search, Sparkles, Trash2, Upload, Users } from 'lucide-react'
import { SidebarToggle } from '@/components/Topbar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { navigate, openPage, pageTitle, pickFile, toast, usePages } from '@/lib/app'
import { db, type InstalledPack, type PackKind } from '@/db'
import { cloudEnabled } from '@/lib/supabase'
import { useAuth } from '@/sync/auth'
import { openLookup } from '@/lookup/LookupLayer'
import {
  KIND_LABEL,
  deckFromPage,
  deleteCommunityPack,
  fetchPackData,
  installPack,
  listCommunity,
  parsePackFile,
  publishPack,
  templateFromPage,
  uninstallPack,
  type CommunityPack,
  type Pack,
  type PackData,
} from './packs'
import { STARTER } from './starter'

/* Thư viện: gói từ điển, bộ thẻ, mẫu trang — do Mực soạn sẵn hoặc cộng đồng đóng góp. */

const TONE: Record<PackKind, { cover: string; chip: string; icon: string }> = {
  dictionary: { cover: 'from-indigo-500/20 via-violet-400/10 to-transparent', chip: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300', icon: '📘' },
  deck: { cover: 'from-amber-400/25 via-orange-300/10 to-transparent', chip: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', icon: '🗂️' },
  template: { cover: 'from-emerald-400/25 via-teal-300/10 to-transparent', chip: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', icon: '📄' },
}
const unit = (k: PackKind) => (k === 'dictionary' ? 'mục từ' : k === 'deck' ? 'thẻ' : 'trang')

type Filter = PackKind | 'all'

export default function LibraryPage() {
  const { user, profile } = useAuth()
  const [tab, setTab] = useState<'explore' | 'installed'>('explore')
  const [kind, setKind] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'popular' | 'new'>('popular')
  const [community, setCommunity] = useState<CommunityPack[] | null>(null)
  const [cErr, setCErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const installed = useLiveQuery(() => db.packs.toArray(), [])
  const have = useMemo(() => new Map((installed ?? []).map((p) => [p.id, p])), [installed])

  const load = () => {
    if (!cloudEnabled) return setCommunity([])
    setCErr(null)
    listCommunity({ kind, q, sort }).then(setCommunity, (e) => {
      setCommunity([])
      setCErr(/relation|does not exist|schema cache|404/i.test(String(e?.message ?? e)) ? 'missing' : 'error')
    })
  }
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, q, sort])

  const match = (p: Pack) => (kind === 'all' || p.kind === kind) && (!q.trim() || (p.title + ' ' + p.description + ' ' + (p.tags ?? []).join(' ')).toLowerCase().includes(q.trim().toLowerCase()))
  const starter = STARTER.filter(match)

  const install = async (p: Pack, source: InstalledPack['source']) => {
    setBusy(p.id)
    try {
      const data: PackData = p.data ?? (await fetchPackData(p.id))
      const rec = await installPack({ ...p, data }, source)
      if (rec.kind === 'dictionary') toast(`Đã cài “${p.title}”. Bôi đen một từ ở bất kỳ đâu để tra.`, { label: 'Thử ngay', run: () => openLookup(data && 'entries' in data ? data.entries[0]?.term : '') })
      else toast(`Đã tạo trang “${p.title}”.`, { label: 'Mở', run: () => rec.pageId && openPage(rec.pageId) })
      if (source === 'community') setCommunity((c) => c?.map((x) => (x.id === p.id ? { ...x, installs: (x.installs ?? 0) + 1 } : x)) ?? c)
    } catch (e) {
      toast('Không cài được gói: ' + ((e as Error).message ?? 'lỗi không rõ'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/80 px-3 backdrop-blur-md">
        <SidebarToggle />
        <h1 className="flex items-center gap-2 text-sm font-medium">
          <Library className="size-4 text-ink" /> Thư viện
        </h1>
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => setImportOpen(true)}>
            <FileUp /> <span className="max-sm:hidden">Nhập tệp</span>
          </Button>
          <Button size="sm" className="rounded-full" onClick={() => setShareOpen(true)}>
            <Upload /> Đóng góp
          </Button>
        </div>
      </header>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-20 sm:px-8">
          {/* Mở đầu */}
          <section className="focus-rise relative overflow-hidden rounded-[28px] border bg-[radial-gradient(90%_120%_at_0%_0%,var(--ink-soft),transparent_55%),radial-gradient(70%_100%_at_100%_100%,rgba(16,185,129,.10),transparent_60%)] px-6 py-8 sm:px-10">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.18em] text-ink uppercase">
                <Sparkles className="size-3.5" /> Học cùng cộng đồng
              </div>
              <h2 className="mt-2 font-heading text-3xl leading-tight font-semibold sm:text-4xl">Từ điển, bộ thẻ và mẫu — cài một lần, dùng ở mọi trang</h2>
              <p className="mt-2 text-[15px] text-muted-foreground">
                Cài từ điển rồi bôi đen bất kỳ từ nào để tra nghĩa, nghe phát âm và lưu thành thẻ ôn tập. Bộ thẻ và mẫu sẽ thành trang của riêng bạn.
              </p>
              <div className="mt-5 flex h-12 max-w-xl items-center gap-2 rounded-2xl border bg-background/90 pr-1.5 pl-4 shadow-sm backdrop-blur focus-within:border-ink/40 focus-within:ring-4 focus-within:ring-ink-soft">
                <Search className="size-4 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm gói: IELTS, idiom, từ điển y khoa…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
                <Button variant="ghost" size="sm" className="rounded-xl text-muted-foreground" onClick={() => openLookup(q)}>
                  <BookOpen /> Tra từ
                </Button>
              </div>
            </div>
          </section>

          {/* Bộ lọc */}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-muted p-1 text-sm">
              {(
                [
                  ['explore', 'Khám phá'],
                  ['installed', `Đã cài${installed?.length ? ` · ${installed.length}` : ''}`],
                ] as const
              ).map(([id, label]) => (
                <button key={id} onClick={() => setTab(id)} className={cn('rounded-full px-4 py-1.5 transition-all', tab === id ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {(['all', 'dictionary', 'deck', 'template'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  className={cn('h-8 rounded-full border px-3 text-[13px] transition', kind === k ? 'border-ink/50 bg-ink-soft font-medium text-ink' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}
                >
                  {k === 'all' ? 'Tất cả' : KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>

          {tab === 'explore' ? (
            <>
              {starter.length > 0 && (
                <Shelf title="Mực chọn sẵn" hint="Soạn kỹ, dùng được ngay cả khi ngoại tuyến">
                  {starter.map((p, i) => (
                    <PackCard key={p.id} p={p} i={i} installed={have.get(p.id)} busy={busy === p.id} onInstall={() => install(p, 'starter')} />
                  ))}
                </Shelf>
              )}
              <Shelf
                title="Từ cộng đồng"
                hint="Do người học khác đóng góp"
                action={
                  <div className="inline-flex rounded-full bg-muted p-0.5 text-xs">
                    {(['popular', 'new'] as const).map((s) => (
                      <button key={s} onClick={() => setSort(s)} className={cn('rounded-full px-2.5 py-1', sort === s ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground')}>
                        {s === 'popular' ? 'Nhiều lượt cài' : 'Mới nhất'}
                      </button>
                    ))}
                  </div>
                }
              >
                {community === null ? (
                  Array.from({ length: 3 }, (_, i) => <div key={i} className="h-52 animate-pulse rounded-3xl border bg-muted/40" />)
                ) : community.length ? (
                  community.map((p, i) => (
                    <PackCard
                      key={p.id}
                      p={p}
                      i={i}
                      installed={have.get(p.id)}
                      busy={busy === p.id}
                      onInstall={() => install(p, 'community')}
                      onDelete={
                        user?.id === p.owner
                          ? async () => {
                              await deleteCommunityPack(p.id)
                              setCommunity((c) => c?.filter((x) => x.id !== p.id) ?? c)
                              toast('Đã gỡ gói khỏi Thư viện cộng đồng.')
                            }
                          : undefined
                      }
                    />
                  ))
                ) : (
                  <EmptyCommunity reason={!cloudEnabled ? 'offline' : cErr === 'missing' ? 'missing' : cErr ? 'error' : q || kind !== 'all' ? 'nomatch' : 'empty'} onShare={() => setShareOpen(true)} />
                )}
              </Shelf>
            </>
          ) : (
            <Installed list={(installed ?? []).filter((p) => kind === 'all' || p.kind === kind)} />
          )}
        </div>
      </div>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} author={profile?.display_name || user?.email?.split('@')[0] || ''} signedIn={!!user} onDone={load} />
    </div>
  )
}

function Shelf({ title, hint, action, children }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h3 className="font-heading text-xl font-semibold">{title}</h3>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  )
}

function PackCard({ p, i, installed, busy, onInstall, onDelete }: { p: Pack; i: number; installed?: InstalledPack; busy: boolean; onInstall: () => void; onDelete?: () => void }) {
  const tone = TONE[p.kind]
  return (
    <article
      className="focus-rise group relative flex flex-col overflow-hidden rounded-3xl border bg-card transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-24px_rgba(30,20,80,.35)]"
      style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
    >
      <div className={cn('relative h-20 bg-gradient-to-br', tone.cover)}>
        <span className="absolute bottom-[-18px] left-5 grid size-12 place-items-center rounded-2xl border bg-card text-2xl shadow-sm transition-transform group-hover:-rotate-6">{p.icon ?? tone.icon}</span>
        <span className={cn('absolute top-3 right-3 rounded-full px-2 py-0.5 text-[11px] font-medium', tone.chip)}>{KIND_LABEL[p.kind]}</span>
      </div>
      <div className="flex flex-1 flex-col px-5 pt-7 pb-4">
        <h4 className="leading-snug font-semibold">{p.title}</h4>
        <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">{p.description}</p>
        {!!p.tags?.length && (
          <div className="mt-2 flex flex-wrap gap-1">
            {p.tags.slice(0, 4).map((t) => (
              <span key={t} className="rounded-md bg-muted px-1.5 py-px text-[11px] text-muted-foreground">
                #{t}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center gap-2 pt-4">
          <div className="min-w-0 flex-1 text-[11.5px] text-muted-foreground">
            <span className="tabular-nums">
              {p.size} {unit(p.kind)}
            </span>
            {p.installs !== undefined && (
              <span className="tabular-nums">
                {' '}
                · <Download className="inline size-3" /> {p.installs}
              </span>
            )}
            {p.author && <span className="block truncate">bởi {p.author}</span>}
          </div>
          {onDelete && (
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={onDelete} aria-label="Gỡ khỏi cộng đồng" title="Gỡ gói của bạn khỏi Thư viện">
              <Trash2 />
            </Button>
          )}
          {installed ? (
            installed.pageId ? (
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => openPage(installed.pageId!)}>
                <Check /> Mở trang
              </Button>
            ) : (
              <Button size="sm" variant="outline" className="rounded-full text-emerald-700 dark:text-emerald-300" disabled>
                <Check /> Đã cài
              </Button>
            )
          ) : (
            <Button size="sm" className="rounded-full" onClick={onInstall} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Download />} {p.kind === 'dictionary' ? 'Cài' : 'Thêm'}
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}

function EmptyCommunity({ reason, onShare }: { reason: 'offline' | 'missing' | 'error' | 'nomatch' | 'empty'; onShare: () => void }) {
  const text = {
    offline: 'Thư viện cộng đồng cần kết nối máy chủ đồng bộ (Supabase). Bạn vẫn dùng được các gói Mực chọn sẵn và nhập tệp của mình.',
    missing: 'Máy chủ chưa có bảng Thư viện. Chạy migration supabase/migrations/20261211000000_packs.sql trong SQL Editor của Supabase là xong.',
    error: 'Chưa tải được Thư viện cộng đồng. Kiểm tra mạng rồi thử lại.',
    nomatch: 'Không có gói cộng đồng nào khớp. Thử từ khoá khác nhé.',
    empty: 'Chưa có ai đóng góp. Hãy là người đầu tiên chia sẻ bộ thẻ hoặc từ điển của bạn!',
  }[reason]
  return (
    <div className="col-span-full flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-10 text-center">
      <Users className="size-8 text-muted-foreground/60" />
      <p className="max-w-md text-sm text-muted-foreground">{text}</p>
      {(reason === 'empty' || reason === 'nomatch') && (
        <Button size="sm" className="rounded-full" onClick={onShare}>
          <Upload /> Đóng góp gói đầu tiên
        </Button>
      )}
    </div>
  )
}

function Installed({ list }: { list: InstalledPack[] }) {
  if (!list.length)
    return (
      <div className="mt-8 rounded-3xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
        Chưa cài gói nào. Vào tab Khám phá để bắt đầu.
      </div>
    )
  return (
    <ul className="mt-6 divide-y rounded-3xl border bg-card">
      {list
        .slice()
        .sort((a, b) => b.installedAt - a.installedAt)
        .map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-5 py-3.5">
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-xl', TONE[p.kind].chip)}>{TONE[p.kind].icon}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{p.title}</div>
              <div className="text-xs text-muted-foreground">
                {KIND_LABEL[p.kind]} · {p.size} {unit(p.kind)} · {p.source === 'file' ? 'từ tệp' : p.source === 'starter' ? 'Mực chọn sẵn' : 'cộng đồng'}
              </div>
            </div>
            {p.pageId && (
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => openPage(p.pageId!)}>
                Mở trang
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              onClick={async () => {
                await uninstallPack(p.id)
                toast(p.kind === 'dictionary' ? `Đã gỡ từ điển “${p.title}”.` : `Đã gỡ khỏi danh sách. Trang “${p.title}” vẫn được giữ.`)
              }}
            >
              Gỡ
            </Button>
          </li>
        ))}
    </ul>
  )
}

/* ---------- Nhập tệp ---------- */

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [kind, setKind] = useState<'dictionary' | 'deck'>('dictionary')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    const f = await pickFile('.csv,.tsv,.txt,.json')
    if (!f) return
    setBusy(true)
    try {
      const pack = await parsePackFile(f, kind)
      const rec = await installPack(pack, 'file')
      onOpenChange(false)
      toast(`Đã nhập ${rec.size} ${unit(rec.kind)} từ “${f.name}”.`, rec.pageId ? { label: 'Mở', run: () => openPage(rec.pageId!) } : undefined)
    } catch (e) {
      toast('Không đọc được tệp: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nhập từ tệp</DialogTitle>
          <DialogDescription>Dùng bảng từ vựng của riêng bạn (Excel/Google Sheets → tải về CSV), hoặc tệp gói .json của Mực.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {(['dictionary', 'deck'] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={cn('rounded-2xl border p-3 text-left transition', kind === k ? 'border-ink/50 bg-ink-soft' : 'hover:bg-accent')}>
              <div className="text-xl">{TONE[k].icon}</div>
              <div className="mt-1 text-sm font-medium">{KIND_LABEL[k]}</div>
              <div className="text-xs text-muted-foreground">{k === 'dictionary' ? 'Tra nghĩa khi bôi đen chữ' : 'Tạo trang thẻ để ôn tập'}</div>
            </button>
          ))}
        </div>
        <div className="rounded-xl bg-muted/60 p-3 font-mono text-[11.5px] leading-relaxed text-muted-foreground">
          term,meaning,ipa,example
          <br />
          devote,cống hiến,/dɪˈvəʊt/,She devoted her life to…
          <br />
          pursue a career,theo đuổi sự nghiệp,,…
        </div>
        <Button onClick={run} disabled={busy} className="rounded-full">
          {busy ? <Loader2 className="animate-spin" /> : <FileUp />} Chọn tệp CSV / TSV / JSON
        </Button>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- Đóng góp ---------- */

function ShareDialog({ open, onOpenChange, author, signedIn, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; author: string; signedIn: boolean; onDone: () => void }) {
  const pages = usePages()
  const docs = (pages ?? []).filter((p) => p.kind === 'doc' && !p.trashed).sort((a, b) => b.updatedAt - a.updatedAt)
  const [kind, setKind] = useState<PackKind>('deck')
  const [pageId, setPageId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      let data: PackData
      if (kind === 'dictionary') {
        if (!file) throw new Error('Hãy chọn tệp từ điển.')
        data = (await parsePackFile(file, 'dictionary')).data
      } else if (kind === 'deck') {
        data = await deckFromPage(pageId)
        if (!(data as { cards: unknown[] }).cards.length) throw new Error('Trang này chưa có thẻ ghi nhớ nào.')
      } else data = await templateFromPage(pageId)
      await publishPack({
        kind,
        title,
        description: desc,
        lang: 'en-vi',
        tags: tags
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean)
          .slice(0, 8),
        author,
        data,
      })
      toast('Cảm ơn bạn! Gói đã lên Thư viện cộng đồng.')
      onOpenChange(false)
      setTitle('')
      setDesc('')
      onDone()
    } catch (e) {
      const m = (e as Error).message ?? ''
      toast(/relation|does not exist|schema cache/i.test(m) ? 'Máy chủ chưa có bảng Thư viện — cần chạy migration packs.' : 'Chưa đăng được: ' + m)
    } finally {
      setBusy(false)
    }
  }

  const ready = title.trim().length >= 2 && (kind === 'dictionary' ? !!file : !!pageId)
  const field = 'h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:border-ink/40 focus-visible:ring-2 focus-visible:ring-ink-soft'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Đóng góp lên Thư viện</DialogTitle>
          <DialogDescription>Chia sẻ công khai cho mọi người. Chỉ đăng nội dung do bạn tự soạn hoặc có giấy phép mở.</DialogDescription>
        </DialogHeader>
        {!signedIn || !cloudEnabled ? (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>Cần đăng nhập tài khoản đồng bộ để đóng góp.</p>
            {cloudEnabled && (
              <Button className="rounded-full" onClick={() => navigate('/login')}>
                Đăng nhập
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(['deck', 'template', 'dictionary'] as const).map((k) => (
                <button key={k} onClick={() => setKind(k)} className={cn('rounded-2xl border p-2.5 text-left transition', kind === k ? 'border-ink/50 bg-ink-soft' : 'hover:bg-accent')}>
                  <div className="text-lg">{TONE[k].icon}</div>
                  <div className="text-[13px] font-medium">{KIND_LABEL[k]}</div>
                </button>
              ))}
            </div>
            {kind === 'dictionary' ? (
              <Button variant="outline" className="w-full justify-start" onClick={async () => setFile(await pickFile('.csv,.tsv,.txt,.json'))}>
                <FileUp /> {file ? file.name : 'Chọn tệp CSV / TSV / JSON'}
              </Button>
            ) : (
              <select value={pageId} onChange={(e) => setPageId(e.target.value)} className={field}>
                <option value="">{kind === 'deck' ? 'Chọn trang có thẻ ghi nhớ…' : 'Chọn trang làm mẫu…'}</option>
                {docs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {(p.icon ? p.icon + ' ' : '') + pageTitle(p)}
                  </option>
                ))}
              </select>
            )}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Tên gói, vd: 600 từ TOEIC theo chủ đề" className={field} />
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={600} rows={3} placeholder="Mô tả ngắn: dành cho ai, có gì đặc biệt…" className={cn(field, 'h-auto py-2')} />
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Nhãn, cách nhau bởi dấu phẩy: IELTS, idiom" className={field} />
            <p className="text-xs text-muted-foreground">Đăng với tên “{author || 'Ẩn danh'}”. Thẻ được chia sẻ ở trạng thái mới — lịch ôn của bạn không bị lộ.</p>
            <Button className="w-full rounded-full" disabled={!ready || busy} onClick={submit}>
              {busy ? <Loader2 className="animate-spin" /> : <Upload />} Đăng lên Thư viện
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
