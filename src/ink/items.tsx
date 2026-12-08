import { forwardRef, memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { db, type ImageItem, type SheetItem, type TextItem } from '@/db'
import { fetchRemoteFile } from '@/sync/engine'

/* Hộp chữ và ảnh trên trang sổ tay.
 * Nằm dưới lớp mực (viết đè lên được), không nhận sự kiện con trỏ —
 * mọi thao tác đi qua canvas của InkSurface để bút, chuột, ngón tay xử lý như nhau. */

export const TEXT_FONT = `"Be Vietnam Pro", ui-sans-serif, system-ui, sans-serif`
export const TEXT_LINE = 1.4
export const TEXT_PAD = 4

/* ---------- Ảnh: nạp URL từ kho cục bộ, thiếu thì tải từ máy chủ ---------- */

const urls = new Map<string, Promise<string | null>>()
export function fileUrl(fileId: string, ownerId?: string) {
  let p = urls.get(fileId)
  if (!p) {
    p = (async () => {
      const rec = await db.files.get(fileId).catch(() => undefined)
      const blob = rec?.blob ?? (await fetchRemoteFile(fileId, ownerId))
      return blob ? URL.createObjectURL(blob) : null
    })()
    p.then((u) => !u && urls.delete(fileId))
    urls.set(fileId, p)
  }
  return p
}

function useFileUrl(fileId: string, ownerId?: string) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    fileUrl(fileId, ownerId).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [fileId, ownerId])
  return url
}

/** Lưu ảnh vào kho: thu nhỏ ảnh quá lớn để tiết kiệm dung lượng đồng bộ miễn phí */
export async function storeImage(file: Blob, name = 'anh'): Promise<{ fileId: string; w: number; h: number }> {
  const bmp = await createImageBitmap(file)
  const MAX = 2000
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
  let blob: Blob = file
  const keep = scale === 1 && (file.type === 'image/jpeg' || file.type === 'image/png') && file.size < 1_500_000
  if (!keep) {
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    // PNG giữ nền trong suốt (ảnh chụp màn hình, logo); còn lại dùng JPEG cho nhẹ
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('ảnh'))), type, 0.86))
  }
  const fileId = nanoid(12)
  await db.files.put({ id: fileId, name, type: blob.type, size: blob.size, blob, createdAt: Date.now() })
  const out = { fileId, w: bmp.width, h: bmp.height }
  bmp.close()
  return out
}

/** Tạo đối tượng ảnh vừa khổ trang, căn giữa quanh điểm cho trước */
export function makeImageItem(img: { fileId: string; w: number; h: number }, pageW: number, pageH: number, cx: number, cy: number): ImageItem {
  const maxW = pageW * 0.62
  const maxH = pageH * 0.5
  const k = Math.min(1, maxW / img.w, maxH / img.h)
  const w = Math.round(img.w * k)
  const h = Math.round(img.h * k)
  return {
    id: nanoid(10),
    type: 'image',
    fileId: img.fileId,
    w,
    h,
    x: Math.round(Math.max(8, Math.min(pageW - w - 8, cx - w / 2))),
    y: Math.round(Math.max(8, Math.min(pageH - h - 8, cy - h / 2))),
  }
}

/* ---------- Hình học ---------- */

export function hitItem(items: SheetItem[] | undefined, x: number, y: number, pad = 0): SheetItem | null {
  if (!items) return null
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (x >= it.x - pad && x <= it.x + it.w + pad && y >= it.y - pad && y <= it.y + it.h + pad) return it
  }
  return null
}

