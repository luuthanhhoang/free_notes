/* Kiểm tra truy cập tự động: chạy axe-core trên vài thành phần quan trọng (happy-dom).
 * Mục đích: không lùi lại các lỗi đã sửa (nhãn nút, vai trò ARIA cho cây trang / lưới lịch / bảng việc, lồng nút trong nút).
 * Tương phản màu không đo được ở đây (happy-dom không tính bố cục, màu) → xem docs/truy-cap.md và scripts đo token. */
import { createElement as h, act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterEach, describe, expect, it } from 'vitest'
import type { Task, StudyEvent } from '@/lib/planner'
import { TaskRow } from '@/planner/shared'
import { TimeGrid } from '@/planner/TimeGrid'
import { MonthView, DayList } from '@/planner/CalendarViews'
import { Button } from '@/components/ui/button'

// React 19: báo cho React biết đang chạy trong môi trường test để act() không cảnh báo
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLElement | null = null

async function render(el: ReactElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(h('main', null, el)))
  return host
}

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = null
  host = null
})

/** Chạy axe, chỉ giữ lỗi mức serious/critical; tắt các luật cần bố cục thật hoặc cả trang */
async function seriousViolations(ctx: Element) {
  const res = await axe.run(ctx, {
    resultTypes: ['violations'],
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
      'page-has-heading-one': { enabled: false },
      'landmark-one-main': { enabled: false },
    },
  })
  return res.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

const today = new Date()
today.setHours(0, 0, 0, 0)
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const task = (over: Partial<Task> = {}): Task => ({
  id: 't1',
  title: 'Làm bài tập chương 2',
  status: 'todo',
  due: key(today),
  dueTime: '14:00',
  minutes: 60,
  priority: 2,
  order: 1,
  createdAt: 0,
  ...over,
})

const event: StudyEvent = {
  id: 'e1',
  title: 'Giải tích',
  start: today.getTime() + 9 * 3_600_000,
  minutes: 90,
  repeat: 'none',
  remind: null,
  color: '#6d5bd0',
  place: 'P.201',
}

describe('truy cập: không lỗi axe serious/critical', () => {
  it('bộ kiểm tra thật sự bắt lỗi (nút icon không tên, nút lồng nút)', async () => {
    const el = await render(h('div', { role: 'button', tabIndex: 0 }, h('button', null, h('svg', { 'aria-hidden': true }))))
    const v = await seriousViolations(el)
    expect(v.some((x) => x.startsWith('button-name'))).toBe(true)
    expect(v.some((x) => x.startsWith('nested-interactive'))).toBe(true)
  })

  it('nút chỉ có icon phải có tên', async () => {
    const el = await render(h(Button, { size: 'icon-sm', 'aria-label': 'Đóng' }, h('svg', { 'aria-hidden': true })))
    expect(await seriousViolations(el)).toEqual([])
  })

  it('dòng việc (danh sách và bảng): tên việc là nút, không lồng nút trong nút', async () => {
    const el = await render(
      h('div', { role: 'list' }, [
        h('div', { role: 'listitem', key: 1 }, h(TaskRow, { t: task(), onOpen: () => {}, drag: { onPointerDown: () => {} } })),
        h('div', { role: 'listitem', key: 2 }, h(TaskRow, { t: task({ id: 't2', title: 'Đã xong', status: 'done' }), onOpen: () => {} })),
      ]),
    )
    expect(el.querySelectorAll('button[data-task-open]').length).toBe(2)
    expect(await seriousViolations(el)).toEqual([])
  })

  it('lưới giờ (Ngày/Tuần): cột ngày là group có nhãn, khối dời được bằng phím', async () => {
    const days = [0, 1, 2].map((i) => new Date(today.getTime() + i * 86_400_000))
    const el = await render(
      h(TimeGrid, {
        days,
        h0: 6,
        occ: [{ e: event, at: event.start }],
        tasks: [task()],
        studied: [],
        pages: new Map(),
        now: Date.now(),
        onCreateClick: () => {},
        onOpenEvent: () => {},
        onOpenTask: () => {},
        onCommit: () => {},
        scrollRef: { current: null },
      }),
    )
    expect(el.querySelectorAll('[role="group"][aria-label]').length).toBe(3)
    expect(el.querySelectorAll('[data-kb-block][aria-describedby]').length).toBe(2)
    expect(await seriousViolations(el)).toEqual([])
  })

  it('lưới giờ: Alt + mũi tên dời khối', async () => {
    const commits: { start: number; minutes: number }[] = []
    const el = await render(
      h(TimeGrid, {
        days: [today],
        h0: 6,
        occ: [{ e: event, at: event.start }],
        tasks: [],
        studied: [],
        pages: new Map(),
        now: Date.now(),
        onCreateClick: () => {},
        onOpenEvent: () => {},
        onOpenTask: () => {},
        onCommit: (c) => commits.push({ start: c.start, minutes: c.minutes }),
        scrollRef: { current: null },
      }),
    )
    const block = el.querySelector<HTMLElement>('[data-kb-block="e1"]')!
    await act(async () => {
      block.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }))
      block.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }))
      block.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true }))
    })
    expect(commits).toEqual([
      { start: event.start + 15 * 60_000, minutes: 90 },
      { start: event.start + 86_400_000, minutes: 90 },
      { start: event.start, minutes: 105 },
    ])
  })

  it('lịch tháng và lịch trình', async () => {
    const occByDay = new Map([[key(today), [{ e: event, at: event.start }]]])
    const tasksByDay = new Map([[key(today), [task()]]])
    const el = await render(
      h('div', null, [
        h(MonthView, { key: 'm', anchor: today, occByDay, tasksByDay, narrow: false, onPickDay: () => {}, onOpenEvent: () => {}, onOpenTask: () => {} }),
        h(DayList, { key: 'd', occ: [{ e: event, at: event.start }], tasks: [task()], now: Date.now(), onOpenEvent: () => {}, onOpenTask: () => {} }),
      ]),
    )
    // mỗi ô ngày có một nút để Tab tới
    expect(el.querySelectorAll('button[aria-current="date"]').length).toBe(1)
    expect(await seriousViolations(el)).toEqual([])
  })
})
