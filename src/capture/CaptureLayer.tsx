import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Camera, CheckCircle2, ClipboardPaste, Image as ImageIcon, Inbox, Link2, Loader2, Mic, NotebookPen, Plus, StickyNote, X, Zap } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db'
import { goTasks, isMac, readLocal, toast, useRoute, writeLocal } from '@/lib/app'
import { dayPhrase } from '@/lib/planner'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/ui/kbd'
import { useFocus } from '@/focus/store'
import { consumeLaunch, consumeShare } from '@/pwa/launch'
import { onMemoSaved, startMemo, useRec } from '@/audio/store'
import { classifyLine, captureTitle, hostOf, type Capture } from './logic'
import { addImage, captureFromMemo, dropCapture, reconcileVoice, retryPendingOcr, saveLine, VOICE_TAG } from './store'
import { importShares } from './share'

/* Ghi nhanh: một lối vào duy nhất (nút nổi trên điện thoại, ⌥N / Alt+N trên máy tính, lối tắt trên icon app,
 * mục "Ghi nhanh" trong Tạo mới) → thanh nhập luôn sẵn trong DOM để mở tức thì và bật bàn phím ngay trong cú chạm.
 * Mọi thứ lưu thẳng vào IndexedDB lúc bấm; chữ đang gõ dở giữ trong localStorage. */

export const OPEN_EVENT = 'muc:capture'
const DRAFT = 'fn:capture-draft'
const FAB_ROUTES = new Set(['home', 'tasks', 'calendar', 'subject'])

/** Đã nhận chia sẻ / dọn việc dở lúc khởi động (StrictMode chạy effect hai lần) */
let booted = false
/** Bản ghi đang ghi từ thanh Ghi nhanh */
const voiceIds = new Set<string>()
onMemoSaved((m, memoId) => {
  if (!m || !voiceIds.delete(memoId)) return
  void captureFromMemo(memoId, m.title, m.createdAt).then(() =>
    toast('Đã lưu ghi âm vào Hộp thư.', { label: 'Mở Hộp thư', run: () => goTasks('inbox') }),
  )
})

function useMobile() {
  const q = '(max-width: 767px)'
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

/** Phần màn hình bị bàn phím ảo che (iOS không thu nhỏ khung bố cục khi bàn phím hiện) */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return setInset(0)
    const on = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    on()
    vv.addEventListener('resize', on)
    vv.addEventListener('scroll', on)
    return () => {
      vv.removeEventListener('resize', on)
      vv.removeEventListener('scroll', on)
    }
  }, [active])
  return inset
}

type Recent = { id: string; kind: 'task' | 'capture'; title: string; hint: string }

