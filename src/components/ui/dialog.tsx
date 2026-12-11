/* Vỏ nạp lười của dialog.impl.tsx (xem ./lazy.tsx) */
import { lazyPart, lazyRoot, lazyTrigger } from './lazy'

export const Dialog = lazyRoot((m) => m.DI.Dialog)
export const DialogTrigger = lazyTrigger((m) => m.DI.DialogTrigger, 'dialog-trigger', 'dialog')
export const DialogClose = lazyPart((m) => m.DI.DialogClose)
export const DialogContent = lazyPart((m) => m.DI.DialogContent)
export const DialogDescription = lazyPart((m) => m.DI.DialogDescription)
export const DialogFooter = lazyPart((m) => m.DI.DialogFooter)
export const DialogHeader = lazyPart((m) => m.DI.DialogHeader)
export const DialogOverlay = lazyPart((m) => m.DI.DialogOverlay)
export const DialogPortal = lazyPart((m) => m.DI.DialogPortal)
export const DialogTitle = lazyPart((m) => m.DI.DialogTitle)
