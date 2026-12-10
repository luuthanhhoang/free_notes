import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { notifyCardsChanged } from '@/lib/flashcards'
import { Session } from '@/review/Session'
import { flush } from '@/review/store'

/** Ôn nhanh trong hộp thoại (khu Tập trung, bảng Hôm nay) — cùng phiên ôn với trang /review */
export default function Review({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const close = (o: boolean) => {
    if (!o) void flush().then(notifyCardsChanged)
    onOpenChange(o)
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent showCloseButton={false} className="flex h-[min(46rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogTitle className="sr-only">Ôn tập</DialogTitle>
        <DialogDescription className="sr-only">Ôn các thẻ ghi nhớ đến hạn</DialogDescription>
        {open && <Session deck="all" onExit={() => close(false)} />}
      </DialogContent>
    </Dialog>
  )
}
