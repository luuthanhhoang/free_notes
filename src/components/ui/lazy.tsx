import * as React from 'react'
import { Slot } from 'radix-ui'

/* Nạp lười Radix cho menu, popover, hộp thoại, chú thích (~36 kB gzip, cùng floating-ui) — không nằm trong gói chính.
 *
 * Mỗi thành phần shadcn ở đây là một lớp vỏ mỏng:
 *  - đã nạp → vẽ đúng thành phần thật (./*.impl.tsx), y hệt trước;
 *  - chưa nạp → nút mở (Trigger) vẽ ngay như một nút đóng; bấm vào thì nạp rồi mở; nội dung (Content, Item…) chưa vẽ gì;
 *    hộp thoại điều khiển bằng `open` thì nạp ngay khi open = true.
 * Gói được nạp sẵn ngay sau khi trang tải xong (main.tsx), nên thường đã có trước lần bấm đầu tiên.
 * Lúc nạp xong, nút mở được gắn lại một lần (đổi sang thành phần thật). */

type Impl = typeof import('./radix-impl')
let impl: Impl | null = null
let loading: Promise<Impl> | null = null
const subs = new Set<() => void>()

export function loadRadix(): Promise<Impl> {
  return (loading ??= import('./radix-impl').then((m) => {
    impl = m
    subs.forEach((l) => l())
    return m
  }))
}

function useRadix() {
  return React.useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => impl,
    () => impl,
  )
}

type AnyProps = Record<string, unknown> & { children?: React.ReactNode }
type RootProps = AnyProps & { open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void }

/** Lời yêu cầu mở từ nút mở khi Radix chưa nạp (null: không nằm trong lớp vỏ) */
const Pending = React.createContext<(() => void) | null>(null)

/** Gốc (Root): giữ trạng thái "muốn mở" tới khi nạp xong. `opens`: bấm nút mở thì mở (menu, popover, hộp thoại; không với chú thích) */
export function lazyRoot<C extends React.ElementType>(pick: (m: Impl) => C, opens = true) {
  function Root(props: React.ComponentProps<C>) {
    const m = useRadix()
    const { open, onOpenChange, defaultOpen, children } = props as RootProps
    const [want, setWant] = React.useState(false)
    React.useEffect(() => {
      if (!m && (open || want)) void loadRadix()
    }, [m, open, want])
    if (m) {
      const Comp = pick(m) as React.ElementType
      return <Comp {...props} defaultOpen={want && open === undefined ? true : defaultOpen} />
    }
    const request = () => {
      void loadRadix()
      if (!opens) return
      if (open === undefined) setWant(true)
      else onOpenChange?.(true)
    }
    return <Pending.Provider value={request}>{children}</Pending.Provider>
  }
  return Root
}

const compose =
  <E,>(theirs: ((e: E) => void) | undefined, ours: (e: E) => void) =>
  (e: E) => {
    theirs?.(e)
    if (!(e as { defaultPrevented?: boolean }).defaultPrevented) ours(e)
  }

/** Nút mở: chưa nạp thì vẽ như nút đang đóng; bấm (click) → yêu cầu mở; chuột lướt / focus → nạp sớm */
export function lazyTrigger<C extends React.ElementType>(pick: (m: Impl) => C, slot: string, haspopup?: 'menu' | 'dialog') {
  function Trigger(props: React.ComponentProps<C>) {
    const m = useRadix()
    const request = React.useContext(Pending)
    if (m) {
      const Comp = pick(m) as React.ElementType
      return <Comp {...props} />
    }
    const { asChild, children, onClick, onPointerEnter, onFocus, ...rest } = props as AnyProps & {
      asChild?: boolean
      onClick?: (e: React.MouseEvent) => void
      onPointerEnter?: (e: React.PointerEvent) => void
      onFocus?: (e: React.FocusEvent) => void
    }
    const own = {
      'data-slot': slot,
      'data-state': 'closed',
      ...(haspopup ? { 'aria-haspopup': haspopup, 'aria-expanded': false } : {}),
      ...rest,
      onClick: compose(onClick, () => request?.()),
      onPointerEnter: compose(onPointerEnter, () => void loadRadix()),
      onFocus: compose(onFocus, () => void loadRadix()),
    }
    if (asChild) return <Slot.Root {...own}>{children}</Slot.Root>
    return (
      <button type="button" {...own}>
        {children}
      </button>
    )
  }
  return Trigger
}

/** Công tắc nằm trong nội dung popover / hộp thoại (đã nạp Radix mới hiện được) — để thanh bên không kéo Switch vào gói chính */
export const SwitchInContent = lazyPart((m) => m.SW.Switch)

/** Phần chỉ hiện khi đang mở (nội dung, mục menu…): chưa nạp thì không vẽ gì */
export function lazyPart<C extends React.ElementType>(pick: (m: Impl) => C) {
  function Part(props: React.ComponentProps<C>) {
    const m = useRadix()
    if (!m) return null
    const Comp = pick(m) as React.ElementType
    return <Comp {...props} />
  }
  return Part
}
