import { CloudRain, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AMBIENTS, playAmbient, stopAmbient } from './sounds'
import { getFocus, setPrefs, useFocus } from './store'

/** Nút chọn âm thanh nền (tự tổng hợp, không cần mạng) */
export function AmbientPicker({ className }: { className?: string }) {
  const { prefs } = useFocus()
  const on = prefs.ambient !== 'off'
  const name = AMBIENTS.find((a) => a.id === prefs.ambient)?.name
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className={className} aria-label={on ? `Âm thanh nền: ${name}` : 'Âm thanh nền'} title={on ? `Âm thanh nền: ${name}` : 'Âm thanh nền'}>
          {on ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <div className="flex items-center gap-2 text-sm font-medium">
          <CloudRain className="size-4 text-ink" /> Âm thanh nền
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">Phát khi cây đang lớn, tự tắt khi nghỉ hoặc tạm dừng.</p>
        <div className="mt-3 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Âm thanh nền">
          {AMBIENTS.map((a) => (
            <button
              key={a.id}
              role="radio"
              aria-checked={prefs.ambient === a.id}
              onClick={() => {
                setPrefs({ ambient: a.id })
                // Chưa tập trung → nghe thử 4 giây
                const f = getFocus()
                if (a.id !== 'off' && !(f.phase === 'focus' && !f.pausedAt)) {
                  playAmbient(a.id)
                  window.setTimeout(() => {
                    const g = getFocus()
                    if (!(g.phase === 'focus' && !g.pausedAt)) stopAmbient()
                  }, 4000)
                }
              }}
              className={cn(
                'rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors',
                prefs.ambient === a.id ? 'border-ink/50 bg-ink-soft font-medium text-ink' : 'border-transparent bg-muted/60 hover:bg-muted',
              )}
            >
              {a.name}
            </button>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          Âm lượng
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={prefs.volume}
            onChange={(e) => setPrefs({ volume: Number(e.target.value) })}
            className="h-1 flex-1 accent-[var(--ink)]"
            aria-label="Âm lượng âm thanh nền"
          />
        </label>
      </PopoverContent>
    </Popover>
  )
}
