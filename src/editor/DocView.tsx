import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react'
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration'
import type * as Y from 'yjs'
import { Brackets, Bold, Code, FileDown, FileUp, Highlighter, Italic, Languages, Layers, Link2, MessageSquareText, SmilePlus, Strikethrough, Underline, WandSparkles, X } from 'lucide-react'
import { createPage, db, type PageMeta } from '@/db'
import { firstSync, onRemoteContent } from '@/sync/engine'
import { Y_FIELD, acquire, ensureY, onYReset, release, yjsEnabled, type LiveDoc } from '@/sync/ydoc'
import { onContentReplaced, saveWithHistory } from '@/lib/versions'
import { notifyCardsChanged } from '@/lib/flashcards'
import { pageTitle, pickFile, readLocal, toast, usePages, writeLocal } from '@/lib/app'
import { cn } from '@/lib/utils'
import { keyboardScrollMargin } from '@/lib/keyboard'
import { MATH_EVENT, buildExtensions, type MathEditDetail } from './extensions'
import {
  ColorButton,
  MathEditor,
  MentionMenu,
  TableToolbar,
  computeMention,
  mentionOptions,
  type MathDraft,
  type MentionOption,
  type MentionState,
} from './menus'
import { filterSlash, imageToDataUrl, type SlashItem } from './commands'
import { BlockHandle } from './BlockHandle'
import { Backlinks } from './Backlinks'
import { PageMetaRow, makeCardFromSelection, useEditorCards } from './cards'
import { usePageAudio } from '@/audio/pageAudio'
const PageTasks = lazy(() => import('@/planner/PageTasks'))
const BulkCardsDialog = lazy(() => import('@/review/BulkCards'))
const PageTimeline = lazy(() => import('@/audio/PageTimeline'))
import { Topbar } from '@/components/Topbar'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { EmojiPicker } from '@/components/EmojiPicker'
import { translateRangeBelow } from './translateInsert'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

/** Nội dung để mở trình soạn: Y.Doc (gộp chỉnh sửa giữa các thiết bị) hoặc JSON (khi tắt Yjs) */
function useDocSource(pageId: string) {
  const [src, setSrc] = useState<{ content: JSONContent; live: LiveDoc | null } | null>(null)
  const [resetKey, setResetKey] = useState(0)

  useEffect(() => onYReset((id) => id === pageId && setResetKey((k) => k + 1)), [pageId])

  useEffect(() => {
    let alive = true
    let held: LiveDoc | null = null
    setSrc(null)
    ;(async () => {
      if (yjsEnabled()) {
        try {
          // Trang đã có Y.Doc → mở ngay (thay đổi từ máy khác tự chảy vào khi đang mở).
          // Chỉ trang chưa chuyển sang Yjs mới chờ lượt đồng bộ đầu (tối đa 1,5 giây) để chuyển từ bản mới nhất;
          // chuyển sớm vẫn an toàn vì seed có trọng tài trên máy chủ (docs/yjs.md §6.2).
          const converted = !!(await db.ydocs.get(pageId))
          if (!converted && navigator.onLine) await Promise.race([firstSync, new Promise((r) => setTimeout(r, 1500))])
          if (alive && (await ensureY(pageId))) {
            const l = await acquire(pageId)
            if (!alive) return void release(l)
            held = l
            setSrc({ content: EMPTY_DOC, live: l })
            return
          }
        } catch (err) {
          console.error('Không mở được Y.Doc, dùng JSON', err)
        }
      }
      const c = await db.contents.get(pageId)
      if (alive) setSrc({ content: c?.doc ?? EMPTY_DOC, live: null })
    })()
    return () => {
      alive = false
      if (held) void release(held)
    }
  }, [pageId, resetKey])
  return { src, resetKey }
}

