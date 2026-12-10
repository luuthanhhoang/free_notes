import { useLiveQuery } from 'dexie-react-hooks'
import {
  Node,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  mergeAttributes,
  type JSONContent,
  type NodeViewProps,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { BlockKeys } from './blockKeys'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { CardMarks } from './cardMarks'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { createLowlight } from 'lowlight'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { db } from '@/db'
import { katexReady, loadKatex } from './katex'
import { openPage, pageTitle } from '@/lib/app'
import { cn } from '@/lib/utils'
import { PageIcon } from '@/components/shell'
import { Callout, InkBlock, PageLink } from './nodes'
import { AudioBlock, AudioBridge, AudioStamp } from '@/audio/nodes'

/* ---------- Tô màu mã: chỉ nạp các ngôn ngữ phổ biến để gói nhẹ ---------- */

export const CODE_LANGS: { id: string; label: string }[] = [
  { id: 'plaintext', label: 'Văn bản' },
  { id: 'bash', label: 'Bash' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'csharp', label: 'C#' },
  { id: 'css', label: 'CSS' },
  { id: 'go', label: 'Go' },
  { id: 'xml', label: 'HTML / XML' },
  { id: 'java', label: 'Java' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'json', label: 'JSON' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python' },
  { id: 'rust', label: 'Rust' },
  { id: 'sql', label: 'SQL' },
  { id: 'swift', label: 'Swift' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'yaml', label: 'YAML' },
]

const lowlight = createLowlight({
  bash, c, cpp, csharp, css, go, java, javascript, json, kotlin, markdown, php, python, rust, sql, swift, typescript, xml, yaml,
})
lowlight.registerAlias({ javascript: ['js', 'jsx'], typescript: ['ts', 'tsx'], python: ['py'], bash: ['sh', 'shell', 'zsh'], xml: ['html'], yaml: ['yml'] })

function CodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const lang = (node.attrs.language as string | null) ?? 'plaintext'
  const known = CODE_LANGS.some((l) => l.id === lang)
  return (
    <NodeViewWrapper className="code-block group/code relative">
      {editor.isEditable ? (
        <select
          contentEditable={false}
          value={known ? lang : 'plaintext'}
          onChange={(e) => updateAttributes({ language: e.target.value === 'plaintext' ? null : e.target.value })}
          aria-label="Ngôn ngữ của đoạn mã"
          className="code-lang absolute top-1.5 right-1.5 z-10 h-6 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-xs text-muted-foreground opacity-0 outline-none transition-opacity group-hover/code:opacity-100 focus-visible:opacity-100 hover:bg-accent [@media(hover:none)]:opacity-100"
        >
          {CODE_LANGS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      ) : (
        lang !== 'plaintext' && (
          <span className="absolute top-2 right-3 text-xs text-muted-foreground select-none">
            {CODE_LANGS.find((l) => l.id === lang)?.label ?? lang}
          </span>
        )
      )}
      <pre>
        <NodeViewContent<'code'> as="code" className={lang ? `language-${lang}` : undefined} />
      </pre>
    </NodeViewWrapper>
  )
}

/* ---------- Nhắc trang trong dòng: @Tên trang ---------- */

function MentionView({ node, editor }: NodeViewProps) {
  const id = node.attrs.pageId as string
  const meta = useLiveQuery(() => db.pages.get(id), [id])
  const fallback = node.attrs.label as string
  if (!editor.isEditable) {
    return (
      <NodeViewWrapper as="span" className="page-mention is-private">
        {fallback || 'Trang riêng tư'}
      </NodeViewWrapper>
    )
  }
  const gone = meta === undefined || !!meta?.trashed
  return (
    <NodeViewWrapper
      as="span"
      className={cn('page-mention', gone && 'is-gone')}
      onClick={() => !gone && openPage(id)}
      title={gone ? 'Trang đã bị xoá' : 'Mở trang'}
    >
      <PageIcon meta={meta} size={14} />
      <span className="page-mention-title">{meta ? pageTitle(meta) : fallback || 'Trang đã bị xoá'}</span>
    </NodeViewWrapper>
  )
}

/** Tên trang dùng khi xuất Markdown (điền trước khi xuất, vì hàm xuất chạy đồng bộ) */
export const markdownTitles = new Map<string, string>()
const linkFor = (id: string) => `${location.origin}/p/${id}`

export const PageMention = Node.create({
  name: 'pageMention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      pageId: { default: null, parseHTML: (el) => el.getAttribute('data-page-id'), renderHTML: (a) => ({ 'data-page-id': a.pageId }) },
      // tên lúc chèn — hiện khi trang không còn / trang chia sẻ công khai
      label: { default: '', parseHTML: (el) => el.textContent ?? '', renderHTML: () => ({}) },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-page-mention]' }]
  },
  renderHTML({ HTMLAttributes, node }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-page-mention': '' }), `@${node.attrs.label || ''}`]
  },
  renderText({ node }) {
    return `@${node.attrs.label || ''}`
  },
  renderMarkdown(node: JSONContent) {
    const id = node.attrs?.pageId as string
    return `[@${markdownTitles.get(id) ?? node.attrs?.label ?? 'Trang'}](${linkFor(id)})`
  },
  addNodeView() {
    return ReactNodeViewRenderer(MentionView, { as: 'span' })
  },
})

