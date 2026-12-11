/* Vỏ nạp lười của popover.impl.tsx (xem ./lazy.tsx) */
import { lazyPart, lazyRoot, lazyTrigger } from './lazy'

export const Popover = lazyRoot((m) => m.PO.Popover)
export const PopoverTrigger = lazyTrigger((m) => m.PO.PopoverTrigger, 'popover-trigger', 'dialog')
export const PopoverAnchor = lazyPart((m) => m.PO.PopoverAnchor)
export const PopoverContent = lazyPart((m) => m.PO.PopoverContent)
export const PopoverDescription = lazyPart((m) => m.PO.PopoverDescription)
export const PopoverHeader = lazyPart((m) => m.PO.PopoverHeader)
export const PopoverTitle = lazyPart((m) => m.PO.PopoverTitle)
