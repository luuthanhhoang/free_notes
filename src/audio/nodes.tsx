import { useEffect, useRef } from 'react'
import { Extension, Node, mergeAttributes, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps, type JSONContent } from '@tiptap/react'
import { ArrowUpRight, Flag, GripVertical, Mic, Pause, Play, Square, Trash2 } from 'lucide-react'
import { db } from '@/db'
import { navigate, pageTitle } from '@/lib/app'
import { cn } from '@/lib/utils'
import { defaultTitle, fmtTenths, fmtTime } from './logic'
import { useMemoRec } from './memos'
import { playMemo, togglePlay, usePlayer } from './player'
import { clearDocSink, markMemo, recElapsed, setDocSink, startMemo, stopMemo, useRec } from './store'
import { Wave } from './Wave'
import './audio.css'

/* Ghi âm trong trang văn bản: khối bản ghi (nghe ngay trong ghi chú) và mốc thời gian nằm giữa dòng chữ
 * — bấm mốc là phát đúng đoạn đang nói lúc ghi chú đó được viết (giống Notability). */

const pageIdFromUrl = () => location.pathname.match(/^\/p\/([\w-]+)/)?.[1] ?? ''

/* ---------- Khối bản ghi ---------- */

function LiveClock() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const t = window.setInterval(() => ref.current && (ref.current.textContent = fmtTenths(recElapsed())), 100)
    return () => clearInterval(t)
  }, [])
  return <span ref={ref} className="font-mono text-sm tabular-nums" />
}

function AudioBlockView({ node, editor, selected, deleteNode }: NodeViewProps) {
  const memoId = node.attrs.memoId as string
  const memo = useMemoRec(memoId)
  const rec = useRec()
  const p = usePlayer()
  const recording = rec.memoId === memoId && rec.status !== 'idle'
  const active = !!memo && p.memoId === memo.id
  const editable = editor.isEditable

  if (!editable) {
    return (
      <NodeViewWrapper className="my-3" data-audio-block="">
        <div className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm text-muted-foreground">
          <Mic className="size-4" /> Bản ghi âm — chỉ nghe được trong Mực của người viết
        </div>
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper className="group/audio my-3" data-audio-block="" contentEditable={false}>
      <div className={cn('flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 shadow-card transition-shadow', selected && 'ring-2 ring-ring/60')}>
        {recording ? (
          <>
            <span className={cn('ml-1 size-2.5 shrink-0 rounded-full bg-red-500', rec.status === 'recording' && 'animate-pulse')} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{rec.status === 'saving' ? 'Đang lưu…' : rec.status === 'paused' ? 'Đã tạm dừng' : 'Đang ghi âm'}</p>
              <p className="text-xs text-muted-foreground">Bấm cờ để chèn mốc thời gian vào chỗ con trỏ</p>
            </div>
            <LiveClock />
            <button
              onClick={() => markMemo()}
              className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="Đánh dấu mốc"
              title="Đánh dấu mốc"
            >
              <Flag className="size-4" />
            </button>
            <button onClick={stopMemo} className="grid size-8 place-items-center rounded-full border-2 border-foreground/15" aria-label="Dừng ghi">
              <Square className="size-3 fill-red-500 text-red-500" />
            </button>
          </>
        ) : memo ? (
          <>
            <button
              onClick={() => (active ? togglePlay() : playMemo(memo))}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95"
              aria-label={active && p.playing ? 'Tạm dừng' : `Phát ${memo.title}`}
            >
              {active && p.playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">{memo.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {fmtTime(memo.trim ? memo.trim.end - memo.trim.start : memo.duration)}
                </span>
              </div>
              <Wave
                wave={active && p.wave ? p.wave : memo.wave}
                dur={active ? p.dur : memo.duration}
                active={active}
                playing={active && p.playing}
                range={{ a: memo.trim?.start ?? 0, b: memo.trim?.end ?? memo.duration }}
                marks={memo.marks}
                onSeek={(ms) => playMemo(memo, ms)}
                height={28}
                className="mt-1"
              />
            </div>
            <button
              onClick={() => navigate(`/recordings?m=${memo.id}`)}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground opacity-0 transition-opacity group-hover/audio:opacity-100 hover:bg-accent hover:text-foreground [@media(hover:none)]:opacity-100"
              aria-label="Mở trong Ghi âm"
              title="Mở trong Ghi âm (tốc độ, lặp đoạn, cắt…)"
            >
              <ArrowUpRight className="size-4" />
            </button>
          </>
        ) : memo === null ? (
          <>
            <Mic className="ml-1 size-4 text-muted-foreground" />
            <span className="flex-1 text-sm text-muted-foreground">Chưa có bản ghi ở đây (chưa ghi, đã xoá hoặc chưa đồng bộ về máy này).</span>
            {rec.status === 'idle' && (
              <button
                onClick={async () => {
                  const pageId = pageIdFromUrl()
                  const meta = pageId ? await db.pages.get(pageId) : undefined
                  startMemo({ memoId, pageId, title: defaultTitle(Date.now(), meta?.title ? pageTitle(meta) : undefined) })
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-accent"
              >
                <span className="size-2 rounded-full bg-red-500" /> Ghi âm
              </button>
            )}
          </>
        ) : (
          <span className="h-9" />
        )}
        <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/audio:opacity-100 [@media(hover:none)]:opacity-100">
          <span data-drag-handle draggable className="grid size-7 cursor-grab place-items-center rounded-md text-muted-foreground" title="Kéo để di chuyển">
            <GripVertical className="size-3.5" />
          </span>
          {!recording && (
            <button onClick={deleteNode} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:text-destructive" aria-label="Bỏ khối khỏi trang" title="Bỏ khối khỏi trang (bản ghi vẫn còn trong Ghi âm)">
              <Trash2 className="size-3.5" />
            </button>
          )}
        </span>
      </div>
    </NodeViewWrapper>
  )
}

export const AudioBlock = Node.create({
  name: 'audioBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      memoId: { default: null, parseHTML: (el) => el.getAttribute('data-memo-id'), renderHTML: (a) => ({ 'data-memo-id': a.memoId }) },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-audio-block]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-audio-block': '' })]
  },
  renderText() {
    return '[Bản ghi âm]'
  },
  renderMarkdown() {
    return '*(Bản ghi âm — nghe trong Mực)*'
  },
  addNodeView() {
    return ReactNodeViewRenderer(AudioBlockView, {
      stopEvent: ({ event }) => !(event.target as HTMLElement).closest?.('[data-drag-handle]'),
    })
  },
})