export function DocView({ meta }: { meta: PageMeta }) {
  const { src, resetKey } = useDocSource(meta.id)
  // Khung bên phải (ghi âm của trang) — trình soạn đưa nội dung vào đây bằng portal
  const [aside, setAside] = useState<HTMLElement | null>(null)

  return (
    <div className="flex h-full min-w-0 flex-col">
      <Topbar
        meta={meta}
        menuItems={
          <>
            <DropdownMenuItem onSelect={() => window.dispatchEvent(new CustomEvent(BULK_EVENT))}>
              <WandSparkles /> Tạo thẻ ôn từ trang…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => import('./markdown').then((m) => m.exportMarkdown(meta))}>
              <FileDown /> Xuất Markdown (.md)
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                const f = await pickFile('.md,.markdown,text/markdown,text/plain')
                if (!f) return
                window.dispatchEvent(new CustomEvent('muc:append-markdown', { detail: await f.text() }))
              }}
            >
              <FileUp /> Chèn từ tệp Markdown
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                const c = await db.contents.get(meta.id)
                const { docToMarkdown } = await import('./markdown')
                const text = await docToMarkdown(c?.doc ?? { type: 'doc', content: [] })
                void import('@/ask/open').then((m) => m.openAsk({ text, title: pageTitle(meta), source: 'Cả trang' }))
              }}
            >
              <MessageSquareText /> Hỏi ChatGPT / Claude…
            </DropdownMenuItem>
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="thin-scroll group/doc min-h-0 min-w-0 flex-1 overflow-y-auto" id="doc-scroll">
          <article className="mx-auto w-full max-w-[46rem] px-6 pt-10 pb-6 sm:px-12 lg:pt-20">
            <DocHeader meta={meta} />
            {src ? (
              <DocEditor key={`${meta.id}:${resetKey}`} pageId={meta.id} initial={src.content} ydoc={src.live?.doc ?? null} aside={aside} />
            ) : (
              <div className="space-y-3 pt-2" aria-hidden>
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
              </div>
            )}
          </article>
        </div>
        <aside ref={setAside} aria-label="Ghi âm của trang" className="w-80 shrink-0 border-l bg-background empty:hidden max-lg:hidden" />
      </div>
    </div>
  )
}

/* ---------- Đầu trang: biểu tượng + tiêu đề ---------- */

function DocHeader({ meta }: { meta: PageMeta }) {
  const [title, setTitle] = useState(meta.title)
  const ref = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => setTitle(meta.title), [meta.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = el.scrollHeight + 'px'
  }, [title])

  // Trang mới, chưa có tiêu đề → con trỏ vào ô tiêu đề
  useEffect(() => {
    if (!meta.title && Date.now() - meta.createdAt < 3000) ref.current?.focus()
  }, [meta.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = (v: string) => {
    setTitle(v)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => db.pages.update(meta.id, { title: v, updatedAt: Date.now() }), 250)
  }

  const focusEditor = () => {
    const pm = document.querySelector<HTMLElement>('.ProseMirror.doc-prose')
    pm?.focus()
  }

  return (
    <header className="group/header mb-4">
      <div className="mb-2 flex h-8 items-end">
        <Popover>
          <PopoverTrigger asChild>
            {meta.icon ? (
              <button className="-ml-1 rounded-lg p-1 text-[3.25rem] leading-none transition-colors hover:bg-accent" aria-label="Đổi biểu tượng">
                {meta.icon}
              </button>
            ) : (
              <button className="-ml-2 flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground opacity-0 transition-opacity hover:bg-accent group-hover/header:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100">
                <SmilePlus className="size-4" /> Thêm biểu tượng
              </button>
            )}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <EmojiPicker value={meta.icon} onChange={(icon) => db.pages.update(meta.id, { icon })} />
          </PopoverContent>
        </Popover>
      </div>
      {meta.icon && <div className="h-6" />}
      {/* h1 bọc ô tiêu đề: trình đọc màn hình nhận ra đây là tiêu đề cấp 1 của trang */}
      <h1 className="m-0">
      <textarea
        ref={ref}
        rows={1}
        value={title}
        onChange={(e) => save(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault()
            focusEditor()
          }
        }}
        placeholder="Trang chưa đặt tên"
        aria-label="Tiêu đề trang"
        className="w-full resize-none overflow-hidden bg-transparent font-heading text-[2.5rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance outline-none placeholder:text-foreground/20"
      />
      </h1>
    </header>
  )
}

/* ---------- Trình soạn thảo ---------- */

export { buildExtensions }

/** Bản chỉ xem — dùng cho trang chia sẻ công khai */
export function ReadOnlyDoc({ content }: { content: JSONContent }) {
  const editor = useEditor({ extensions: buildExtensions(false), content, editable: false, editorProps: { attributes: { class: 'doc-prose outline-none', 'aria-label': 'Nội dung phiên bản' } } })
  return <EditorContent editor={editor} />
}

