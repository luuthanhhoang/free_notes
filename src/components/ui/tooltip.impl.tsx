"use client"

import * as React from "react"
import { cn } from "cn"
import { Tooltip as TooltipPrimitive } from "radix-ui"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/* Chỉ chuột mới mở chú thích khi lướt qua. Apple Pencil (lơ lửng trên iPad) cũng phát pointermove;
 * nếu chú thích bật ra ngay lúc đó, Safari coi là "nội dung đổi khi hover" và nuốt mất cú chạm
 * đầu tiên → bút không bấm được nút. Chặn trước khi Radix xử lý (Radix bỏ qua khi defaultPrevented). */
const mouseOnly = (e: React.PointerEvent) => {
  if (e.pointerType !== 'mouse') e.preventDefault()
}

function TooltipTrigger({
  onPointerMove,
  onPointerEnter,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onPointerMove={(e) => {
        mouseOnly(e)
        onPointerMove?.(e)
      }}
      onPointerEnter={(e) => {
        mouseOnly(e)
        onPointerEnter?.(e)
      }}
      {...props}
    />
  )
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 inline-flex w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs text-background has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }

/** Chú thích kèm Provider riêng — dùng cho vỏ nạp lười (./tooltip.tsx), nơi Provider chung của app không phải Radix */
function TooltipWithProvider({
  provider,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root> & {
  provider: Omit<React.ComponentProps<typeof TooltipPrimitive.Provider>, 'children'>
}) {
  return (
    <TooltipPrimitive.Provider {...provider}>
      <Tooltip {...props} />
    </TooltipPrimitive.Provider>
  )
}

export { TooltipWithProvider }
