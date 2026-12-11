import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, GraduationCap, Plus, Trash2, X } from 'lucide-react'
import { nanoid } from 'nanoid'
import { goGoals, pageTitle, usePages } from '@/lib/app'
import { addDays, dayKey, dayLabel, hhmm, LIST_COLORS, occurrences, startOfDay, DAY, useItems, type StudyEvent } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSubjects } from '@/subjects/store'
import { SpaceIcon } from '@/components/concepts'
import { defaultDue, MEASURES, type Goal, type GoalMeasure, type Milestone } from './model'
import { createGoal, deleteGoal, patchGoal, type GoalDraft } from './store'

type DueMode = 'date' | 'event' | 'none'

/** Tạo mục tiêu mới, hoặc sửa (goal) */
export function GoalDialog({ goal, draft, dueMode: initialMode, onCreated, onClosed }: { goal?: Goal; draft?: Partial<GoalDraft>; dueMode?: DueMode; onCreated?: (id: string) => void; onClosed: () => void }) {
  const init = { ...draft, ...goal }
  const [open, setOpen] = useState(true)
  const [title, setTitle] = useState(init.title ?? '')
  const [why, setWhy] = useState(init.why ?? '')
  const [dueMode, setDueMode] = useState<DueMode>(initialMode ?? (init.eventId ? 'event' : goal && !goal.due ? 'none' : 'date'))
  const [due, setDue] = useState(init.due ?? defaultDue())
  const [eventId, setEventId] = useState<string | null>(init.eventId ?? null)
  const [measure, setMeasure] = useState<GoalMeasure>(init.measure ?? 'none')
  const [target, setTarget] = useState<string>(init.target ? String(init.target) : '')
  const [unit, setUnit] = useState(init.unit ?? '')
  const [milestones, setMilestones] = useState<Milestone[]>(init.milestones ?? [])
  const [ms, setMs] = useState('')
  const [folderId, setFolderId] = useState<string | null>(init.folderId ?? null)
  const [color, setColor] = useState<string | undefined>(init.color)
  const [pinned, setPinned] = useState(init.pinned ?? true)

  const close = () => {
    setOpen(false)
    onClosed()
  }

  const events = useItems('event')
  const subjects = useSubjects()
  const pages = usePages()
  const now = Date.now()
  /** Buổi sắp tới làm được mốc đích: lịch thi trước, rồi các buổi không lặp */
  const upcoming = useMemo(() => {
    const from = startOfDay(now).getTime()
    const out: { e: StudyEvent; at: number }[] = []
    for (const e of events ?? []) {
      if (e.type !== 'exam' && e.repeat !== 'none' && e.id !== eventId) continue
      const at = occurrences(e, from, from + 400 * DAY)[0]
      if (at !== undefined || e.id === eventId) out.push({ e, at: at ?? e.start })
    }
    return out.sort((a, b) => (a.e.type === 'exam' ? 0 : 1) - (b.e.type === 'exam' ? 0 : 1) || a.at - b.at).slice(0, 12)
  }, [events, eventId])
  const subjectName = (folderId: string) => {
    const p = pages?.find((x) => x.id === folderId)
    return p ? pageTitle(p) : 'Không gian'
  }

  // Chọn kỳ thi khi chưa đặt tên → lấy tên kỳ thi; chọn không gian → lấy màu không gian
  useEffect(() => {
    if (dueMode === 'event' && !eventId && upcoming.length) setEventId(upcoming[0].e.id)
  }, [dueMode, eventId, upcoming])

  const targetNum = Math.max(0, Number(target.replace(',', '.')) || 0)
  const needsTarget = measure === 'focus' || measure === 'count'
  const valid = title.trim().length > 0 && (!needsTarget || targetNum > 0) && (dueMode !== 'event' || !!eventId)

  const addMilestone = () => {
    const t = ms.trim()
    if (!t) return
    setMilestones((m) => [...m, { id: nanoid(8), title: t, done: false }])
    setMs('')
  }

  const save = async () => {
    if (!valid) return
    const data: Partial<Goal> = {
      title: title.trim(),
      why: why.trim() || undefined,
      due: dueMode === 'date' ? due : null,
      eventId: dueMode === 'event' ? eventId : null,
      measure,
      target: needsTarget ? targetNum : undefined,
      unit: measure === 'count' ? unit.trim() : undefined,
      milestones: ms.trim() ? [...milestones, { id: nanoid(8), title: ms.trim(), done: false }] : milestones,
      folderId,
      pinned,
      ...(color ? { color } : {}),
    }
    if (goal) await patchGoal(goal.id, data)
    else {
      const id = await createGoal({ current: 0, ...data, title: data.title! })
      if (onCreated) onCreated(id)
      else goGoals(id)
    }
    close()
  }

  const QUICK = [
    { label: '1 tuần', d: dayKey(addDays(now, 7)) },
    { label: '1 tháng', d: dayKey(addDays(now, 30)) },
    { label: '3 tháng', d: dayKey(addDays(now, 91)) },
    { label: 'Cuối năm', d: `${new Date(now).getFullYear()}-12-31` },
  ]

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{goal ? 'Sửa mục tiêu' : 'Mục tiêu mới'}</DialogTitle>
          <DialogDescription>Đặt đích đến, Mực đếm ngược và tính tiến độ từ việc, lịch và phiên tập trung của bạn.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field label="Mục tiêu">
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Đạt IELTS 7.0, Qua môn Giải tích, Đọc 12 cuốn sách…" />
          </Field>
          <Field label="Vì sao điều này quan trọng (không bắt buộc)">
            <Textarea value={why} onChange={(e) => setWhy(e.target.value)} rows={2} className="min-h-0 resize-none" placeholder="Câu nhắc mình mỗi khi nản…" />
          </Field>

          <Field label="Hạn" as="div">
            <Segmented
              value={dueMode}
              onChange={setDueMode}
              options={[
                { id: 'date', label: 'Ngày', icon: <CalendarDays /> },
                { id: 'event', label: 'Theo lịch thi', icon: <GraduationCap /> },
                { id: 'none', label: 'Không hạn' },
              ]}
            />
            {dueMode === 'date' && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Input type="date" value={due} min={dayKey(now)} onChange={(e) => e.target.value && setDue(e.target.value)} className="h-8 w-auto" aria-label="Ngày đích" />
                {QUICK.map((q) => (
                  <Pill key={q.label} active={due === q.d} onClick={() => setDue(q.d)}>
                    {q.label}
                  </Pill>
                ))}
              </div>
            )}
            {dueMode === 'event' &&
              (upcoming.length ? (
                <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto" role="radiogroup" aria-label="Buổi trên lịch">
                  {upcoming.map(({ e, at }) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={eventId === e.id}
                        onClick={() => {
                          setEventId(e.id)
                          if (!title.trim()) setTitle(e.title)
                        }}
                        className={cn('flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors', eventId === e.id ? 'border-ink bg-ink-soft' : 'hover:bg-accent')}
                      >
                        {e.type === 'exam' ? <GraduationCap className="size-4 shrink-0" style={{ color: e.color }} /> : <span className="size-2 shrink-0 rounded-full" style={{ background: e.color }} />}
                        <span className="min-w-0 flex-1 truncate">{e.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {dayLabel(dayKey(at))} · {hhmm(at)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Chưa có lịch thi nào sắp tới. Thêm lịch thi trong Lịch học rồi quay lại đây — dời lịch thi thì mục tiêu tự dời theo.</p>
              ))}
          </Field>

          <Field label="Đo tiến độ bằng" as="div">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cách đo tiến độ">
              {MEASURES.map((m) => (
                <Pill key={m.id} active={measure === m.id} onClick={() => setMeasure(m.id)} title={m.hint} role="radio">
                  {m.label}
                </Pill>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{MEASURES.find((m) => m.id === measure)?.hint}</p>
            {measure === 'focus' && (
              <div className="mt-2 flex items-center gap-2 text-sm">
                <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="40" className="h-8 w-20 text-right tabular-nums" aria-label="Số giờ cần tập trung" />
                <span className="text-muted-foreground">giờ tập trung</span>
              </div>
            )}
            {measure === 'count' && (
              <div className="mt-2 flex items-center gap-2 text-sm">
                <Input inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="12" className="h-8 w-20 text-right tabular-nums" aria-label="Con số đích" />
                <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="cuốn sách" className="h-8 flex-1" aria-label="Đơn vị" />
              </div>
            )}
            {measure === 'milestones' && (
              <div className="mt-2 space-y-1">
                {milestones.map((m, i) => (
                  <div key={m.id} className="flex items-center gap-2 rounded-md px-1 text-sm">
                    <span className="w-4 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{m.title}</span>
                    <button type="button" onClick={() => setMilestones((x) => x.filter((y) => y.id !== m.id))} className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Bỏ cột mốc ${m.title}`}>
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <Input
                    value={ms}
                    onChange={(e) => setMs(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addMilestone()
                      }
                    }}
                    placeholder={milestones.length ? 'Cột mốc tiếp theo…' : 'Ôn xong chương 1, Làm 3 đề thử…'}
                    className="h-8"
                    aria-label="Thêm cột mốc"
                  />
                  <Button type="button" variant="outline" size="icon-sm" onClick={addMilestone} aria-label="Thêm cột mốc" disabled={!ms.trim()}>
                    <Plus />
                  </Button>
                </div>
              </div>
            )}
          </Field>

          {!!subjects?.length && (
            <Field label="Không gian (không bắt buộc)" as="div">
              <div className="flex flex-wrap gap-1.5">
                <Pill active={!folderId} onClick={() => setFolderId(null)}>
                  Không gắn
                </Pill>
                {subjects.map((s) => (
                  <Pill
                    key={s.id}
                    active={folderId === s.folderId}
                    onClick={() => {
                      setFolderId(s.folderId)
                      if (!goal) setColor(s.color)
                    }}
                  >
                    <SpaceIcon className="size-3.5" style={{ color: s.color }} /> {subjectName(s.folderId)}
                  </Pill>
                ))}
              </div>
              {folderId && <p className="mt-1.5 text-xs text-muted-foreground">Phiên tập trung trong không gian này được tính cho mục tiêu; thẻ cần ôn của không gian hiện ở trang mục tiêu.</p>}
            </Field>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2" role="radiogroup" aria-label="Màu mục tiêu">
              {LIST_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={c}
                  onClick={() => setColor(c)}
                  className={cn('grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-popover transition-transform active:scale-90', color === c && 'ring-2')}
                  style={{ background: c, ['--tw-ring-color' as string]: c }}
                >
                  {color === c && <Check className="size-3 text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={pinned} onCheckedChange={setPinned} />
              Ghim lên thanh bên
            </label>
          </div>

          <DialogFooter className="mt-1 gap-2 sm:justify-between">
            {goal ? (
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => {
                  void deleteGoal(goal)
                  close()
                  goGoals()
                }}
              >
                <Trash2 /> Xoá mục tiêu
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!valid}>
              {goal ? 'Lưu' : 'Đặt mục tiêu'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children, as = 'label' }: { label: string; children: React.ReactNode; as?: 'label' | 'div' }) {
  const Tag = as
  return (
    <Tag className="grid gap-1.5" {...(as === 'div' ? { role: 'group', 'aria-label': label } : {})}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div>{children}</div>
    </Tag>
  )
}

function Pill({ active, onClick, children, title, role }: { active?: boolean; onClick: () => void; children: React.ReactNode; title?: string; role?: string }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === 'radio' ? !!active : undefined}
      aria-pressed={role ? undefined : !!active}
      title={title}
      onClick={onClick}
      className={cn('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors', active ? 'border-ink bg-ink-soft font-medium text-ink' : 'hover:bg-accent')}
    >
      {children}
    </button>
  )
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; icon?: React.ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors [&_svg]:size-3.5',
            value === o.id ? 'bg-background font-medium text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}
