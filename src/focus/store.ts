import { useEffect, useState, useSyncExternalStore } from 'react'
import { readLocal, toast, writeLocal } from '@/lib/app'
import { db } from '@/db'
import { getItems, patchItem, putItem, type PlantKind, type Task } from '@/lib/planner'
import { chime, notify } from './alerts'
import { ambientPlaying, playAmbient, setAmbientVolume, stopAmbient, type Ambient } from './sounds'

/* Hẹn giờ tập trung: một kho dùng chung cho cả ứng dụng, lưu vào localStorage
 * → chuyển trang, tải lại, mở lại vẫn chạy tiếp đúng giờ (tính theo đồng hồ, không đếm nhịp). */

export type Phase = 'idle' | 'focus' | 'break'
export type Mode = 'timer' | 'stopwatch'

export interface FocusState {
  phase: Phase
  mode: Mode
  /** thời lượng dự định (ms) — 0 với bấm giờ */
  planned: number
  startedAt: number
  /** đang tạm dừng từ lúc nào */
  pausedAt: number | null
  /** tổng thời gian đã tạm dừng (ms) */
  pausedTotal: number
  plant: PlantKind
  label: string
  taskId: string | null
  pageId: string | null
  /** buổi học (lịch) đang học */
  eventId: string | null
  /** mục tiêu mà phiên này dành cho (trạng thái lưu từ bản cũ có thể thiếu) */
  goalId?: string | null
  /** chế độ nghiêm: rời Mực quá 15 giây thì cây héo */
  strict: boolean
  /** số phiên tập trung đã xong liên tiếp (để chèn nghỉ dài) */
  streak: number
  awaySince: number | null
}

export interface FocusPrefs {
  minutes: number
  breakMinutes: number
  longBreakMinutes: number
  plant: PlantKind
  strict: boolean
  mode: Mode
  autoBreak: boolean
  sound: boolean
  /** mục tiêu phút tập trung mỗi ngày */
  goal: number
  /** âm thanh nền khi tập trung */
  ambient: Ambient
  /** âm lượng âm thanh nền 0 → 1 */
  volume: number
  /** hết giờ nghỉ thì tự vào phiên kế */
  autoNext: boolean
  /** Phố Mực: tắt hoạt ảnh dựng công trình, nước gợn */
  reduceMotion: boolean
}

/** Tổng kết phiên vừa xong — hiện thẻ “Phiên vừa xong” để ghi chú, đánh dấu xong việc */
export interface Recap {
  sessionId: string
  minutes: number
  label: string
  taskId: string | null
  pageId: string | null
  at: number
  /** loài cây vừa mở khoá nhờ phiên này */
  unlocked: PlantKind[]
}

const KEY = 'fn:focus'
const PREFS = 'fn:focus-prefs'
const RECAP = 'fn:focus-recap'
const IDLE: FocusState = {
  phase: 'idle',
  mode: 'timer',
  planned: 0,
  startedAt: 0,
  pausedAt: null,
  pausedTotal: 0,
  plant: 'sprout',
  label: '',
  taskId: null,
  pageId: null,
  eventId: null,
  goalId: null,
  strict: false,
  streak: 0,
  awaySince: null,
}
export const DEFAULT_PREFS: FocusPrefs = {
  minutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  plant: 'sprout',
  strict: false,
  mode: 'timer',
  autoBreak: true,
  sound: true,
  goal: 120,
  ambient: 'off',
  volume: 0.5,
  autoNext: false,
  reduceMotion: false,
}

/** Phiên bấm giờ tự do phải đủ 10 phút mới “trồng” được cây */
export const STOPWATCH_MIN = 10 * 60_000
/** Bỏ dở trong 10 giây đầu → coi như bấm nhầm, không tính cây héo */
const GRACE = 10_000
const STRICT_AWAY = 15_000

let state: FocusState = { ...IDLE, ...readLocal<Partial<FocusState>>(KEY, {}) }
let prefs: FocusPrefs = { ...DEFAULT_PREFS, ...readLocal<Partial<FocusPrefs>>(PREFS, {}) }
let recap: Recap | null = readLocal<Recap | null>(RECAP, null)
const subs = new Set<() => void>()
const emit = () => {
  subs.forEach((l) => l())
  syncAmbient()
}

/** Âm thanh nền chỉ phát khi đang tập trung và không tạm dừng */
function syncAmbient() {
  if (typeof window === 'undefined') return
  setAmbientVolume(prefs.volume)
  if (state.phase === 'focus' && !state.pausedAt && prefs.ambient !== 'off') playAmbient(prefs.ambient)
  else stopAmbient()
}

