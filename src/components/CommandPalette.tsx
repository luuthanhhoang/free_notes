import { useEffect, useMemo, useState } from 'react'
import type { JSONContent } from '@tiptap/react'
import { BookOpen, CalendarDays, CheckCheck, FilePlus2, FileUp, FolderPlus, LayoutTemplate, Moon, NotebookPen, Sprout, Sun, Target, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTheme } from '@/lib/theme'
import { db } from '@/db'
import { goCalendar, goFocus, goGoals, goReview, goTasks, goTrash, normalize, openPage, pageTitle, relativeTime, usePages } from '@/lib/app'
import { goSubject, useSubjects } from '@/subjects/store'
import { SubjectDialog } from '@/subjects/SubjectDialog'
import { DeckIcon, SpaceIcon } from './concepts'
import { dayLabel, useItems } from '@/lib/planner'
import { getFocus, getPrefs, startFocus } from '@/focus/store'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
import { PageIcon, useShell } from './shell'
import { newPage, newPdf } from './Sidebar'
import { notebookTexts } from '@/ink/ocr'
import { openLookup } from '@/lookup/LookupLayer'
import { isEnglishLike } from '@/lookup/online'

function plainText(node?: JSONContent): string {
  if (!node) return ''
  if (node.text) return node.text
  return (node.content ?? []).map(plainText).join(' ')
}