type SlashState = { query: string; from: number; to: number; x: number; y: number; index: number }

const BULK_EVENT = 'muc:cards-from-page'
const AUDIO_PANE = 'fn:doc-audio-pane'

/** Màn rộng (≥ 1024px): khung ghi âm nằm cạnh trang; hẹp hơn thì là tấm trượt từ dưới lên */
function useWide() {
  const q = '(min-width: 1024px)'
  const [w, setW] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setW(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return w
}

function DocEditor({ pageId, initial, ydoc, aside }: { pageId: string; initial: JSONContent; ydoc: Y.Doc | null; aside: HTMLElement | null }) {
  const [slash, setSlash] = useState<SlashState | null>(null)
  const slashRef = useRef<SlashState | null>(null)
  slashRef.current = slash
  const dismissedAt = useRef<number | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const editorRef = useRef<Editor | null>(null)
  const editorBox = useRef<HTMLDivElement>(null)
  const hadCards = useRef(false)

  /* @ nhắc trang */
  const pages = usePages()
  const [mention, setMention] = useState<MentionState | null>(null)
  const mentionRef = useRef<MentionState | null>(null)
  mentionRef.current = mention
  const mentionDismissed = useRef<number | null>(null)
  const mentionOpts = mention ? mentionOptions(pages, mention.query, pageId) : []
  const mentionOptsRef = useRef(mentionOpts)
  mentionOptsRef.current = mentionOpts
  const pickMention = useCallback(
    async (o: MentionOption) => {
      const m = mentionRef.current
      const ed = editorRef.current
      if (!m || !ed) return
      setMention(null)
      let id: string
      let label: string
      if (o.kind === 'page') {
        id = o.page.id
        label = pageTitle(o.page)
      } else {
        id = await createPage('doc', pageId, { title: o.title })
        label = o.title
      }
      ed.chain()
        .focus()
        .deleteRange({ from: m.from, to: m.to })
        .insertContent([{ type: 'pageMention', attrs: { pageId: id, label } }, { type: 'text', text: ' ' }])
        .run()
    },
    [pageId],
  )

  /* Công thức */
  const [math, setMath] = useState<MathDraft | null>(null)

  const runItem = useCallback(
    (item: SlashItem) => {
      const s = slashRef.current
      const ed = editorRef.current
      if (!s || !ed) return
      setSlash(null)
      item.run(ed, { from: s.from, to: s.to }, { pageId, openMath: (kind) => openNewMath(ed, kind) })
    },
    [pageId],
  )

  const openNewMath = (ed: Editor, kind: 'inline' | 'block') => {
    const pos = ed.state.selection.from
    const c = ed.view.coordsAtPos(pos)
    setMath({ kind, pos, latex: '', isNew: true, x: c.left, y: c.bottom })
  }
  useEffect(() => {
    const onEdit = (e: Event) => {
      const { kind, pos, latex } = (e as CustomEvent<MathEditDetail>).detail
      const ed = editorRef.current
      if (!ed) return
      const dom = ed.view.nodeDOM(pos) as HTMLElement | null
      const r = dom?.getBoundingClientRect()
      setMath({ kind, pos, latex, isNew: false, x: r?.left ?? 100, y: r?.bottom ?? 100 })
    }
    window.addEventListener(MATH_EVENT, onEdit)
    return () => window.removeEventListener(MATH_EVENT, onEdit)
  }, [])
  const saveMath = (latex: string) => {
    const ed = editorRef.current
    const d = math
    setMath(null)
    if (!ed || !d) return
    const v = latex.trim()
    if (d.isNew) {
      if (!v) return void ed.commands.focus()
      if (d.kind === 'block') ed.chain().focus().insertBlockMath({ latex: v, pos: d.pos }).run()
      else ed.chain().focus().insertInlineMath({ latex: v, pos: d.pos }).run()
    } else if (!v) {
      removeMath(d)
    } else if (d.kind === 'block') ed.chain().focus().updateBlockMath({ latex: v, pos: d.pos }).run()
    else ed.chain().focus().updateInlineMath({ latex: v, pos: d.pos }).run()
  }
  const removeMath = (d: MathDraft | null = math) => {
    const ed = editorRef.current
    setMath(null)
    if (!ed || !d) return
    if (d.kind === 'block') ed.chain().focus().deleteBlockMath({ pos: d.pos }).run()
    else ed.chain().focus().deleteInlineMath({ pos: d.pos }).run()
  }

  const editor = useEditor({
    // Yjs: trình soạn gắn thẳng vào Y.Doc — thay đổi từ máy/tab khác chỉ vẽ lại phần đổi, giữ con trỏ
    extensions: ydoc ? [...buildExtensions(true, { history: false }), Collaboration.configure({ document: ydoc, field: Y_FIELD })] : buildExtensions(),
    content: ydoc ? undefined : initial,
    editorProps: {
      attributes: { class: 'doc-prose outline-none', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Nội dung trang' },
      // gõ xuống dòng sát đáy: giữ con trỏ phía trên bàn phím ảo (iOS không thu nhỏ khung khi bàn phím hiện)
      scrollMargin: keyboardScrollMargin,
      handleKeyDown: (_view, event) => {
        const m = mentionRef.current
        if (m) {
          const opts = mentionOptsRef.current
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!opts.length) return false
            const d = event.key === 'ArrowDown' ? 1 : -1
            setMention({ ...m, index: (m.index + d + opts.length) % opts.length })
            return true
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            if (!opts.length) return false
            pickMention(opts[Math.min(m.index, opts.length - 1)])
            return true
          }
          if (event.key === 'Escape') {
            mentionDismissed.current = m.from
            setMention(null)
            return true
          }
        }
        const s = slashRef.current
        if (!s) return false
        const items = filterSlash(s.query)
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!items.length) return false
          const d = event.key === 'ArrowDown' ? 1 : -1
          setSlash({ ...s, index: (s.index + d + items.length) % items.length })
          return true
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          if (!items.length) return false
          runItem(items[Math.min(s.index, items.length - 1)])
          return true
        }
        if (event.key === 'Escape') {
          dismissedAt.current = s.from
          setSlash(null)
          return true
        }
        return false
      },
      handlePaste: (_view, event) => {
        const file = Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
        if (!file) return false
        imageToDataUrl(file).then((src) => editorRef.current?.chain().focus().setImage({ src }).run())
        return true
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false
        const file = Array.from(event.dataTransfer?.files ?? []).find((f) => f.type.startsWith('image/'))
        if (!file) return false
        event.preventDefault()
        imageToDataUrl(file).then((src) => editorRef.current?.chain().focus().setImage({ src }).run())
        return true
      },
    },
    onTransaction: ({ editor: ed }) => {
      const next = computeSlash(ed, dismissedAt.current)
      setSlash((prev) => (next ? { ...next, index: prev && prev.query === next.query ? prev.index : 0 } : null))
      const nm = next ? null : computeMention(ed, mentionDismissed.current)
      setMention((prev) => (nm ? { ...nm, index: prev && prev.query === nm.query ? prev.index : 0 } : null))
    },
    onUpdate: ({ editor: ed, transaction }) => {
      if (ydoc) {
        // Nội dung đã nằm trong Y.Doc (tầng Yjs tự lưu + dựng lại JSON); chỉ cập nhật "sửa lúc" khi chính máy này sửa
        if (isChangeOrigin(transaction)) return
        clearTimeout(saveTimer.current)
        saveTimer.current = window.setTimeout(() => {
          saveTimer.current = undefined
          db.pages.update(pageId, { updatedAt: Date.now() })
        }, 450)
        return
      }
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        const doc = ed.getJSON()
        const hasCards = JSON.stringify(doc).includes('"card":{')
        saveWithHistory(pageId, async () => {
          await db.contents.update(pageId, { doc })
          if (hasCards || hadCards.current) notifyCardsChanged()
          hadCards.current = hasCards
        })
        db.pages.update(pageId, { updatedAt: Date.now() })
      }, 450)
    },
  })
  editorRef.current = editor

  /* Thẻ ôn của trang, ghi âm gắn với trang */
  const cards = useEditorCards(editor)
  const audio = usePageAudio(editor, pageId)
  const [bulk, setBulk] = useState(false)
  const wide = useWide()
  const [audioOpen, setAudioOpen] = useState(() => readLocal(AUDIO_PANE, { open: false }).open)
  const toggleAudio = () => {
    const open = !audioOpen
    setAudioOpen(open)
    writeLocal(AUDIO_PANE, { open })
  }
  useEffect(() => {
    const on = () => setBulk(true)
    window.addEventListener(BULK_EVENT, on)
    return () => window.removeEventListener(BULK_EVENT, on)
  }, [])
  const showAudio = audioOpen && audio.memos.length > 0 && !!editor

  // Thiết bị khác vừa sửa trang này → cập nhật nội dung, giữ vị trí con trỏ
  useEffect(() => {
    if (!editor || ydoc) return // Yjs: thay đổi từ ngoài tự vào qua Y.Doc
    const reload = async () => {
      if (editor.isDestroyed) return
      const c = await db.contents.get(pageId)
      if (!c?.doc) return
      const { from } = editor.state.selection
      editor.commands.setContent(c.doc, { emitUpdate: false })
      const max = editor.state.doc.content.size
      if (editor.isFocused) editor.commands.setTextSelection(Math.min(from, max))
    }
    const offRemote = onRemoteContent((ids) => ids.has(pageId) && reload())
    // Vừa khôi phục phiên bản cũ → bỏ lần lưu đang chờ, nạp lại
    const offReplaced = onContentReplaced((id) => {
      if (id !== pageId) return
      clearTimeout(saveTimer.current)
      saveTimer.current = undefined
      reload()
    })
    return () => {
      offRemote()
      offReplaced()
    }
  }, [editor, pageId, ydoc])

  // Chèn nội dung tệp Markdown vào cuối trang (từ menu “…”)
  useEffect(() => {
    if (!editor) return
    const onAppend = async (e: Event) => {
      try {
        const { markdownToDoc } = await import('./markdown')
        const doc = await markdownToDoc((e as CustomEvent<string>).detail)
        editor.chain().focus('end').insertContent(doc.content ?? []).run()
        toast('Đã chèn nội dung Markdown vào cuối trang.')
      } catch (err) {
        console.error(err)
        toast('Không đọc được tệp Markdown này.')
      }
    }
    window.addEventListener('muc:append-markdown', onAppend)
    return () => window.removeEventListener('muc:append-markdown', onAppend)
  }, [editor])

  // Lưu ngay khi rời trang/đóng tab
  useEffect(() => {
    const flush = () => {
      if (saveTimer.current === undefined || !editor || editor.isDestroyed) return
      clearTimeout(saveTimer.current)
      saveTimer.current = undefined
      if (ydoc) db.pages.update(pageId, { updatedAt: Date.now() })
      else db.contents.update(pageId, { doc: editor.getJSON() })
    }
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      flush()
    }
  }, [editor, pageId, ydoc])

  return (
    <>
      {editor && (
        <PageMetaRow
          pageId={pageId}
          cards={cards}
          memoCount={audio.memos.length}
          audioOpen={showAudio}
          onToggleAudio={toggleAudio}
          onBulk={() => setBulk(true)}
        />
      )}
      <div ref={editorBox} className="relative">
        <EditorContent editor={editor} />
        {editor && <BlockHandle editor={editor} container={editorBox} />}
      </div>
      <Suspense fallback={null}>
        <PageTasks pageId={pageId} />
      </Suspense>
      <Backlinks pageId={pageId} />
      {/* Bấm vào khoảng trống dưới nội dung → con trỏ xuống cuối trang (như Notion) */}
      <div
        aria-hidden
        className="h-[40vh] cursor-text"
        onMouseDown={(e) => {
          e.preventDefault()
          editor?.chain().focus('end').run()
        }}
      />
      {editor && <BubbleToolbar editor={editor} pageId={pageId} />}
      {editor && <TableToolbar editor={editor} />}
      {slash && <SlashMenu state={slash} onPick={runItem} onHover={(index) => setSlash({ ...slash, index })} />}
      {mention && (
        <MentionMenu state={mention} options={mentionOpts} onPick={pickMention} onHover={(index) => setMention({ ...mention, index })} />
      )}
      {math && <MathEditor key={`${math.pos}-${math.isNew}`} draft={math} onSave={saveMath} onRemove={() => removeMath()} onClose={() => setMath(null)} />}
      {bulk && editor && (
        <Suspense fallback={null}>
          <BulkCardsDialog editor={editor} onClose={() => setBulk(false)} />
        </Suspense>
      )}
      {showAudio &&
        (wide
          ? aside &&
            createPortal(
              <Suspense fallback={null}>
                <PageTimeline editor={editor!} memos={audio.memos} stamps={audio.stamps} onClose={toggleAudio} />
              </Suspense>,
              aside,
            )
          : createPortal(
              <div className="fixed inset-x-0 bottom-0 z-40 rounded-t-2xl border-t bg-popover pb-[env(safe-area-inset-bottom)] shadow-pop animate-in slide-in-from-bottom-4 duration-200">
                <Suspense fallback={<div className="h-40" />}>
                  <PageTimeline editor={editor!} memos={audio.memos} stamps={audio.stamps} onClose={toggleAudio} sheet />
                </Suspense>
              </div>,
              document.body,
            ))}
    </>
  )
}

