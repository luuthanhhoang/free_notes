import { useEffect, useState, useSyncExternalStore } from 'react'
import { AlertTriangle, Copy, Trash2 } from 'lucide-react'
import { clearLog, formatLog, onLogChange, readLog, type LogEntry, type LogKind } from '@/lib/errorLog'
import { GAPS, useServerGaps } from '@/sync/serverHealth'
import { relativeTime, toast } from '@/lib/app'
import { Button } from '@/components/ui/button'

/* Cài đặt → Đồng bộ & dữ liệu: cảnh báo máy chủ thiếu migration, và Nhật ký lỗi (xem / sao chép / xoá).
 * Tách riêng khỏi Settings.tsx để phần đó chỉ cần chèn hai thẻ. */

/** Máy chủ thiếu migration → tính năng nào không chạy, chạy tệp nào */
export function ServerGapsNotice() {
  const gaps = useServerGaps()
  if (!gaps.length) return null
  return (
    <div role="status" className="mt-3 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4 shrink-0 text-muted-foreground" /> Máy chủ đồng bộ còn thiếu bước cài đặt
      </p>
      <ul className="mt-1.5 space-y-1.5 pl-6 text-muted-foreground">
        {gaps.map((id) => (
          <li key={id}>
            Máy chủ chưa chạy migration <code className="rounded bg-background px-1 py-px font-mono text-[12px] text-foreground">{GAPS[id].file}</code> — {GAPS[id].feature} sẽ
            không hoạt động.
          </li>
        ))}
      </ul>
      <p className="mt-2 pl-6 text-xs text-muted-foreground">Chạy các tệp trong thư mục supabase/migrations trên Supabase (SQL Editor). Ghi chú vẫn lưu an toàn trên máy này.</p>
    </div>
  )
}

const KIND_LABEL: Record<LogKind, string> = {
  error: 'Lỗi',
  rejection: 'Lỗi',
  repair: 'Đã sửa',
  import: 'Nhập',
  sync: 'Đồng bộ',
}

function useLog(): LogEntry[] {
  return useSyncExternalStore(onLogChange, readLog)
}

/** Nhật ký lỗi trong app: không gửi đi đâu, chỉ nằm trên trình duyệt này */
export function ErrorLogSection() {
  const log = useLog()
  const [, tick] = useState(0)
  // thời gian tương đối tự cập nhật
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const list = [...log].reverse()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatLog(log))
      toast('Đã sao chép nhật ký lỗi.')
    } catch {
      toast('Trình duyệt không cho sao chép. Hãy chọn và chép thủ công.')
    }
  }

  return (
    <section className="border-b py-5 first:pt-0 last:border-b-0" aria-labelledby="error-log-title">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 id="error-log-title" className="text-sm font-semibold">
            Nhật ký lỗi
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Lỗi của app và những lần Mực phải sửa nội dung cho hợp lệ. Chỉ lưu trên trình duyệt này, không chứa chữ bạn viết — sao chép để gửi kèm khi báo lỗi.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={copy} disabled={!log.length}>
            <Copy /> Sao chép
          </Button>
          <Button variant="outline" size="sm" onClick={clearLog} disabled={!log.length}>
            <Trash2 /> Xoá
          </Button>
        </div>
      </div>
      <div className="mt-3">
        {list.length ? (
          <ol className="thin-scroll max-h-64 divide-y overflow-y-auto rounded-lg border text-[13px]" aria-label={`${list.length} mục nhật ký`}>
            {list.map((e, i) => (
              <li key={`${e.t}-${i}`} className="px-3 py-2">
                <div className="flex items-baseline gap-2">
                  <span className="shrink-0 rounded bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground">{KIND_LABEL[e.kind] ?? e.kind}</span>
                  <span className="min-w-0 flex-1 break-words">{e.msg}</span>
                  <time className="shrink-0 text-xs text-muted-foreground tabular-nums" dateTime={new Date(e.t).toISOString()} title={new Date(e.t).toLocaleString('vi-VN')}>
                    {relativeTime(e.t)}
                  </time>
                </div>
                {e.detail && <p className="mt-1 font-mono text-[11px] break-words whitespace-pre-wrap text-muted-foreground">{e.detail}</p>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">Chưa có lỗi nào được ghi lại.</p>
        )}
      </div>
    </section>
  )
}