/** Tìm theo tiêu đề và cả nội dung, không phân biệt dấu */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const pages = usePages()
  const [texts, setTexts] = useState<Map<string, string>>(new Map())
  const [inkTexts, setInkTexts] = useState<Map<string, string>>(new Map())
  const [query, setQuery] = useState('')
  const { resolvedTheme, setTheme } = useTheme()
  const { openTemplates } = useShell()
  const subjects = useSubjects()
  const spaceColors = useMemo(() => new Map((subjects ?? []).map((s) => [s.folderId, s.color])), [subjects])
  const [newSpace, setNewSpace] = useState(false)

  useEffect(() => {
    if (!open) return
    setQuery('')
    Promise.all([db.contents.toArray(), notebookTexts()]).then(([all, nbs]) => {
      const m = new Map<string, string>()
      const ink = new Map<string, string>()
      for (const c of all) if (c.doc) m.set(c.id, normalize(plainText(c.doc)).slice(0, 20000))
      for (const [id, t] of nbs) {
        if (t.typed.trim()) m.set(id, normalize(t.typed).slice(0, 20000))
        if (t.ink.trim()) ink.set(id, normalize(t.ink).slice(0, 20000))
      }
      setTexts(m)
      setInkTexts(ink)
    })
  }, [open])

  const list = useMemo(
    () => (pages ?? []).filter((p) => !p.trashed).sort((a, b) => b.updatedAt - a.updatedAt),
    [pages],
  )

  const q = normalize(query)
  const matches = useMemo(() => {
    if (!q) return list.slice(0, 8)
    return list
      .map((p) => ({
        p,
        score: normalize(pageTitle(p)).includes(q) ? 3 : texts.get(p.id)?.includes(q) ? 2 : inkTexts.get(p.id)?.includes(q) ? 1 : 0,
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 50)
      .map((x) => x.p)
  }, [list, texts, inkTexts, q])

  const cmd = (keywords: string) => !q || keywords.includes(q)
  // gõ một từ/cụm tiếng Anh → gợi ý tra từ điển
  const wordQuery = !!query.trim() && query.trim().split(/\s+/).length <= 5 && isEnglishLike(query.trim())
  const allTasks = useItems('task')
  const allGoals = useLiveQuery(async () => (await db.items.where('kind').equals('goal').toArray()).filter((r) => !r.deleted).map((r) => ({ id: r.id, title: String(r.data.title ?? ''), color: String(r.data.color ?? ''), done: r.data.status !== 'active' })), [])
  const goalHits = useMemo(() => (q ? (allGoals ?? []).filter((g) => normalize(g.title).includes(q)).slice(0, 4) : []), [allGoals, q])
  const taskHits = useMemo(
    () => (q ? (allTasks ?? []).filter((t) => normalize(t.title).includes(q)).sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0)).slice(0, 6) : []),
    [allTasks, q],
  )

  const snippet = (id: string) => {
    const q = normalize(query)
    if (!q) return null
    const cut = (t: string, i: number) => (i > 30 ? '…' : '') + t.slice(Math.max(0, i - 30), i + q.length + 50) + '…'
    const t = texts.get(id)
    const i = t?.indexOf(q) ?? -1
    if (t && i >= 0) return cut(t, i)
    const ink = inkTexts.get(id)
    const j = ink?.indexOf(q) ?? -1
    if (ink && j >= 0) return '✍ ' + cut(ink, j)
    return null
  }

  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <>
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Tìm kiếm" description="Tìm trang hoặc chạy lệnh" className="sm:max-w-xl">
      <Command shouldFilter={false}>
        <CommandInput value={query} onValueChange={setQuery} placeholder="Tìm trang, nội dung hoặc lệnh…" />
        <CommandList className="thin-scroll max-h-[min(60vh,26rem)]">
          <CommandEmpty>Không tìm thấy “{query}”.</CommandEmpty>
          {matches.length > 0 && (
          <CommandGroup heading={query ? 'Trang' : 'Gần đây'}>
            {matches.map((p) => {
              const sn = snippet(p.id)
              return (
                <CommandItem
                  key={p.id}
                  value={p.id}
                  onSelect={() => run(() => (spaceColors.has(p.id) ? goSubject(p.id) : openPage(p.id)))}
                  className="py-2"
                >
                  <PageIcon meta={p} size={16} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{pageTitle(p)}</div>
                    {sn && <div className="truncate text-xs text-muted-foreground">{sn}</div>}
                  </div>
                  {spaceColors.has(p.id) ? (
                    <CommandShortcut className="inline-flex items-center gap-1 tracking-normal">
                      <span className="size-2 rounded-[2px]" style={{ background: spaceColors.get(p.id) }} /> Không gian
                    </CommandShortcut>
                  ) : (
                    <CommandShortcut className="tracking-normal">{relativeTime(p.updatedAt)}</CommandShortcut>
                  )}
                </CommandItem>
              )
            })}
          </CommandGroup>
          )}
          {goalHits.length > 0 && (
            <CommandGroup heading="Mục tiêu">
              {goalHits.map((g) => (
                <CommandItem key={g.id} value={'goal-' + g.id} onSelect={() => run(() => goGoals(g.id))}>
                  <Target style={{ color: g.color }} />
                  <span className={g.done ? 'truncate text-muted-foreground' : 'truncate'}>{g.title}</span>
                  {g.done && <CommandShortcut className="tracking-normal">Đã xong</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {taskHits.length > 0 && (
            <CommandGroup heading="Việc cần làm">
              {taskHits.map((t) => (
                <CommandItem key={t.id} value={'task-' + t.id} onSelect={() => run(() => goTasks(t.listId ?? 'all'))}>
                  <CheckCheck className={t.status === 'done' ? 'opacity-40' : ''} />
                  <span className={t.status === 'done' ? 'truncate text-muted-foreground line-through' : 'truncate'}>{t.title}</span>
                  {t.due && <CommandShortcut className="tracking-normal">{dayLabel(t.due)}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {(['on tap the ghi nho bo the flashcard review anki', 'bat dau tap trung focus pomodoro trong cay hen gio', 'viec can lam todo task', 'lich hoc calendar lich nhac hen', 'muc tieu goal dem nguoc han countdown', 'nghi giai lao', 'tra tu dien dich google translate dictionary'].some(cmd) || wordQuery) && (
            <CommandGroup heading="Học tập">
              {cmd('on tap the ghi nho bo the flashcard review anki') && (
                <CommandItem value="review" onSelect={() => run(() => goReview())}>
                  <DeckIcon /> Ôn tập bộ thẻ
                </CommandItem>
              )}
              {(cmd('tra tu dien dich google translate dictionary') || wordQuery) && (
                <CommandItem value="lookup" onSelect={() => run(() => setTimeout(() => openLookup(query.trim()), 50))}>
                  <BookOpen /> Tra từ / dịch{query.trim() ? ` “${query.trim()}”` : ''}
                </CommandItem>
              )}
              {cmd('bat dau tap trung focus pomodoro trong cay hen gio') && (
                <CommandItem value="focus-start" onSelect={() => run(() => (getFocus().phase === 'idle' ? startFocus() : goFocus()))}>
                  <Sprout /> {getFocus().phase === 'idle' ? `Bắt đầu tập trung ${getPrefs().minutes} phút` : 'Mở phiên tập trung đang chạy'}
                </CommandItem>
              )}
              {cmd('viec can lam todo task') && (
                <CommandItem value="tasks" onSelect={() => run(() => goTasks())}>
                  <CheckCheck /> Việc cần làm hôm nay
                </CommandItem>
              )}
              {cmd('muc tieu goal dem nguoc han countdown') && (
                <CommandItem value="goals" onSelect={() => run(() => goGoals())}>
                  <Target /> Mục tiêu
                </CommandItem>
              )}
              {cmd('lich hoc calendar lich nhac hen') && (
                <CommandItem value="calendar" onSelect={() => run(goCalendar)}>
                  <CalendarDays /> Lịch học
                </CommandItem>
              )}
            </CommandGroup>
          )}
          {['tao trang moi new page', 'tao so viet tay moi notebook', 'tao thu muc moi folder', 'tao khong gian moi space mon hoc du an', 'dat muc tieu moi new goal dem nguoc', 'mau ghi chu template tu mau', 'nhap pdf chu thich import markdown md', 'doi giao dien sang toi dark light theme', 'thung rac trash'].some(cmd) && (
          <CommandGroup heading="Lệnh">
            {cmd('tao trang moi new page') && (
              <CommandItem value="new-doc" onSelect={() => run(() => newPage('doc'))}>
                <FilePlus2 /> Tạo trang mới
              </CommandItem>
            )}
            {cmd('tao so viet tay moi notebook') && (
              <CommandItem value="new-notebook" onSelect={() => run(() => newPage('notebook'))}>
                <NotebookPen /> Tạo sổ viết tay mới
              </CommandItem>
            )}
            {cmd('tao thu muc moi folder') && (
              <CommandItem value="new-folder" onSelect={() => run(() => newPage('folder'))}>
                <FolderPlus /> Tạo thư mục mới
              </CommandItem>
            )}
            {cmd('tao khong gian moi space mon hoc du an') && (
              <CommandItem value="new-space" onSelect={() => run(() => setNewSpace(true))}>
                <SpaceIcon /> Tạo không gian mới
              </CommandItem>
            )}
            {cmd('dat muc tieu moi new goal dem nguoc') && (
              <CommandItem value="new-goal" onSelect={() => run(() => void import('@/goals/open').then((m) => m.openGoalDialog()))}>
                <Target /> Đặt mục tiêu mới
              </CommandItem>
            )}
            {cmd('mau ghi chu template tu mau') && (
              <CommandItem value="templates" onSelect={() => run(() => openTemplates())}>
                <LayoutTemplate /> Tạo từ mẫu ghi chú
              </CommandItem>
            )}
            {cmd('nhap pdf chu thich import markdown md') && (
              <CommandItem value="import-pdf" onSelect={() => run(() => newPdf())}>
                <FileUp /> Nhập PDF hoặc Markdown
              </CommandItem>
            )}
            {cmd('doi giao dien sang toi dark light theme') && (
              <CommandItem value="toggle-theme" onSelect={() => run(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'))}>
                {resolvedTheme === 'dark' ? <Sun /> : <Moon />} Chuyển giao diện {resolvedTheme === 'dark' ? 'sáng' : 'tối'}
              </CommandItem>
            )}
            {cmd('thung rac trash') && (
              <CommandItem value="trash" onSelect={() => run(goTrash)}>
                <Trash2 /> Mở thùng rác
              </CommandItem>
            )}
          </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
    <SubjectDialog open={newSpace} onOpenChange={setNewSpace} />
    </>
  )
}
