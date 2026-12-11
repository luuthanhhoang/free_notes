/* Vỏ nạp lười của dropdown-menu.impl.tsx (xem ./lazy.tsx) */
import { lazyPart, lazyRoot, lazyTrigger } from './lazy'

export const DropdownMenu = lazyRoot((m) => m.DM.DropdownMenu)
export const DropdownMenuTrigger = lazyTrigger((m) => m.DM.DropdownMenuTrigger, 'dropdown-menu-trigger', 'menu')
export const DropdownMenuPortal = lazyPart((m) => m.DM.DropdownMenuPortal)
export const DropdownMenuContent = lazyPart((m) => m.DM.DropdownMenuContent)
export const DropdownMenuGroup = lazyPart((m) => m.DM.DropdownMenuGroup)
export const DropdownMenuLabel = lazyPart((m) => m.DM.DropdownMenuLabel)
export const DropdownMenuItem = lazyPart((m) => m.DM.DropdownMenuItem)
export const DropdownMenuCheckboxItem = lazyPart((m) => m.DM.DropdownMenuCheckboxItem)
export const DropdownMenuRadioGroup = lazyPart((m) => m.DM.DropdownMenuRadioGroup)
export const DropdownMenuRadioItem = lazyPart((m) => m.DM.DropdownMenuRadioItem)
export const DropdownMenuSeparator = lazyPart((m) => m.DM.DropdownMenuSeparator)
export const DropdownMenuShortcut = lazyPart((m) => m.DM.DropdownMenuShortcut)
export const DropdownMenuSub = lazyPart((m) => m.DM.DropdownMenuSub)
export const DropdownMenuSubTrigger = lazyPart((m) => m.DM.DropdownMenuSubTrigger)
export const DropdownMenuSubContent = lazyPart((m) => m.DM.DropdownMenuSubContent)
