import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import ImportPanel from './ImportPanel'

export function ImportDialog({ onClosed }: { onClosed: () => void }) {
  const [open, setOpen] = useState(true)
  const close = (o: boolean) => {
    setOpen(o)
    if (!o) onClosed()
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="thin-scroll max-h-[min(44rem,92dvh)] overflow-y-auto p-5 sm:max-w-xl">
        <div>
          <DialogTitle className="font-heading text-lg font-semibold">Nhập từ app khác</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">Anki, Notion, Markdown hoặc Obsidian thành trang của Mực.</DialogDescription>
        </div>
        <ImportPanel onFinish={() => close(false)} />
      </DialogContent>
    </Dialog>
  )
}
