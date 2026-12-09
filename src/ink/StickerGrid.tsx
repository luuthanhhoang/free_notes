import { memo } from 'react'
import { X } from 'lucide-react'
import { HIGHLIGHT_ALPHA, shapeWidth, strokeSvg } from './render'
import { removeSticker, restoreSticker, useStickers, type StickerData } from './stickers'
import { toast } from '@/lib/app'

/** Ô xem trước nhãn dán: nét vẽ bằng SVG, vừa khít ô */
const Preview = memo(function Preview({ st }: { st: StickerData }) {
  const pad = 6
  return (
    <svg viewBox={`${-pad} ${-pad} ${st.w + pad * 2} ${st.h + pad * 2}`} className="size-full" aria-hidden>
      {st.items.map((it) =>
        it.type === 'text' ? (
          <text key={it.id} x={it.x} y={it.y + it.size} fontSize={it.size} fill={it.color}>
            {it.text.slice(0, 30)}
          </text>
        ) : (
          <rect key={it.id} x={it.x} y={it.y} width={it.w} height={it.h} rx={4} fill="var(--muted)" />
        ),
      )}
      {st.strokes.map((s) =>
        s.shape ? (
          <path key={s.id} d={strokeSvg(s)} fill="none" stroke={s.color} strokeWidth={shapeWidth(s)} strokeLinecap="round" strokeLinejoin="round" opacity={s.tool === 'highlighter' ? HIGHLIGHT_ALPHA : 1} />
        ) : (
          <path key={s.id} d={strokeSvg(s)} fill={s.color} opacity={s.tool === 'highlighter' ? HIGHLIGHT_ALPHA : 1} />
        ),
      )}
    </svg>
  )
})

export function StickerGrid({ onInsert }: { onInsert: (st: StickerData) => void }) {
  const list = useStickers()
  if (!list.length)
    return <p className="px-2 pb-2 text-xs leading-snug text-muted-foreground">Khoanh vùng bằng lasso rồi chạm nút nhãn dán trên thanh vùng chọn để lưu lại dùng sau.</p>
  return (
    <div className="thin-scroll grid max-h-52 grid-cols-4 gap-1 overflow-y-auto px-1 pb-1">
      {list.map((st) => (
        <div key={st.id} className="group/st relative">
          <button onClick={() => onInsert(st)} className="grid aspect-square w-full place-items-center rounded-lg border bg-paper p-1 transition-colors hover:border-ink/40" aria-label="Chèn nhãn dán">
            <Preview st={st} />
          </button>
          <button
            onClick={() => {
              removeSticker(st.id)
              toast('Đã xoá nhãn dán.', { label: 'Hoàn tác', run: () => restoreSticker(st) })
            }}
            className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground opacity-0 shadow-sm transition-opacity group-hover/st:opacity-100 hover:text-destructive [@media(hover:none)]:opacity-100"
            aria-label="Xoá nhãn dán"
          >
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  )
}