/* ---------- Bổ sung cách ghi Markdown cho các khối riêng của Mực ---------- */

const quoteLines = (s: string) =>
  s
    .trimEnd()
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n')

const CalloutMd = Callout.extend({
  renderMarkdown(node: JSONContent, h) {
    return quoteLines(`${node.attrs?.emoji ?? '💡'} ${h.renderChildren(node.content ?? [], '\n\n')}`)
  },
})
const InkBlockMd = InkBlock.extend({
  renderMarkdown() {
    return '*(Khung vẽ tay — xem trong Mực)*'
  },
})
const PageLinkMd = PageLink.extend({
  renderMarkdown(node: JSONContent) {
    const id = node.attrs?.pageId as string
    return `[${markdownTitles.get(id) ?? 'Trang con'}](${linkFor(id)})`
  },
})
/* Khối thu gọn ↔ <details><summary> (cách GitHub hiển thị); đọc lại được khi nhập */
const DetailsMd = Details.extend({
  // card ≠ null → khối là thẻ ghi nhớ (xem src/lib/flashcards.ts)
  addAttributes() {
    return {
      ...this.parent?.(),
      card: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const v = el.getAttribute('data-card')
          try {
            return v ? JSON.parse(v) : null
          } catch {
            return null
          }
        },
        renderHTML: (a: { card?: unknown }) => (a.card ? { 'data-card': JSON.stringify(a.card) } : {}),
      },
    }
  },
  markdownTokenName: 'mucDetails',
  markdownTokenizer: {
    name: 'mucDetails',
    level: 'block',
    start: (src: string) => src.indexOf('<details'),
    tokenize: (src, _tokens, lexer) => {
      const m = /^<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>[ \t]*(?:\n+|$)/.exec(src)
      if (!m) return
      return {
        type: 'mucDetails',
        raw: m[0],
        summary: lexer.inlineTokens(m[1].trim()),
        tokens: lexer.blockTokens(m[2].trim()),
      }
    },
  },
  parseMarkdown(token, h) {
    const body = h.parseChildren(token.tokens ?? [])
    return {
      type: 'details',
      attrs: { open: false },
      content: [
        { type: 'detailsSummary', content: h.parseInline(token.summary ?? []) },
        { type: 'detailsContent', content: body.length ? body : [{ type: 'paragraph' }] },
      ],
    }
  },
  renderMarkdown(node: JSONContent, h) {
    const [summary, content] = node.content ?? []
    const title = summary ? h.renderChildren(summary.content ?? []).trim() : ''
    const body = content ? h.renderChildren(content.content ?? [], '\n\n').trim() : ''
    return `<details>\n<summary>${title}</summary>\n\n${body}\n\n</details>`
  },
})

/* ---------- Bảng màu chữ / tô nền: dùng biến CSS → tự đổi theo giao diện sáng/tối ---------- */

export const TEXT_COLORS = [
  { id: 'gray', label: 'Xám' },
  { id: 'brown', label: 'Nâu' },
  { id: 'orange', label: 'Cam' },
  { id: 'yellow', label: 'Vàng' },
  { id: 'green', label: 'Lục' },
  { id: 'blue', label: 'Lam' },
  { id: 'purple', label: 'Tím' },
  { id: 'pink', label: 'Hồng' },
  { id: 'red', label: 'Đỏ' },
] as const
export const textColor = (id: string) => `var(--tc-${id})`
export const bgColor = (id: string) => `var(--hl-${id})`

/* ---------- Bộ mở rộng dùng chung (trình soạn, trang công khai, nhập/xuất Markdown) ---------- */