export default function CaptureLayer() {
  const route = useRoute()
  const mobile = useMobile()
  const rec = useRec()
  const focus = useFocus()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(() => readLocal(DRAFT, { v: '' }).v)
  const [force, setForce] = useState<'task' | 'note' | undefined>()
  const [recent, setRecent] = useState<Recent[]>([])
  const [busy, setBusy] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const inset = useKeyboardInset(open && mobile)
  const inboxCount = useLiveQuery(async () => (await db.items.where('kind').equals('capture').toArray()).filter((r) => !r.deleted).length, [])

  /** Mở và đặt con trỏ — gọi đồng bộ trong cú chạm để iOS bật bàn phím */
  const show = useCallback(() => {
    // Gỡ inert ngay (không chờ React vẽ lại) rồi focus trong cùng cú chạm
    if (sheet.current) sheet.current.inert = false
    ta.current?.focus({ preventScroll: true })
    setOpen(true)
  }, [])
  const hide = useCallback(() => {
    ta.current?.blur()
    setOpen(false)
    setRecent([])
    setForce(undefined)
  }, [])

  // Chữ gõ dở: giữ qua lần đóng app
  useEffect(() => writeLocal(DRAFT, { v: text }), [text])

  // Lối vào: phím tắt, sự kiện từ menu, lối tắt trên icon app, dữ liệu chia sẻ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN') {
        e.preventDefault()
        if (open) hide()
        else show()
      }
    }
    const onOpen = () => show()
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [open, show, hide])

  useEffect(() => {
    if (consumeLaunch('capture')) show()
    if (booted) return
    booted = true
    const direct = consumeShare()
    void (async () => {
      const n = await importShares(direct).catch((e) => (console.error(e), 0))
      if (n) toast(n === 1 ? 'Đã nhận 1 mục chia sẻ vào Hộp thư.' : `Đã nhận ${n} mục chia sẻ vào Hộp thư.`, { label: 'Mở Hộp thư', run: () => goTasks('inbox') })
      await reconcileVoice().catch(() => {})
      await retryPendingOcr().catch(() => {})
    })()
  }, [show])

  const line = useMemo(() => classifyLine(text, force), [text, force])

  const pushRecent = (r: Recent) => setRecent((x) => [r, ...x].slice(0, 4))

  const submit = async () => {
    if (line.kind === 'empty' || busy) return
    const before = text
    setText('')
    setForce(undefined)
    ta.current?.focus()
    try {
      const saved = await saveLine(before, force)
      if (!saved) return
      if (saved.kind === 'task') {
        const p = saved.parse
        pushRecent({ id: saved.id, kind: 'task', title: p.title, hint: whenHint(p.due, p.dueTime) })
      } else {
        const l = saved.line
        pushRecent({
          id: saved.id,
          kind: 'capture',
          title: l.kind === 'link' ? l.text || hostOf(l.url) : l.kind === 'note' ? l.text.split('\n')[0] : '',
          hint: l.kind === 'link' ? 'Liên kết → Hộp thư' : 'Ghi chú → Hộp thư',
        })
      }
    } catch (e) {
      console.error(e)
      setText(before)
      toast('Chưa lưu được, thử lại nhé.')
    }
  }

  const saveImages = async (files: Iterable<Blob>, source: 'camera' | 'paste') => {
    const list = [...files].filter((f) => f.type.startsWith('image/'))
    if (!list.length) return
    setBusy(true)
    try {
      // Chữ đang gõ thành chú thích của ảnh đầu tiên
      const caption = text.trim()
      for (let i = 0; i < list.length; i++) {
        const id = await addImage(list[i], { text: i === 0 ? caption : '', source })
        pushRecent({ id, kind: 'capture', title: i === 0 && caption ? caption : 'Ảnh', hint: 'Ảnh → Hộp thư · đang đọc chữ' })
      }
      if (caption) setText('')
    } catch (e) {
      console.error(e)
      toast('Không lưu được ảnh.')
    } finally {
      setBusy(false)
    }
  }

  const paste = async () => {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read()
        const imgs: Blob[] = []
        for (const it of items) {
          const t = it.types.find((x) => x.startsWith('image/'))
          if (t) imgs.push(await it.getType(t))
        }
        if (imgs.length) return void (await saveImages(imgs, 'paste'))
      }
      const t = await navigator.clipboard?.readText()
      if (t?.trim()) {
        setText((v) => (v.trim() ? `${v.trimEnd()} ${t.trim()}` : t.trim()))
        ta.current?.focus()
      } else toast('Bộ nhớ tạm đang trống.')
    } catch {
      toast('Trình duyệt chưa cho đọc bộ nhớ tạm — chạm giữ vào ô nhập rồi chọn Dán.')
    }
  }

  const record = async () => {
    const title = text.trim()
    hide()
    if (title) setText('')
    const id = await startMemo({ title: title || undefined, tags: [VOICE_TAG] })
    if (id) voiceIds.add(id)
  }

  const showFab = mobile && !open && FAB_ROUTES.has(route.name) && rec.status === 'idle'
  // Nhường chỗ: đồng hồ tập trung nổi ở góc dưới phải, Lịch học có sẵn nút "Thêm lịch học" (48px) ở cùng góc
  const fabLift = (focus.s.phase !== 'idle' ? 64 : 0) + (route.name === 'calendar' ? 64 : 0)
  const preview = previewOf(line)

  return (
    <>
      {showFab && (
        <button
          onClick={show}
          aria-label="Ghi nhanh"
          className="fixed right-4 z-[50] grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-float transition-transform active:scale-95"
          style={{ bottom: `calc(max(1rem, env(safe-area-inset-bottom)) + ${fabLift}px)` }}
        >
          <Plus className="size-6" strokeWidth={2.2} />
        </button>
      )}

      {/* Lớp mờ phía sau */}
      <div
        aria-hidden
        onClick={hide}
        className={cn('fixed inset-0 z-[70] bg-black/25 transition-opacity duration-150', open ? 'opacity-100' : 'pointer-events-none opacity-0')}
      />
      <div
        role="dialog"
        ref={sheet}
        aria-modal={open}
        aria-label="Ghi nhanh"
        inert={!open}
        // Luôn có trong DOM (để focus ô nhập ngay trong cú chạm); khi đóng thì trong suốt, inert
        className={cn(
          'fixed z-[71] flex flex-col bg-popover text-popover-foreground shadow-float transition-[opacity,transform] duration-150 ease-out',
          mobile
            ? 'inset-x-0 bottom-0 rounded-t-2xl border-t px-3 pt-2'
            : 'top-[14vh] left-1/2 w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border p-3',
          open ? 'opacity-100' : cn('pointer-events-none opacity-0', mobile ? 'translate-y-4' : '-translate-y-2'),
        )}
        style={mobile ? { bottom: inset, paddingBottom: inset ? '0.75rem' : 'max(0.75rem, env(safe-area-inset-bottom))' } : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            hide()
          }
        }}
      >
        {mobile && <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-muted-foreground/25" aria-hidden />}
        <div className="flex items-center gap-2 px-1 pb-1.5">
          <Zap className="size-3.5 text-ink" aria-hidden />
          <span className="text-[13px] font-medium">Ghi nhanh</span>
          <button
            onClick={() => {
              hide()
              goTasks('inbox')
            }}
            className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Inbox className="size-3.5" /> Hộp thư
            {!!inboxCount && <span className="tabular-nums text-foreground">{inboxCount}</span>}
          </button>
          <button
            onClick={hide}
            aria-label="Đóng"
            className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="rounded-xl border bg-background focus-within:ring-2 focus-within:ring-ring/30">
          <textarea
            ref={ta}
            value={text}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
            onPaste={(e) => {
              const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
              if (files.length) {
                e.preventDefault()
                void saveImages(files, 'paste')
              }
            }}
            enterKeyHint="send"
            placeholder="Một ý, “mai 9h nộp bài”, một liên kết…"
            aria-label="Nội dung ghi nhanh"
            className="field-sizing-content block max-h-40 min-h-11 w-full min-w-0 resize-none break-words bg-transparent px-3 py-2.5 text-base outline-none placeholder:text-muted-foreground/70 md:text-[15px]"
          />
          <div className="flex min-h-9 items-center gap-1 px-2 pb-1.5">
            {preview && (
              <button
                    onClick={() => setForce(line.kind === 'task' ? 'note' : line.kind === 'note' ? 'task' : 'note')}
                title={line.kind === 'task' ? 'Chạm để lưu thành ghi chú' : line.kind === 'note' ? 'Chạm để lưu thành việc' : 'Chạm để lưu thành ghi chú'}
                className={cn(
                  'inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
                  line.kind === 'task' ? 'border-ink/40 bg-ink-soft text-ink' : 'text-muted-foreground hover:bg-accent',
                )}
              >
                <preview.Icon className="size-3.5 shrink-0" />
                <span className="truncate">{preview.label}</span>
              </button>
            )}
            <button
                onClick={() => void submit()}
              disabled={line.kind === 'empty'}
              aria-label="Lưu"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-25"
            >
              <ArrowUp className="size-4" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 pt-2">
          <Tool label="Ghi âm" onClick={() => void record()} disabled={rec.status !== 'idle'}>
            <Mic />
          </Tool>
          <Tool label="Chụp" onClick={() => camera.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Camera />}
          </Tool>
          <Tool label="Ảnh" onClick={() => gallery.current?.click()} disabled={busy}>
            <ImageIcon />
          </Tool>
          <Tool label="Dán" onClick={() => void paste()}>
            <ClipboardPaste />
          </Tool>
          {!mobile && (
            <span className="ml-auto flex items-center gap-1 pr-1 text-[11px] text-muted-foreground">
              <Kbd>↵</Kbd> lưu · <Kbd>{isMac ? '⌥' : 'Alt'} N</Kbd> mở/đóng
            </span>
          )}
        </div>

        {recent.length > 0 && (
          <ul className="mt-2 space-y-0.5 border-t pt-2" aria-label="Vừa lưu">
            {recent.map((r) => (
              <RecentRow key={r.id} r={r} />
            ))}
          </ul>
        )}

        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            if (e.target.files) void saveImages(e.target.files, 'camera')
            e.target.value = ''
          }}
        />
        <input
          ref={gallery}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void saveImages(e.target.files, 'camera')
            e.target.value = ''
          }}
        />
      </div>
    </>
  )
}