/* ---------- Mốc thời gian trong dòng ---------- */

function StampView({ node }: NodeViewProps) {
  const memoId = node.attrs.memoId as string
  const ms = Number(node.attrs.ms) || 0
  const p = usePlayer()
  const rec = useRec()
  const pending = rec.memoId === memoId && rec.status !== 'idle'
  const here = p.memoId === memoId && p.playing
  return (
    <NodeViewWrapper
      as="span"
      className={cn('audio-stamp', here && 'is-playing', pending && 'is-pending')}
      contentEditable={false}
      role="button"
      tabIndex={0}
      title={pending ? 'Đang ghi — nghe được sau khi dừng' : `Phát từ ${fmtTime(ms)}`}
      onClick={(e: React.MouseEvent) => {
        e.preventDefault()
        if (!pending) playMemo(memoId, Math.max(0, ms - 1500))
      }}
      onKeyDown={(e: React.KeyboardEvent) => e.key === 'Enter' && !pending && playMemo(memoId, Math.max(0, ms - 1500))}
    >
      <Play className="size-2.5 fill-current" />
      {fmtTime(ms)}
    </NodeViewWrapper>
  )
}

export const AudioStamp = Node.create({
  name: 'audioStamp',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      memoId: { default: null, parseHTML: (el) => el.getAttribute('data-memo-id'), renderHTML: (a) => ({ 'data-memo-id': a.memoId }) },
      ms: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-ms')) || 0, renderHTML: (a) => ({ 'data-ms': a.ms }) },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-audio-stamp]' }]
  },
  renderHTML({ HTMLAttributes, node }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-audio-stamp': '' }), `▶ ${fmtTime(node.attrs.ms)}`]
  },
  renderText({ node }) {
    return `[${fmtTime(node.attrs.ms)}]`
  },
  renderMarkdown(node: JSONContent) {
    return `[${fmtTime(Number(node.attrs?.ms) || 0)}]`
  },
  addNodeView() {
    return ReactNodeViewRenderer(StampView, { as: 'span' })
  },
})

/* ---------- Nối trang văn bản đang mở với thanh ghi âm (chèn mốc / khối) ---------- */

export const AudioBridge = Extension.create({
  name: 'audioBridge',
  onCreate() {
    register(this.editor)
  },
  onFocus() {
    register(this.editor)
  },
  onDestroy() {
    const id = (this.editor.storage as unknown as Record<string, { pageId?: string }>).audioBridge?.pageId
    if (id) clearDocSink(id)
  },
  addStorage() {
    return { pageId: '' }
  },
})

type Ed = NodeViewProps['editor']
function register(editor: Ed) {
  if (!editor.isEditable) return
  const pageId = pageIdFromUrl()
  if (!pageId) return
  ;(editor.storage as unknown as Record<string, { pageId?: string }>).audioBridge.pageId = pageId
  setDocSink({
    pageId,
    alive: () => !editor.isDestroyed,
    stamp: (memoId, ms) => editor.chain().insertContent([{ type: 'audioStamp', attrs: { memoId, ms: Math.round(ms) } }, { type: 'text', text: ' ' }]).run(),
    block: (memoId) => insertAudioBlock(editor, memoId),
  })
}

/** Chèn khối bản ghi ở chỗ con trỏ (dòng trống thì thay luôn dòng đó) */
export function insertAudioBlock(editor: Ed, memoId: string) {
  const { $from } = editor.state.selection
  const empty = $from.parent.isTextblock && $from.parent.content.size === 0 && $from.depth >= 1
  if (empty) return editor.chain().insertContentAt({ from: $from.before(), to: $from.after() }, [{ type: 'audioBlock', attrs: { memoId } }, { type: 'paragraph' }]).run()
  const at = $from.depth >= 1 ? $from.after(1) : editor.state.doc.content.size
  return editor.chain().insertContentAt(at, [{ type: 'audioBlock', attrs: { memoId } }, { type: 'paragraph' }]).run()
}