function set(next: Partial<FocusState>) {
  state = { ...state, ...next }
  writeLocal(KEY, state)
  emit()
  tick()
}

export const getFocus = () => state
export const getPrefs = () => prefs
export function setPrefs(p: Partial<FocusPrefs>) {
  prefs = { ...prefs, ...p }
  writeLocal(PREFS, prefs)
  emit()
}

export function useFocus() {
  const s = useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => state,
  )
  const p = useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => prefs,
  )
  return { s, prefs: p }
}

export function useRecap() {
  return useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => recap,
  )
}
function setRecap(r: Recap | null) {
  recap = r
  writeLocal(RECAP, r)
  emit()
}
export const dismissRecap = () => setRecap(null)
/** Lưu ghi chú “đã làm được gì” vào phiên vừa xong */
export async function saveRecapNote(note: string) {
  if (!recap) return
  await patchItem('focus', recap.sessionId, { note: note.trim() || undefined })
}

/** Đánh dấu một việc đã xong (từ thẻ tổng kết / thông báo) */
export async function finishTask(id: string) {
  await patchItem('task', id, { status: 'done', doneAt: Date.now() })
  // việc đã xong → phiên kế (sau giờ nghỉ) không gắn với nó nữa
  if (state.taskId === id && state.phase !== 'focus') set({ taskId: null, label: '', pageId: null })
}
/** Bắt đầu phiên cho một việc → việc chuyển sang “đang làm” */
async function markDoing(id: string) {
  const r = await db.items.get(id)
  if (r && !r.deleted && r.kind === 'task' && (r.data as unknown as Task).status === 'todo') await patchItem('task', id, { status: 'doing' })
}

/** Thời gian đã chạy (ms), trừ lúc tạm dừng */
export const elapsed = (s: FocusState, now = Date.now()) => Math.max(0, (s.pausedAt ?? now) - s.startedAt - s.pausedTotal)
export const remaining = (s: FocusState, now = Date.now()) => (s.mode === 'stopwatch' && s.phase === 'focus' ? 0 : Math.max(0, s.planned - elapsed(s, now)))
/** Tiến độ lớn của cây, 0 → 1 */
export const progress = (s: FocusState, now = Date.now()) =>
  s.phase === 'idle' ? 0 : s.mode === 'stopwatch' && s.phase === 'focus' ? Math.min(1, elapsed(s, now) / Math.max(STOPWATCH_MIN, 45 * 60_000)) : Math.min(1, elapsed(s, now) / Math.max(1, s.planned))

/** Đồng hồ cập nhật mỗi giây cho giao diện */
export function useNow(active = true, every = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [active, every])
  return now
}

/* ---------- Thao tác ---------- */

export function startFocus(opts: Partial<Pick<FocusState, 'label' | 'taskId' | 'pageId' | 'eventId' | 'goalId' | 'plant' | 'strict' | 'mode'>> & { minutes?: number } = {}) {
  if (opts.taskId) void markDoing(opts.taskId)
  // Đang tập trung → không bỏ phiên, chỉ chuyển phiên sang nội dung mới
  if (state.phase === 'focus') {
    if (opts.label !== undefined || opts.taskId !== undefined) {
      set({ label: opts.label ?? state.label, taskId: opts.taskId ?? null, pageId: opts.pageId ?? state.pageId, eventId: opts.eventId ?? null, goalId: opts.goalId ?? null })
      toast(`Phiên đang chạy giờ dành cho: ${opts.label || 'việc mới'}`)
    }
    return
  }
  const mode = opts.mode ?? prefs.mode
  const minutes = opts.minutes ?? prefs.minutes
  ensurePermission()
  set({
    ...IDLE,
    phase: 'focus',
    mode,
    planned: mode === 'timer' ? minutes * 60_000 : 0,
    startedAt: Date.now(),
    plant: opts.plant ?? prefs.plant,
    strict: opts.strict ?? prefs.strict,
    label: opts.label ?? '',
    taskId: opts.taskId ?? null,
    pageId: opts.pageId ?? null,
    eventId: opts.eventId ?? null,
    goalId: opts.goalId ?? null,
    streak: state.phase === 'break' || state.phase === 'idle' ? state.streak : 0,
  })
}