function Tool({ children, label, onClick, disabled }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40 [&_svg]:size-4"
    >
      {children}
      {label}
    </button>
  )
}

function RecentRow({ r }: { r: Recent }) {
  // Ảnh: theo dõi trạng thái nhận dạng chữ
  const cap = useLiveQuery(async () => {
    if (r.kind !== 'capture') return undefined
    const x = await db.items.get(r.id)
    return x && !x.deleted ? (x.data as Omit<Capture, 'id'>) : null
  }, [r.id])
  const ocring = cap?.type === 'image' && cap.ocrState === 'pending'
  const title = cap ? captureTitle(cap) || r.title : r.title
  const hint = cap?.type === 'image' ? (ocring ? 'Ảnh → Hộp thư · đang đọc chữ…' : cap.ocr ? 'Ảnh + chữ → Hộp thư' : 'Ảnh → Hộp thư') : r.hint
  const gone = cap === null
  return (
    <li className={cn('flex h-8 items-center gap-2 px-1 text-[13px]', gone && 'opacity-50')}>
      {ocring ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" /> : <CheckCircle2 className="size-3.5 shrink-0 text-ink" />}
      <span className="min-w-0 truncate">{title || (r.kind === 'task' ? 'Việc' : 'Ghi chú')}</span>
      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{hint}</span>
      {r.kind === 'capture' && !gone && (
        <button onClick={() => void dropCapture(r.id)} className="shrink-0 rounded px-1 text-xs text-muted-foreground hover:text-foreground">
          Bỏ
        </button>
      )}
    </li>
  )
}

function whenHint(due?: string, time?: string) {
  if (!due) return 'Việc'
  return `Việc · ${dayPhrase(due)}${time ? ` ${time}` : ''}`
}

function previewOf(line: ReturnType<typeof classifyLine>): { Icon: typeof Zap; label: string } | null {
  if (line.kind === 'empty') return null
  if (line.kind === 'task') {
    const p = line.parse
    return { Icon: NotebookPen, label: `Thành việc · ${p.due ? dayPhrase(p.due) : ''}${p.dueTime ? ` ${p.dueTime}` : ''}${p.repeat ? ' · lặp lại' : ''}`.replace(/ · $/, '') }
  }
  if (line.kind === 'link') return { Icon: Link2, label: `Liên kết · ${hostOf(line.url)}` }
  return { Icon: StickyNote, label: 'Ghi chú vào Hộp thư' }
}