export function itemsBounds(items: SheetItem[]): [number, number, number, number] | null {
  if (!items.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const it of items) {
    x0 = Math.min(x0, it.x)
    y0 = Math.min(y0, it.y)
    x1 = Math.max(x1, it.x + it.w)
    y1 = Math.max(y1, it.y + it.h)
  }
  return [x0, y0, x1, y1]
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** Dời / co giãn đối tượng quanh gốc (ox, oy) — cùng phép biến đổi với nét mực */
export function transformItem<T extends SheetItem>(it: T, ox: number, oy: number, dx: number, dy: number, k: number): T {
  const out = {
    ...it,
    x: r2(ox + (it.x - ox) * k + dx),
    y: r2(oy + (it.y - oy) * k + dy),
    w: r2(it.w * k),
    h: r2(it.h * k),
  }
  if (it.type === 'text') (out as TextItem).size = r2((it as TextItem).size * k)
  return out
}

/* ---------- Hiển thị ---------- */

const ImageView = memo(function ImageView({ item, ds, ownerId }: { item: ImageItem; ds: number; ownerId?: string }) {
  const url = useFileUrl(item.fileId, ownerId)
  return (
    <div
      data-item={item.id}
      className="ink-item"
      style={{ left: item.x * ds, top: item.y * ds, width: item.w * ds, height: item.h * ds }}
    >
      {url ? (
        <img src={url} alt="" draggable={false} decoding="async" className="size-full select-none object-fill" />
      ) : (
        <div className="size-full animate-pulse rounded-sm bg-muted" />
      )}
    </div>
  )
})

const TextView = memo(function TextView({ item, ds }: { item: TextItem; ds: number }) {
  return (
    <div
      data-item={item.id}
      className="ink-item ink-text"
      style={{
        left: item.x * ds,
        top: item.y * ds,
        width: item.w * ds,
        minHeight: item.h * ds,
        fontSize: item.size * ds,
        padding: TEXT_PAD * ds,
        color: item.color,
      }}
    >
      {item.text}
    </div>
  )
})

export const ItemsLayer = memo(
  forwardRef<HTMLDivElement, { items: SheetItem[]; ds: number; ownerId?: string; hiddenId?: string | null }>(function ItemsLayer(
    { items, ds, ownerId, hiddenId },
    ref,
  ) {
    return (
      <div ref={ref} className="ink-items" aria-hidden>
        {items.map((it) =>
          it.id === hiddenId ? null : it.type === 'image' ? (
            <ImageView key={it.id} item={it} ds={ds} ownerId={ownerId} />
          ) : (
            <TextView key={it.id} item={it} ds={ds} />
          ),
        )}
      </div>
    )
  }),
)

/* ---------- Ô soạn chữ ---------- */

export function TextEditor({
  item,
  ds,
  onInput,
  onDone,
}: {
  item: TextItem
  ds: number
  onInput: (text: string, h: number) => void
  onDone: () => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)

  const fit = () => {
    const el = ref.current
    if (!el) return 0
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
    return el.scrollHeight / ds
  }
  useLayoutEffect(() => {
    fit()
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  // Đổi màu/cỡ trên hộp bút làm mất tiêu điểm → trả lại cho ô soạn
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [item.color, item.size])

  return (
    <textarea
      ref={ref}
      value={item.text}
      placeholder="Nhập chữ…"
      aria-label="Nội dung hộp chữ"
      spellCheck={false}
      onChange={(e) => onInput(e.target.value, Math.max(fit(), item.size * TEXT_LINE + TEXT_PAD * 2))}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault()
          onDone()
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="ink-text ink-text-editor"
      style={{
        left: item.x * ds,
        top: item.y * ds,
        width: item.w * ds,
        fontSize: item.size * ds,
        padding: TEXT_PAD * ds,
        color: item.color,
      }}
    />
  )
}

/* ---------- Dàn chữ cho canvas (xuất PDF): bẻ dòng giống trình duyệt ---------- */

export function layoutText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/)
    let line = ''
    for (const w of words) {
      const next = line + w
      if (line && ctx.measureText(next.trimEnd()).width > maxW) {
        lines.push(line.trimEnd())
        line = w.trimStart()
        // Từ dài hơn cả dòng: cắt theo ký tự
        while (ctx.measureText(line).width > maxW && line.length > 1) {
          let i = line.length - 1
          while (i > 1 && ctx.measureText(line.slice(0, i)).width > maxW) i--
          lines.push(line.slice(0, i))
          line = line.slice(i)
        }
      } else line = next
    }
    lines.push(line)
  }
  return lines
}