export function pauseFocus() {
  if (state.phase === 'idle' || state.pausedAt) return
  set({ pausedAt: Date.now() })
}
export function resumeFocus() {
  if (!state.pausedAt) return
  set({ pausedTotal: state.pausedTotal + (Date.now() - state.pausedAt), pausedAt: null })
}

async function record(result: 'grown' | 'withered', end = Date.now(), focused = elapsed(state, end)) {
  const s = state
  const session = {
    start: s.startedAt,
    end,
    planned: s.planned,
    result,
    plant: s.plant,
    label: s.label || undefined,
    taskId: s.taskId,
    pageId: s.pageId,
    eventId: s.eventId,
    ...(s.goalId ? { goalId: s.goalId } : {}),
    focused,
  }
  return { id: await putItem('focus', session), session }
}

/** Bỏ cuộc: cây héo (trừ khi vừa bắt đầu chưa tới 10 giây) */
export async function giveUp(reason?: string) {
  if (state.phase === 'break') return skipBreak()
  if (state.phase !== 'focus') return
  const e = elapsed(state)
  if (e >= GRACE) await record('withered')
  set({ ...IDLE, streak: 0 })
  if (e >= GRACE) toast(reason ?? 'Cây đã héo. Lần sau mình cố thêm chút nữa nhé 🌱')
}

/** Kết thúc bấm giờ tự do: đủ 10 phút thì cây lớn, chưa đủ thì héo */
export async function stopStopwatch() {
  if (state.phase !== 'focus' || state.mode !== 'stopwatch') return
  const e = elapsed(state)
  if (e < STOPWATCH_MIN) return giveUp(`Chưa đủ 10 phút nên cây chưa kịp lớn (${Math.round(e / 60000)} phút).`)
  await complete()
}

async function complete() {
  const s = state
  // Nhiều tab cùng mở → chỉ một tab ghi phiên
  if (localStorage.getItem('fn:focus-done') === String(s.startedAt)) return set({ ...IDLE, streak: s.streak + 1 })
  localStorage.setItem('fn:focus-done', String(s.startedAt))
  const end = s.mode === 'timer' ? s.startedAt + s.pausedTotal + s.planned : Date.now()
  // thống kê + tên loài cây chỉ cần lúc xong phiên: nạp lười, không nằm trong gói chính (thanh bên dùng store này)
  const [before, { newlyUnlocked, totals }, { PLANTS }] = await Promise.all([getItems('focus').catch(() => []), import('./stats'), import('./Plant')])
  const { id, session } = await record('grown', end, s.mode === 'timer' ? s.planned : elapsed(s, end))
  const unlocked = newlyUnlocked(totals(before, prefs.goal), totals([...before, { ...session, id }], prefs.goal))
  const streak = s.streak + 1
  const mins = Math.round((end - s.startedAt - s.pausedTotal) / 60000)
  setRecap({ sessionId: id, minutes: mins, label: s.label, taskId: s.taskId, pageId: s.pageId, at: end, unlocked })
  if (prefs.sound) chime('done')
  notify('Hoàn thành phiên tập trung 🌳', `${mins} phút${s.label ? ` · ${s.label}` : ''}. Nghỉ một chút nhé!`)
  if (prefs.autoBreak && s.mode === 'timer') {
    const long = streak % 4 === 0
    set({ ...IDLE, phase: 'break', mode: 'timer', planned: (long ? prefs.longBreakMinutes : prefs.breakMinutes) * 60_000, startedAt: end, plant: s.plant, streak, label: s.label, taskId: s.taskId, pageId: s.pageId, eventId: s.eventId, goalId: s.goalId ?? null })
  } else set({ ...IDLE, streak })
  const taskId = s.taskId
  toast(`Đã trồng thêm một cây (${mins} phút). Giỏi lắm!`, taskId ? { label: 'Xong việc', run: () => void finishTask(taskId).then(() => recap?.taskId === taskId && setRecap({ ...recap, taskId: null })) } : undefined)
  for (const k of unlocked) toast(`Mở khoá loài mới: ${PLANTS.find((p) => p.id === k)?.name ?? k}`)
}