function computeSlash(editor: Editor, dismissedAt: number | null): Omit<SlashState, 'index'> | null {
  const { selection } = editor.state
  if (!selection.empty || !editor.isFocused) return null
  const $from = selection.$from
  if ($from.parent.type.name === 'codeBlock') return null
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
  const m = /(?:^|\s)\/([\p{L}\p{N}]{0,24})$/u.exec(text)
  if (!m) return null
  const query = m[1]
  const from = $from.pos - query.length - 1
  if (dismissedAt === from) return null
  const c = editor.view.coordsAtPos($from.pos)
  return { query, from, to: $from.pos, x: c.left, y: c.bottom }
}

/* ---------- Menu “/” ---------- */

function SlashMenu({ state, onPick, onHover }: { state: SlashState; onPick: (i: SlashItem) => void; onHover: (i: number) => void }) {
  const items = filterSlash(state.query)
  const listRef = useRef<HTMLDivElement>(null)
  const H = 340
  const below = state.y + H + 12 < window.innerHeight
  const left = Math.max(8, Math.min(state.x - 8, window.innerWidth - 300))

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [state.index])

  let lastGroup = ''
  return createPortal(
    <div
      role="listbox"
      aria-label="Chèn khối"
      className="fixed z-50 w-72 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-pop animate-in fade-in zoom-in-95 duration-100"
      style={below ? { left, top: state.y + 6 } : { left, bottom: window.innerHeight - state.y + 28 }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={listRef} className="thin-scroll overflow-y-auto p-1" style={{ maxHeight: H }}>
        {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Không có khối nào khớp “{state.query}”.</p>}
        {items.map((item, i) => {
          const header = item.group !== lastGroup ? item.group : null
          lastGroup = item.group
          const active = i === state.index
          return (
            <div key={item.id}>
              {header && <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{header}</div>}
              <button
                role="option"
                aria-selected={active}
                data-active={active}
                onMouseMove={() => !active && onHover(i)}
                onClick={() => onPick(item)}
                className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left', active && 'bg-accent')}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-card text-foreground/80">
                  <item.Icon className="size-[18px]" strokeWidth={1.7} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}

/* ---------- Thanh định dạng khi bôi đen ---------- */

function BubbleToolbar({ editor, pageId }: { editor: Editor; pageId: string }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [, tick] = useState(0)
  const [linkMode, setLinkMode] = useState(false)
  const [url, setUrl] = useState('')
  // bề ngang thật của thanh (màn hẹp ẩn bớt nút) — để thanh không tràn mép
  const [width, setWidth] = useState(0)
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) setWidth(el.offsetWidth)
  }, [])
  const half = (width || 340) / 2 + 8

  useEffect(() => {
    const update = () => {
      const { state, view } = editor
      const sel = state.selection
      const isNodeSel = (sel as { node?: unknown }).node !== undefined
      if (sel.empty || isNodeSel || !editor.isFocused || editor.isActive('codeBlock') || (sel as { $anchorCell?: unknown }).$anchorCell) {
        if (!linkMode) setPos(null)
        return
      }
      const a = view.coordsAtPos(sel.from)
      const b = view.coordsAtPos(sel.to)
      setPos({ x: (a.left + b.right) / 2, y: Math.min(a.top, b.top) })
      tick((t) => t + 1)
    }
    editor.on('selectionUpdate', update)
    editor.on('transaction', update)
    editor.on('blur', update)
    const scroller = document.getElementById('doc-scroll')
    scroller?.addEventListener('scroll', update, { passive: true })
    return () => {
      editor.off('selectionUpdate', update)
      editor.off('transaction', update)
      editor.off('blur', update)
      scroller?.removeEventListener('scroll', update)
    }
  }, [editor, linkMode])

  if (!pos) return null

  const btn = (active: boolean, label: string, onClick: () => void, Icon: typeof Bold, className?: string) => (
    <button
      key={label}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn('grid size-8 place-items-center rounded-md transition-colors hover:bg-accent', active ? 'text-ink' : 'text-foreground/80', className)}
    >
      <Icon className="size-4" strokeWidth={2} />
    </button>
  )

  const applyLink = () => {
    const v = url.trim()
    if (v) editor.chain().focus().extendMarkRange('link').setLink({ href: /^[a-z]+:/i.test(v) ? v : `https://${v}` }).run()
    else editor.chain().focus().extendMarkRange('link').unsetLink().run()
    setLinkMode(false)
  }

  return createPortal(
    <div
      ref={measure}
      className="fixed z-50 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-pop animate-in fade-in zoom-in-95 duration-100"
      style={{ left: Math.max(half, Math.min(pos.x, window.innerWidth - half)), top: Math.max(8, pos.y - 8) }}
    >
      {linkMode ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            applyLink()
          }}
        >
          <input aria-label="Địa chỉ liên kết"
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setLinkMode(false)}
            placeholder="Dán đường dẫn…"
            className="h-8 w-56 rounded-md bg-transparent px-2 text-sm outline-none"
          />
          <button type="submit" className="h-7 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground">
            Gắn
          </button>
          <button type="button" onClick={() => setLinkMode(false)} className="grid size-7 place-items-center rounded-md hover:bg-accent" aria-label="Huỷ">
            <X className="size-4" />
          </button>
        </form>
      ) : (
        <>
          {btn(editor.isActive('bold'), 'Đậm (⌘B)', () => editor.chain().focus().toggleBold().run(), Bold)}
          {btn(editor.isActive('italic'), 'Nghiêng (⌘I)', () => editor.chain().focus().toggleItalic().run(), Italic)}
          {btn(editor.isActive('underline'), 'Gạch chân (⌘U)', () => editor.chain().focus().toggleUnderline().run(), Underline)}
          {btn(editor.isActive('strike'), 'Gạch ngang', () => editor.chain().focus().toggleStrike().run(), Strikethrough, 'max-sm:hidden')}
          <span className="mx-0.5 h-5 w-px bg-border" />
          {btn(editor.isActive('highlight'), 'Tô sáng', () => editor.chain().focus().toggleHighlight().run(), Highlighter)}
          <ColorButton editor={editor} />
          {btn(editor.isActive('code'), 'Mã', () => editor.chain().focus().toggleCode().run(), Code, 'max-sm:hidden')}
          {btn(editor.isActive('link'), 'Gắn liên kết', () => {
            setUrl(editor.getAttributes('link').href ?? '')
            setLinkMode(true)
          }, Link2)}
          <span className="mx-0.5 h-5 w-px bg-border" />
          {btn(false, 'Dịch đoạn đã chọn, chèn bản dịch bên dưới', () => {
            const { from, to } = editor.state.selection
            void translateRangeBelow(editor, from, to)
          }, Languages)}
          {btn(false, 'Hỏi ChatGPT / Claude về đoạn đã chọn', () => {
            const { from, to } = editor.state.selection
            // nút lá (nhắc trang, công thức…) → chữ của nó, để lời nhắc không mất ý
            const text = editor.state.doc.textBetween(from, to, '\n', (n) =>
              n.type.name === 'pageMention' ? `@${n.attrs.label ?? ''}` : n.attrs.latex ? String(n.attrs.latex) : n.isInline ? ' ' : '\n',
            )
            // bỏ vùng chọn: lớp tra cứu (nút “Dịch”) không nổi đè lên hộp thoại
            editor.commands.setTextSelection(to)
            window.getSelection()?.removeAllRanges()
            void db.pages.get(pageId).then((meta) =>
              import('@/ask/open').then((m) => m.openAsk({ text, title: meta ? pageTitle(meta) : undefined, source: 'Đoạn đã chọn' })),
            )
          }, MessageSquareText)}
          <span className="mx-0.5 h-5 w-px bg-border" />
          {btn(false, 'Tạo thẻ ôn từ đoạn đã chọn', () => makeCardFromSelection(editor, false), Layers)}
          {btn(false, 'Tạo thẻ điền chỗ trống (đoạn đã chọn thành chỗ trống)', () => makeCardFromSelection(editor, true), Brackets)}
        </>
      )}
    </div>,
    document.body,
  )
}
