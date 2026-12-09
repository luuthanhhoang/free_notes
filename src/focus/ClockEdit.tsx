import { useState } from 'react'
import { cn } from '@/lib/utils'
import { fmtClock } from './FocusWidget'

/** Đọc “45” (phút), “1:30:00”, “90:00”, “1h30”, “1g30” → số phút; không hợp lệ → null */
export function parseMinutes(raw: string): number | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, '').replace(',', '.')
  if (!t) return null
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d+)[hg](\d{1,2})?p?$/))) return Number(m[1]) * 60 + Number(m[2] ?? 0)
  if ((m = t.match(/^(\d+):(\d{1,2}):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 60
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) + Number(m[2]) / 60
  if ((m = t.match(/^(\d+(?:\.\d+)?)p?$/))) return Number(m[1])
  return null
}

const MAX_MIN = 10 * 60

/** Đồng hồ bấm vào để gõ thời gian tuỳ ý (phút, hoặc mm:ss / h:mm:ss) */
export function ClockEdit({
  ms,
  editable,
  onCommit,
  className,
}: {
  ms: number
  editable: boolean
  onCommit: (minutes: number) => void
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)

  if (!editable) return <div className={className}>{fmtClock(ms)}</div>

  if (draft !== null) {
    const commit = () => {
      const n = parseMinutes(draft)
      if (n !== null && n > 0) onCommit(Math.min(MAX_MIN, n))
      setDraft(null)
    }
    return (
      <input
        autoFocus
        value={draft}
        inputMode="numeric"
        aria-label="Số phút (vd: 40, 1:30:00, 1h30)"
        placeholder="phút"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') setDraft(null)
        }}
        className={cn(className, 'w-[5.5ch] rounded-lg bg-muted/70 text-center outline-none ring-2 ring-ink/40')}
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => setDraft(String(Math.max(1, Math.round(ms / 60000))))}
      title="Bấm để đặt số phút"
      className={cn(className, 'rounded-lg px-1 transition-colors hover:bg-muted/70')}
    >
      {fmtClock(ms)}
    </button>
  )
}
