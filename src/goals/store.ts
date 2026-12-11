import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { toast } from '@/lib/app'
import { LIST_COLORS, useItems } from '@/lib/planner'
import { useSubjectResolver } from '@/subjects/store'
import { useNow } from '@/focus/store'
import { goalPace, goalProgress, goalTarget, daysLeft, sortGoals, type Goal, type Pace, type Progress, type Target } from './model'

/* Đọc/ghi mục tiêu. Bản ghi nằm trong bảng items (kind 'goal'), đồng bộ như việc/lịch. */

const toGoal = (r: { id: string; data: Record<string, unknown> }) => ({ ...(r.data as object), id: r.id }) as Goal

/** Mọi mục tiêu (cả đã xong / đã cất) */
export function useGoals(): Goal[] | undefined {
  return useLiveQuery(async () => (await db.items.where('kind').equals('goal').toArray()).filter((r) => !r.deleted).map(toGoal), [])
}

export function useGoal(id: string | null | undefined): Goal | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null
    const r = await db.items.get(id)
    return r && !r.deleted && r.kind === 'goal' ? toGoal(r) : null
  }, [id])
}

export interface GoalView {
  g: Goal
  target: Target | null
  /** số ngày còn lại (null = không có ngày đích) */
  days: number | null
  progress: Progress
  pace: Pace | null
}

/** Mục tiêu kèm ngày đích, tiến độ, nhịp — đọc từ việc, lịch, phiên tập trung, không gian */
export function useGoalViews(): GoalView[] | undefined {
  const goals = useGoals()
  const tasks = useItems('task')
  const events = useItems('event')
  const sessions = useItems('focus')
  const r = useSubjectResolver()
  // mỗi phút tính lại → qua nửa đêm đếm ngược tự cập nhật
  const now = useNow(true, 60_000)
  const minute = Math.floor(now / 60_000)
  return useMemo(() => {
    if (!goals || !tasks || !events || !sessions) return undefined
    const t = minute * 60_000
    const ctx = { tasks, sessions, inSpace: r ? (s: Parameters<typeof r.ofFocus>[0], folderId: string) => r.ofFocus(s)?.folderId === folderId : undefined }
    const views = goals.map((g) => {
      const target = goalTarget(g, events, t)
      const progress = goalProgress(g, ctx)
      return { g, target, days: target ? daysLeft(target.at, t) : null, progress, pace: goalPace(g, progress, target, t) }
    })
    const byId = new Map(views.map((v) => [v.g.id, v]))
    return sortGoals(goals, (g) => byId.get(g.id)!.target).map((g) => byId.get(g.id)!)
  }, [goals, tasks, events, sessions, r, minute])
}

/** Mục tiêu đang theo đuổi */
export function useActiveGoals(): GoalView[] | undefined {
  const all = useGoalViews()
  return useMemo(() => all?.filter((v) => v.g.status === 'active'), [all])
}

/* ---------- Ghi ---------- */

async function nextColor() {
  const used = new Set((await db.items.where('kind').equals('goal').toArray()).filter((r) => !r.deleted && r.data.status === 'active').map((r) => r.data.color as string))
  return LIST_COLORS.find((c) => !used.has(c)) ?? LIST_COLORS[used.size % LIST_COLORS.length]
}

export type GoalDraft = Partial<Omit<Goal, 'id'>> & { title: string }

export async function createGoal(draft: GoalDraft): Promise<string> {
  const id = 'goal-' + nanoid(10)
  const now = Date.now()
  const goal: Omit<Goal, 'id'> = {
    measure: 'none',
    status: 'active',
    pinned: true,
    startAt: now,
    createdAt: now,
    order: now,
    ...draft,
    color: draft.color ?? (await nextColor()),
    title: draft.title.trim() || 'Mục tiêu mới',
  }
  await db.items.put({ id, kind: 'goal', deleted: 0, data: goal as unknown as Record<string, unknown> })
  return id
}

export async function patchGoal(id: string, patch: Partial<Omit<Goal, 'id'>>) {
  const cur = await db.items.get(id)
  if (!cur || cur.deleted) return
  await db.items.update(id, { data: { ...cur.data, ...(patch as Record<string, unknown>) } })
}

export async function completeGoal(g: Goal) {
  await patchGoal(g.id, { status: 'done', doneAt: Date.now() })
  toast(`Hoàn thành mục tiêu “${g.title}”. Xuất sắc!`, { label: 'Hoàn tác', run: () => patchGoal(g.id, { status: g.status, doneAt: g.doneAt ?? null }) })
}

export async function reopenGoal(g: Goal) {
  await patchGoal(g.id, { status: 'active', doneAt: null })
}

/** Xoá mục tiêu; việc đã gắn được gỡ liên kết (việc vẫn còn) */
export async function deleteGoal(g: Goal) {
  const linked = (await db.items.where('kind').equals('task').toArray()).filter((r) => !r.deleted && r.data.goalId === g.id)
  await db.transaction('rw', db.items, async () => {
    await db.items.update(g.id, { deleted: 1, data: {} })
    for (const t of linked) await db.items.update(t.id, { data: { ...t.data, goalId: null } })
  })
  const { id, ...data } = g
  toast(`Đã xoá mục tiêu “${g.title}”.`, {
    label: 'Hoàn tác',
    run: async () => {
      await db.items.put({ id, kind: 'goal', deleted: 0, data: data as unknown as Record<string, unknown> })
      for (const t of linked) {
        const cur = await db.items.get(t.id)
        if (cur && !cur.deleted) await db.items.update(t.id, { data: { ...cur.data, goalId: g.id } })
      }
    },
  })
}

/** Gắn / gỡ một việc khỏi mục tiêu */
export async function setTaskGoal(taskId: string, goalId: string | null) {
  const cur = await db.items.get(taskId)
  if (!cur || cur.deleted) return
  await db.items.update(taskId, { data: { ...cur.data, goalId } })
}