export function startBreak(minutes = prefs.breakMinutes) {
  set({ ...IDLE, phase: 'break', mode: 'timer', planned: minutes * 60_000, startedAt: Date.now(), streak: state.streak })
}
export function skipBreak() {
  set({ ...IDLE, streak: state.streak, label: state.label, taskId: state.taskId, pageId: state.pageId, eventId: state.eventId, goalId: state.goalId ?? null })
}
/** Hết giờ nghỉ → vào phiên mới luôn với cùng việc đang làm */
export function nextFocus() {
  startFocus({ label: state.label, taskId: state.taskId, pageId: state.pageId, eventId: state.eventId, goalId: state.goalId ?? null })
}
/** Thêm/bớt phút (luôn chừa lại ít nhất 1 phút) */
export function addMinutes(n: number) {
  if (state.phase === 'idle' || state.mode !== 'timer') return
  set({ planned: Math.max(elapsed(state) + 60_000, state.planned + n * 60_000) })
}
/** Đặt lại số phút còn lại của phiên đang chạy */
export function setRemainingMinutes(n: number) {
  if (state.phase === 'idle' || state.mode !== 'timer' || !(n > 0)) return
  set({ planned: elapsed(state) + Math.round(n * 60) * 1000 })
}

/* ---------- Đồng hồ nền: kiểm tra hết giờ, tiêu đề tab, chế độ nghiêm ---------- */

let timer: number | undefined
const baseTitle = typeof document !== 'undefined' ? document.title : ''
const fmt = (ms: number) => {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function tick() {
  clearTimeout(timer)
  if (state.phase === 'idle') {
    document.title = baseTitle
    return
  }
  const now = Date.now()
  if (!state.pausedAt && state.mode === 'timer' && remaining(state, now) <= 0) {
    if (state.phase === 'focus') void complete()
    else {
      if (prefs.sound) chime('break')
      notify('Hết giờ nghỉ', 'Sẵn sàng cho phiên tiếp theo chưa?')
      if (prefs.autoNext) {
        const { label, taskId, pageId, eventId, goalId } = state
        set({ ...IDLE, streak: state.streak })
        startFocus({ label, taskId, pageId, eventId, goalId })
        toast('Hết giờ nghỉ — đã vào phiên mới.')
      } else {
        set({ ...IDLE, streak: state.streak, label: state.label, taskId: state.taskId, pageId: state.pageId, eventId: state.eventId, goalId: state.goalId ?? null, phase: 'idle' })
        toast('Hết giờ nghỉ — bấm Bắt đầu để vào phiên mới.', { label: 'Bắt đầu', run: nextFocus })
      }
    }
    return
  }
  const shown = state.mode === 'stopwatch' && state.phase === 'focus' ? elapsed(state, now) : remaining(state, now)
  document.title = `${state.pausedAt ? '⏸' : state.phase === 'break' ? '☕' : '🌱'} ${fmt(shown)} · ${baseTitle}`
  timer = window.setTimeout(tick, 1000 - (now % 1000) + 5)
}

if (typeof window !== 'undefined') {
  // Mở lại khi đã quá giờ → tổng kết ngay
  queueMicrotask(() => {
    tick()
    syncAmbient()
  })
  document.addEventListener('visibilitychange', () => {
    if (state.phase !== 'focus' || state.pausedAt) return
    if (document.visibilityState === 'hidden') {
      set({ awaySince: Date.now() })
      if (state.strict) notify('Cây đang lớn 🌱', 'Quay lại Mực trong 15 giây để cây không bị héo nhé.')
    } else if (state.awaySince) {
      const away = Date.now() - state.awaySince
      set({ awaySince: null })
      if (state.strict && away > STRICT_AWAY) void giveUp(`Bạn đã rời Mực ${Math.round(away / 1000)} giây nên cây bị héo (chế độ nghiêm).`)
    }
  })
  // Đồng bộ giữa các tab đang mở
  window.addEventListener('storage', (e) => {
    if (e.key === KEY && e.newValue) {
      state = { ...IDLE, ...JSON.parse(e.newValue) }
      // âm thanh nền chỉ phát ở tab vừa thao tác → tab này im
      subs.forEach((l) => l())
      stopAmbient()
      tick()
    } else if (e.key === PREFS && e.newValue) {
      prefs = { ...DEFAULT_PREFS, ...JSON.parse(e.newValue) }
      subs.forEach((l) => l())
      if (ambientPlaying() !== 'off') syncAmbient()
    } else if (e.key === RECAP) {
      recap = e.newValue ? JSON.parse(e.newValue) : null
      subs.forEach((l) => l())
    }
  })
}

function ensurePermission() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  // Chỉ xin trong cú bấm: iOS bỏ qua, Chrome tự chặn/thu nhỏ lời xin quyền ngoài cử chỉ (vd. phiên tự bắt đầu sau giờ nghỉ)
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
  if (ua && !ua.isActive) return
  Notification.requestPermission().catch(() => {})
}
