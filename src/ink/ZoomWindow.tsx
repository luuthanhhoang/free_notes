import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CornerDownLeft, Minus, Plus, X } from 'lucide-react'
import type { Sheet, SheetItem, Stroke } from '../db'
import { InkSurface, type InkSettings } from './InkSurface'
import { LINE_GAP } from './paper'
import type { InkPaper } from './model'

/* Khung phóng to để viết: một dải ở cuối màn hình phóng to một vùng nhỏ của trang.
 * Viết trong dải → nét nằm đúng chỗ trên trang; viết gần mép phải thì vùng tự dời sang,
 * hết dòng thì xuống dòng — viết chữ nhỏ, công thức mà tay vẫn thoải mái. */

export interface ZoomRegion {
  sheetId: string
  /** góc trên-trái và bề rộng vùng phóng (đơn vị logic của trang) */
  x: number
  y: number
  w: number
}

const PANEL_H = 188

export function zoomRegionHeight(r: ZoomRegion, panelW: number) {
  return (r.w * PANEL_H) / Math.max(1, panelW)
}

export function ZoomWindow({
  sheet,
  paper,
  region,
  onRegion,
  onChange,
  settings,
  onPenDetected,
  onClose,
  surfaceStyle,
  surfaceClass,
}: {
  sheet: Sheet
  paper?: InkPaper
  region: ZoomRegion
  onRegion: (r: ZoomRegion) => void
  onChange: (s: Stroke[], items?: SheetItem[]) => void
  settings: InkSettings
  onPenDetected?: () => void
  onClose: () => void
  surfaceStyle?: React.CSSProperties
  surfaceClass?: string
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [panelW, setPanelW] = useState(700)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setPanelW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = panelW / region.w
  const regionH = zoomRegionHeight(region, panelW)
  const margin = paper === 'lined' || paper === 'oly' ? 96 : 24
  const lineStep = LINE_GAP * Math.max(1, Math.round((regionH * 0.62) / LINE_GAP))
  const regionRef = useRef(region)
  regionRef.current = region

  const clamp = (r: ZoomRegion): ZoomRegion => ({
    ...r,
    w: Math.max(120, Math.min(sheet.width, r.w)),
    x: Math.max(0, Math.min(sheet.width - r.w, r.x)),
    y: Math.max(0, Math.min(sheet.height - zoomRegionHeight(r, panelW), r.y)),
  })
  const move = (dx: number, dy = 0) => onRegion(clamp({ ...regionRef.current, x: regionRef.current.x + dx, y: regionRef.current.y + dy }))
  const newline = () => onRegion(clamp({ ...regionRef.current, x: margin, y: regionRef.current.y + lineStep }))
  const zoomBy = (f: number) => {
    const r = regionRef.current
    const w = r.w * f
    onRegion(clamp({ ...r, w, x: r.x + (r.w - w) / 2 }))
  }

  // Viết gần mép phải → dời vùng sang phải; hết khổ giấy → xuống dòng
  const onStrokeCommitted = (s: Stroke) => {
    const r = regionRef.current
    let maxX = -Infinity
    for (const p of s.points) maxX = Math.max(maxX, p[0])
    if (maxX < r.x + r.w * 0.72) return
    if (r.x + r.w >= sheet.width - 4) newline()
    else move(r.w * 0.5)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest?.('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        newline()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const btn = 'grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:scale-95'

  return (
    <div className="pointer-events-auto w-full max-w-[62rem] overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-dock backdrop-blur-xl animate-in fade-in slide-in-from-bottom-2 duration-200" role="region" aria-label="Khung phóng to để viết">
      <div className="flex h-9 items-center gap-0.5 border-b border-border/60 px-1.5">
        <span className="px-1.5 text-xs text-muted-foreground">Khung phóng to · {Math.round((sheet.width / region.w) * 100)}%</span>
        <div className="ml-auto flex items-center gap-0.5">
          <button className={btn} onClick={() => move(-region.w * 0.5)} aria-label="Dời sang trái" title="Dời sang trái">
            <ChevronLeft size={17} />
          </button>
          <button className={btn} onClick={() => move(region.w * 0.5)} aria-label="Dời sang phải" title="Dời sang phải">
            <ChevronRight size={17} />
          </button>
          <button className={btn} onClick={newline} aria-label="Xuống dòng" title="Xuống dòng (Enter)">
            <CornerDownLeft size={16} />
          </button>
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          <button className={btn} onClick={() => zoomBy(1.25)} aria-label="Thu nhỏ khung" title="Thu nhỏ">
            <Minus size={16} />
          </button>
          <button className={btn} onClick={() => zoomBy(0.8)} aria-label="Phóng to khung" title="Phóng to">
            <Plus size={16} />
          </button>
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          <button className={btn} onClick={onClose} aria-label="Đóng khung phóng to" title="Đóng">
            <X size={16} />
          </button>
        </div>
      </div>
      <div ref={boxRef} className={`relative overflow-hidden ${surfaceClass ?? ''}`} style={{ height: PANEL_H, ...surfaceStyle }}>
        <div className="absolute top-0 left-0 will-change-transform" style={{ transform: `translate(${-region.x * scale}px, ${-region.y * scale}px)` }}>
          <InkSurface
            width={sheet.width}
            height={sheet.height}
            displayWidth={sheet.width * scale}
            strokes={sheet.strokes}
            items={sheet.items}
            tapes={sheet.tapes}
            onChange={onChange}
            settings={settings}
            paper={paper}
            onPenDetected={onPenDetected}
            onStrokeCommitted={onStrokeCommitted}
            maxPixels={7_000_000}
          />
        </div>
        {/* vạch báo vùng sắp tự dời */}
        <div aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ink/30" style={{ left: '72%' }} />
      </div>
    </div>
  )
}
