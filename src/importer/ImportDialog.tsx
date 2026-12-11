import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import ImportPanel, { type ImportTarget } from './ImportPanel'

export function ImportDialog({ onClosed, target }: { onClosed: () => void; target?: ImportTarget & { title?: string } }) {
  const [open, setOpen] = useState(true)
  const close = (o: boolean) => {
    setOpen(o)
    if (!o) onClosed()
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="thin-scroll max-h-[min(44rem,92dvh)] overflow-y-auto p-5 sm:max-w-xl">
        <div>
          <DialogTitle className="font-heading text-lg font-semibold">{target?.title ? `Nhập vào “${target.title}”` : 'Nhập từ app khác'}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            {target?.title ? 'Bộ thẻ được tạo ngay trong thư mục này, lịch ôn giữ nguyên.' : 'Anki, Notion, Markdown hoặc Obsidian thành trang của Mực.'}
          </DialogDescription>
        </div>
        <ImportPanel onFinish={() => close(false)} {...target} />
      </DialogContent>
    </Dialog>
  )
}
