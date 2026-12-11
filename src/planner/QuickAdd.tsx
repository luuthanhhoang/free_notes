import { useMemo, useState } from 'react'
import { CalendarDays, Check, Flag, Hourglass, Inbox, Maximize2, Plus, Repeat as RepeatIcon, X } from 'lucide-react'
import { normalize, toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { dayPhrase, parseQuick, PRIORITY, useItems, type Priority, type QuickParse, type Task, type TaskList, type TaskRepeat } from '@/lib/planner'
import { repeatLabel } from '@/lib/tasks'
import { createTaskFrom, fmtMinutes, MINUTE_OPTS, REPEAT_OPTS, TaskDialog } from './shared'
import { WhenPanel, whenLabel, timeWords } from './WhenPicker'

/* Ô thêm việc: gõ tự nhiên, những gì nhận ra hiện thành chip bấm để sửa/bỏ; chọn tay cũng được */

/** Phần người dùng sửa tay, đè lên những gì đọc được từ câu gõ */
interface Override {
  due?: string | null
  dueTime?: string | null
  priority?: Priority
  listId?: string | null
  repeat?: TaskRepeat | null
  minutes?: number | null
  dropTags?: string[]
}

const PRI_LABEL: Record<Priority, string> = { 3: 'Ưu tiên cao', 2: 'Ưu tiên vừa', 1: 'Ưu tiên thấp', 0: 'Ưu tiên' }

export function QuickAdd({ defaults, lists, className, autoFocus, inputId }: { defaults: Partial<Task>; lists: TaskList[]; className?: string; autoFocus?: boolean; inputId?: string }) {
  const [v, setV] = useState('')
  const [ov, setOv] = useState<Override>({})
  const [focused, setFocused] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const tasks = useItems('task')
  const parsed = useMemo(() => parseQuick(v), [v])

  const parsedList = parsed.listName ? lists.find((l) => normalize(l.name) === normalize(parsed.listName!)) : undefined
  const due = 'due' in ov ? ov.due! : (parsed.due ?? defaults.due ?? null)
  const dueTime = 'dueTime' in ov ? ov.dueTime! : (parsed.dueTime ?? null)
  const priority = ov.priority ?? parsed.priority ?? defaults.priority ?? 0
  const listId = 'listId' in ov ? ov.listId! : (parsedList?.id ?? defaults.listId ?? null)
  const repeat = 'repeat' in ov ? ov.repeat! : (parsed.repeat ?? null)
  const minutes = 'minutes' in ov ? ov.minutes! : (parsed.minutes ?? null)
  const tags = parsed.tags.filter((t) => !ov.dropTags?.includes(t))
  const list = lists.find((l) => l.id === listId)
  const fromText = (k: keyof QuickParse) => parsed[k] !== undefined && !(k in ov)

  const expanded = !!v || focused || !!menu || Object.keys(ov).length > 0
  const patch = (p: Override) => setOv((o) => ({ ...o, ...p }))
  const reset = () => {
    setV('')
    setOv({})
  }

  const submit = async (openDetail = false) => {
    const title = parsed.title.trim()
    if (!title) return
    const final: QuickParse = { title, due: due ?? undefined, dueTime: dueTime ?? undefined, priority, tags, repeat: repeat ?? undefined, minutes: minutes ?? undefined }
    const before = { v, ov }
    // Xoá ô ngay để gõ tiếp việc sau không bị mất chữ
    reset()
    try {
      const id = await createTaskFrom(final, { ...defaults, due, listId }, lists)
      if (openDetail) setDetailId(id)
    } catch {
      setV(before.v)
      setOv(before.ov)
      toast('Chưa thêm được việc, thử lại nhé.')
    }
  }

  const chip = (active: boolean, auto = false) =>
    cn(
      'inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors',
      active ? (auto ? 'border-ink/40 bg-ink-soft text-ink' : 'border-ink/60 bg-ink-soft font-medium text-ink') : 'text-muted-foreground hover:bg-accent hover:text-foreground',
    )
  const open = (id: string) => (o: boolean) => setMenu(o ? id : null)

  return (
    <div className={cn('mt-4 mb-3', className)}>
      <div
        className={cn('rounded-2xl border bg-card shadow-card transition-shadow', expanded && 'shadow-pop ring-2 ring-ring/30')}
        // Theo dõi focus của cả khung, không chỉ ô gõ: bấm chip/nút bên dưới không làm khung thu lại giữa chừng
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
        }}
      >
        <div className="flex items-center gap-3 px-4 py-2.5">
          <Plus className="size-5 shrink-0 text-ink" />
          <input
            id={inputId}
            autoFocus={autoFocus}
            value={v}
            onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(e.metaKey || e.ctrlKey)
              if (e.key === 'Escape') {
                if (v || Object.keys(ov).length) reset()
                else (e.target as HTMLInputElement).blur()
              }
            }}
            enterKeyHint="done"
            placeholder="Thêm việc…"
            className="h-8 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
            aria-label="Thêm việc mới"
          />
        </div>

        {expanded && (
          <div
            className="planner-in border-t px-3 pt-2.5 pb-3"
            // Giữ focus ở ô gõ khi bấm chip/nút (Safari không focus nút khi bấm → khung sẽ thu lại và mất cú bấm)
            onMouseDown={(e) => {
              if (!(e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) e.preventDefault()
            }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Popover open={menu === 'when'} onOpenChange={open('when')}>
                <PopoverTrigger asChild>
                  <button className={chip(!!due || !!dueTime, fromText('due') || fromText('dueTime'))} title={dueTime ? timeWords(dueTime) : 'Chọn ngày, giờ'}>
                    <CalendarDays className="size-3.5" />
                    <span className="tabular-nums">{due || dueTime ? whenLabel(due, dueTime) : 'Ngày giờ'}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-3">
                  <WhenPanel due={due} time={dueTime} onChange={(x) => patch({ due: x.due, dueTime: x.time })} />
                </PopoverContent>
              </Popover>

              <Popover open={menu === 'pri'} onOpenChange={open('pri')}>
                <PopoverTrigger asChild>
                  <button className={chip(priority > 0, fromText('priority'))}>
                    <Flag className={cn('size-3.5', priority > 0 && PRIORITY[priority].cls)} />
                    {priority > 0 ? PRI_LABEL[priority] : <span className="max-sm:sr-only">Ưu tiên</span>}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-44 p-1.5">
                  {([3, 2, 1, 0] as Priority[]).map((p) => (
                    <button key={p} onClick={() => (patch({ priority: p }), setMenu(null))} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent">
                      <Flag className={cn('size-4', PRIORITY[p].cls)} />
                      {p ? PRIORITY[p].label : 'Không'}
                      {priority === p && <Check className="ml-auto size-4 text-ink" />}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>

              {(lists.length > 0 || list) && (
                <Popover open={menu === 'list'} onOpenChange={open('list')}>
                  <PopoverTrigger asChild>
                    <button className={chip(!!list, fromText('listName'))}>
                      {list ? <span className="size-2 rounded-full" style={{ background: list.color }} /> : <Inbox className="size-3.5" />}
                      <span className="max-w-32 truncate">{list ? list.name : 'Hộp thư'}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-52 p-1.5">
                    {[{ id: null as string | null, name: 'Hộp thư', color: '' }, ...lists].map((l) => (
                      <button key={l.id ?? 'inbox'} onClick={() => (patch({ listId: l.id }), setMenu(null))} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent">
                        {l.id ? <span className="size-2 rounded-full" style={{ background: l.color }} /> : <Inbox className="size-4 text-muted-foreground" />}
                        <span className="truncate">{l.name}</span>
                        {listId === l.id && <Check className="ml-auto size-4 text-ink" />}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}

              <Popover open={menu === 'rep'} onOpenChange={open('rep')}>
                <PopoverTrigger asChild>
                  <button className={chip(!!repeat, fromText('repeat'))} title="Lặp lại">
                    <RepeatIcon className="size-3.5" />
                    {repeat ? repeatLabel(repeat) : <span className="sr-only">Lặp lại</span>}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-44 p-1.5">
                  {REPEAT_OPTS.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => (patch({ repeat: o.id === 'none' ? null : { every: o.id } }), setMenu(null))}
                      className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent"
                    >
                      {o.label}
                      {(repeat?.every ?? 'none') === o.id && <Check className="ml-auto size-4 text-ink" />}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>

              <Popover open={menu === 'min'} onOpenChange={open('min')}>
                <PopoverTrigger asChild>
                  <button className={chip(!!minutes, fromText('minutes'))} title="Thời lượng">
                    <Hourglass className="size-3.5" />
                    {minutes ? fmtMinutes(minutes) : <span className="sr-only">Thời lượng</span>}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-48 p-2">
                  <div className="grid grid-cols-3 gap-1">
                    {MINUTE_OPTS.map((m) => (
                      <button
                        key={m}
                        onClick={() => (patch({ minutes: minutes === m ? null : m }), setMenu(null))}
                        className={cn('h-8 rounded-md border text-xs hover:bg-accent', minutes === m && 'border-ink bg-ink-soft font-medium text-ink')}
                      >
                        {m >= 60 ? `${m / 60} giờ` : `${m}′`}
                      </button>
                    ))}
                  </div>
                  {minutes && (
                    <button onClick={() => (patch({ minutes: null }), setMenu(null))} className="mt-1 h-7 w-full rounded-md text-xs text-muted-foreground hover:bg-accent">
                      Bỏ thời lượng
                    </button>
                  )}
                </PopoverContent>
              </Popover>

              {tags.map((t) => (
                <span key={t} className={cn(chip(true, true), 'pr-1')}>
                  #{t}
                  <button onClick={() => patch({ dropTags: [...(ov.dropTags ?? []), t] })} className="grid size-5 place-items-center rounded-full hover:bg-ink/10" aria-label={`Bỏ nhãn ${t}`}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}

              <div className="ml-auto flex items-center gap-1.5 max-sm:w-full max-sm:pt-1">
                <Button variant="ghost" size="sm" disabled={!parsed.title} onClick={() => submit(true)} title="Thêm rồi mở chi tiết (⌘/Ctrl + Enter)" className="max-sm:flex-1">
                  <Maximize2 /> Chi tiết
                </Button>
                <Button size="sm" disabled={!parsed.title} onClick={() => submit()} className="max-sm:flex-1">
                  Thêm việc
                </Button>
              </div>
            </div>
            {!v && (
              <p className="mt-2 px-1 text-[11.5px] text-muted-foreground">
                Gõ tự nhiên, vd <span className="text-foreground">Ôn chương 3 mai 3h chiều #toán !1</span> — ngày, giờ, nhãn tự hiện thành chip, bấm để sửa.
              </p>
            )}
            {v && dueTime && (
              <p className="mt-2 px-1 text-[11.5px] text-muted-foreground">
                Hiểu là <span className="font-medium text-ink">{timeWords(dueTime)}</span>
                {due && ` · ${dayPhrase(due)}`}. Sai thì bấm chip ngày giờ để sửa.
              </p>
            )}
          </div>
        )}
      </div>
      <TaskDialog task={detailId ? (tasks?.find((t) => t.id === detailId) ?? null) : null} lists={lists} onClose={() => setDetailId(null)} />
    </div>
  )
}