/* Công thức: dùng lại khối của gói chính thức, chỉ thay phần hiển thị để nạp katex khi cần */
function lazyMathView(kind: 'inline' | 'block', onClick?: (node: { attrs: { latex?: string } }, pos: number) => void) {
  return ({ node, getPos }: { node: { attrs: { latex?: string } }; getPos: () => number | undefined }) => {
    const dom = document.createElement(kind === 'inline' ? 'span' : 'div')
    const inner = kind === 'block' ? document.createElement('div') : dom
    dom.className = 'tiptap-mathematics-render' + (onClick ? ' tiptap-mathematics-render--editable' : '')
    dom.dataset.type = kind === 'inline' ? 'inline-math' : 'block-math'
    if (inner !== dom) {
      inner.className = 'block-math-inner'
      dom.appendChild(inner)
    }
    let latex = node.attrs.latex ?? ''
    const paint = () => {
      dom.setAttribute('data-latex', latex)
      const k = katexReady()
      if (!k) {
        // Hiện tạm mã LaTeX trong lúc tải katex
        inner.textContent = latex
        dom.classList.add('math-loading')
        loadKatex().then(paint, () => {})
        return
      }
      dom.classList.remove('math-loading')
      try {
        k.render(latex, inner, { throwOnError: false, displayMode: kind === 'block' })
        dom.classList.remove(`${kind}-math-error`)
      } catch {
        inner.textContent = latex
        dom.classList.add(`${kind}-math-error`)
      }
    }
    const click = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
      const pos = getPos()
      if (pos != null) onClick?.({ attrs: { latex } }, pos)
    }
    if (onClick) dom.addEventListener('click', click)
    paint()
    return {
      dom,
      update: (next: { type: unknown; attrs: { latex?: string } }) => {
        if ((next as { type: { name: string } }).type.name !== (kind === 'inline' ? 'inlineMath' : 'blockMath')) return false
        if (next.attrs.latex !== latex) {
          latex = next.attrs.latex ?? ''
          paint()
        }
        return true
      },
      destroy: () => dom.removeEventListener('click', click),
    }
  }
}

export const MATH_EVENT = 'muc:edit-math'
export type MathEditDetail = { kind: 'inline' | 'block'; pos: number; latex: string }
const openMath = (kind: MathEditDetail['kind']) => (node: { attrs: { latex?: string } }, pos: number) =>
  window.dispatchEvent(new CustomEvent<MathEditDetail>(MATH_EVENT, { detail: { kind, pos, latex: node.attrs.latex ?? '' } }))

/** history: false khi trình soạn gắn với Y.Doc (Collaboration có hoàn tác riêng) */
export function buildExtensions(editable = true, opts: { history?: boolean } = {}) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false,
      ...(opts.history === false ? { undoRedo: false as const } : null),
      link: { openOnClick: !editable, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: true }),
    TextStyle,
    Color,
    Image.configure({ allowBase64: true }),
    Table.configure({ resizable: editable, cellMinWidth: 72, HTMLAttributes: { class: 'doc-table' } }),
    TableRow,
    TableHeader,
    TableCell,
    DetailsMd.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
    DetailsSummary,
    DetailsContent,
    // chấm trạng thái chỉ cho người viết; trang công khai chỉ tô cú pháp chỗ trống
    CardMarks.configure({ status: editable }),
    CodeBlockLowlight.extend({
      addNodeView() {
        return ReactNodeViewRenderer(CodeBlockView)
      },
    }).configure({ lowlight, defaultLanguage: null }),
    InlineMath.extend({ addNodeView: () => lazyMathView('inline', editable ? openMath('inline') : undefined) }),
    BlockMath.extend({ addNodeView: () => lazyMathView('block', editable ? openMath('block') : undefined) }),
    ...(editable
      ? [
          BlockKeys,
          AudioBridge,
          Placeholder.configure({
            includeChildren: false,
            placeholder: ({ node, editor: ed, pos }) => {
              if (node.type.name === 'heading') return 'Tiêu đề'
              if (node.type.name === 'detailsSummary') {
                const parent = ed.state.doc.resolve(pos).parent
                return parent.attrs.card ? 'Mặt trước: câu hỏi cần nhớ' : 'Tiêu đề khối thu gọn'
              }
              if (ed.isEmpty) return 'Bắt đầu viết, hoặc gõ “/” để chèn khối, “@” để nhắc tới trang khác…'
              return 'Gõ “/” để chèn khối'
            },
          }),
        ]
      : []),
    InkBlockMd,
    PageLinkMd,
    CalloutMd,
    PageMention,
    AudioBlock,
    AudioStamp,
  ]
}
