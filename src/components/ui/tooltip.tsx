/* Vỏ nạp lười của tooltip.impl.tsx (xem ./lazy.tsx).
 *
 * Radix cần một TooltipProvider bọc cả app; Provider thật nằm trong gói Radix (kéo theo popper + floating-ui),
 * mà đổi Provider sau khi nạp sẽ gắn lại toàn bộ app. Nên ở đây TooltipProvider chỉ giữ cấu hình, mỗi chú thích
 * có Provider Radix riêng, còn phần chung của Provider — "vừa có chú thích đóng thì chú thích kế tiếp hiện ngay,
 * không chờ" (skipDelayDuration) — làm lại bằng một cờ dùng chung bên dưới. */
import * as React from 'react'
import { lazyPart, lazyRoot, lazyTrigger } from './lazy'
import type { TooltipWithProvider } from './tooltip.impl'

type Cfg = { delayDuration: number; skipDelayDuration: number; disableHoverableContent?: boolean }
const Config = React.createContext<Cfg>({ delayDuration: 700, skipDelayDuration: 300 })

export function TooltipProvider({
  delayDuration = 0,
  skipDelayDuration = 300,
  disableHoverableContent,
  children,
}: Partial<Cfg> & { children?: React.ReactNode }) {
  const value = React.useMemo(
    () => ({ delayDuration, skipDelayDuration, disableHoverableContent }),
    [delayDuration, skipDelayDuration, disableHoverableContent],
  )
  return <Config.Provider value={value}>{children}</Config.Provider>
}

// Cờ chung như Provider của Radix: mặc định phải chờ; có chú thích mở → bỏ chờ; đóng xong skipDelayDuration ms → chờ lại
let openDelayed = true
let skipTimer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
const setDelayed = (v: boolean) => {
  if (openDelayed === v) return
  openDelayed = v
  subs.forEach((l) => l())
}
function onAnyOpenChange(open: boolean, skip: number) {
  clearTimeout(skipTimer)
  if (open) setDelayed(false)
  else skipTimer = setTimeout(() => setDelayed(true), skip)
}

const Root = lazyRoot((m) => m.TT.TooltipWithProvider, false)

export function Tooltip({ delayDuration, onOpenChange, ...props }: Omit<React.ComponentProps<typeof TooltipWithProvider>, 'provider'>) {
  const cfg = React.useContext(Config)
  const delayed = React.useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => openDelayed,
    () => openDelayed,
  )
  const provider = React.useMemo(
    () => ({ delayDuration: cfg.delayDuration, skipDelayDuration: cfg.skipDelayDuration, disableHoverableContent: cfg.disableHoverableContent }),
    [cfg],
  )
  return (
    <Root
      {...props}
      provider={provider}
      delayDuration={delayDuration ?? (delayed ? cfg.delayDuration : 0)}
      onOpenChange={(open: boolean) => {
        onAnyOpenChange(open, cfg.skipDelayDuration)
        onOpenChange?.(open)
      }}
    />
  )
}

export const TooltipTrigger = lazyTrigger((m) => m.TT.TooltipTrigger, 'tooltip-trigger')
export const TooltipContent = lazyPart((m) => m.TT.TooltipContent)
