import { useMemo, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ACTIONS, MAX_URL, PROVIDERS, buildPrompt, chatUrl, savedProvider, sendToChat, suggestAction, type AskAction, type Provider } from './prompts'
import type { AskOpen } from './open'
import { isTouch } from '@/pwa/env'

const GROUPS: { id: 'learn' | 'english'; label: string }[] = [
  { id: 'learn', label: 'Học' },
  { id: 'english', label: 'Tiếng Anh' },
]

/** Cách dán trên máy này: điện thoại/máy tính bảng không có phím tắt */
const pasteHint = () => (isTouch() ? 'nhấn giữ ô chat → Dán' : `${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}+V`)

export function AskDialog({ text, title, task: task0, action: action0, source, onClosed }: AskOpen & { onClosed: () => void }) {
  const [open, setOpen] = useState(true)
  const [provider, setProvider] = useState<Provider>(savedProvider)
  const [action, setAction] = useState<AskAction>(() => action0 ?? suggestAction(text))
  const [custom, setCustom] = useState('')
  const [task, setTask] = useState(task0 ?? '')
  // người dùng sửa thẳng lời nhắc → giữ bản sửa cho tới khi đổi hành động
  const [edited, setEdited] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const built = useMemo(() => buildPrompt(action, { text, title, custom, task }), [action, text, title, custom, task])
  const prompt = edited ?? built
  const long = chatUrl(provider, prompt).viaClipboard
  const needsCustom = action === 'custom' && !custom.trim() && edited == null
  const words = text.trim().split(/\s+/).filter(Boolean).length

  const close = (o: boolean) => {
    setOpen(o)
    if (!o) onClosed()
  }
  const pick = (a: AskAction) => {
    setAction(a)
    setEdited(null)
  }

  const send = () => {
    const r = sendToChat(provider, prompt)
    void r.copied.then((ok) => {
      const name = PROVIDERS[provider].name
      if (r.viaClipboard) toast(ok ? `Lời nhắc dài nên Mực đã chép sẵn — dán vào ô chat của ${name} (${pasteHint()}).` : `Lời nhắc quá dài để gửi qua đường dẫn. Hãy chép rồi dán vào ${name}.`)
      else toast(ok ? `Đã mở ${name}. Lời nhắc cũng đã được chép, phòng khi ô chat trống.` : `Đã mở ${name}.`)
    })
    close(false)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      toast('Trình duyệt không cho chép. Hãy bôi đen lời nhắc rồi chép tay.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[min(44rem,92dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <div className="border-b px-5 pt-5 pb-4">
          <DialogTitle className="font-heading text-lg font-semibold">Hỏi ChatGPT hoặc Claude</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            Miễn phí, không cần khoá API: Mực soạn lời nhắc rồi mở trang chat trong tab mới. {source ? `${source} · ` : ''}
            {words} từ.
          </DialogDescription>
        </div>

        <div className="thin-scroll grid min-h-0 flex-1 gap-5 overflow-y-auto px-5 py-4 sm:grid-cols-[13rem_1fr]">
          <div role="radiogroup" aria-label="Hành động" className="space-y-3">
            {GROUPS.map((g) => (
              <div key={g.id}>
                <p className="mb-1 px-2 text-xs font-medium text-muted-foreground">{g.label}</p>
                {ACTIONS.filter((a) => a.group === g.id).map((a) => (
                  <button
                    key={a.id}
                    role="radio"
                    aria-checked={action === a.id}
                    onClick={() => pick(a.id)}
                    className={cn(
                      'flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent',
                      action === a.id && 'bg-accent',
                    )}
                  >
                    <span className={cn('text-sm', action === a.id && 'font-medium text-foreground')}>{a.label}</span>
                    <span className="text-xs text-muted-foreground">{a.hint}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            {(action === 'ielts' || action === 'speaking') && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Đề bài (không bắt buộc)</span>
                <Textarea
                  value={task}
                  onChange={(e) => {
                    setTask(e.target.value)
                    setEdited(null)
                  }}
                  rows={2}
                  placeholder={action === 'ielts' ? 'Dán đề Task 1 / Task 2 để chấm sát hơn' : 'Câu hỏi bạn đã trả lời'}
                  className="max-h-28"
                />
              </label>
            )}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">{action === 'custom' ? 'Yêu cầu của bạn' : 'Yêu cầu thêm (không bắt buộc)'}</span>
              <Textarea
                autoFocus={action === 'custom'}
                value={custom}
                onChange={(e) => {
                  setCustom(e.target.value)
                  setEdited(null)
                }}
                rows={2}
                placeholder={action === 'custom' ? 'Ví dụ: So sánh hai khái niệm này bằng một bảng' : 'Ví dụ: trả lời ngắn gọn, dùng ví dụ về kinh tế'}
                className="max-h-28"
              />
            </label>
            <label className="flex min-h-0 flex-1 flex-col">
              <span className="mb-1 flex items-center justify-between text-xs font-medium text-muted-foreground">
                Lời nhắc sẽ gửi
                {edited != null && (
                  <button className="font-normal underline-offset-2 hover:underline" onClick={() => setEdited(null)}>
                    Dựng lại
                  </button>
                )}
              </span>
              <Textarea
                value={prompt}
                onChange={(e) => setEdited(e.target.value)}
                className="thin-scroll min-h-40 flex-1 resize-none font-mono text-xs leading-relaxed [field-sizing:fixed]"
                aria-label="Lời nhắc"
              />
              {long && (
                <span className="mt-1.5 text-xs text-muted-foreground">
                  Lời nhắc dài hơn {MAX_URL.toLocaleString('vi-VN')} ký tự sau khi mã hoá: Mực mở chat trống và chép sẵn lời nhắc để bạn dán vào.
                </span>
              )}
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-5 py-3">
          <div role="radiogroup" aria-label="Dịch vụ" className="inline-flex rounded-lg border bg-background p-0.5">
            {(Object.keys(PROVIDERS) as Provider[]).map((p) => (
              <button
                key={p}
                role="radio"
                aria-checked={provider === p}
                onClick={() => setProvider(p)}
                className={cn(
                  'h-7 rounded-md px-3 text-sm transition-colors',
                  provider === p ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {PROVIDERS[p].name}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? 'Đã chép' : 'Chép lời nhắc'}
            </Button>
            <Button onClick={send} disabled={needsCustom}>
              <ExternalLink /> Mở {PROVIDERS[provider].name}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
