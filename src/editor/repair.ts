import { Fragment, Mark, type Node as PMNode, type NodeType, type Schema } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'

/* Sửa JSON nội dung trang cho khớp lược đồ trình soạn mà không làm mất chữ.
 *
 * `schema.nodeFromJSON` không kiểm nội dung: nút sai chỗ (xuống dòng trong tiêu đề khối thu gọn, bảng trong tiêu đề…)
 * lọt vào Y.Doc rồi y-prosemirror lặng lẽ bỏ cả khối khi đọc ra → trang trống. Ở đây dựng lại cây từ dưới lên,
 * mỗi nút sai được đổi sang dạng gần nhất còn hợp lệ (bọc, tách ra ngoài, hoặc đổi thành chữ thuần), và ghi lại
 * từng chỗ đã sửa. Chỉ ghi loại khối, không ghi chữ của người dùng (nhật ký lỗi không chứa nội dung riêng tư).
 *
 * Tệp này dùng prosemirror-model → chỉ nạp chậm qua `./validate`. */

export interface RepairResult {
  /** JSON hợp lệ (chính đối tượng đầu vào nếu không phải sửa gì) */
  doc: JSONContent
  node: PMNode
  /** Mô tả ngắn từng chỗ đã sửa; rỗng = nội dung vốn hợp lệ */
  fixes: string[]
}

const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

export function repairDoc(schema: Schema, json: unknown): RepairResult {
  const input = (json && typeof json === 'object' ? json : EMPTY_DOC) as JSONContent
  try {
    const node = schema.nodeFromJSON(input)
    // nodeFromJSON không kiểm nội dung — check() mới bắt được nút sai chỗ
    node.check()
    if (node.type === schema.topNodeType) return { doc: input, node, fixes: [] }
  } catch {
    /* sửa bên dưới */
  }
  const fixes: string[] = []
  const root: JSONContent = input.type === schema.topNodeType.name ? input : { type: schema.topNodeType.name, content: [input] }
  if (root !== input) fixes.push(`Bọc nội dung gốc “${input.type ?? '?'}” vào trang`)
  const kids = (Array.isArray(root.content) ? root.content : []).flatMap((c) => build(schema, c, fixes))
  let node: PMNode | null = null
  try {
    node = fit(schema, schema.topNodeType, root.attrs, kids, [], fixes)
    node?.check()
  } catch {
    node = null
  }
  if (!node) {
    // Phương án cuối: mỗi khối gốc thành một đoạn chữ thuần — mất định dạng nhưng không mất chữ
    fixes.push('Dựng lại trang từ chữ thuần')
    node = schema.topNodeType.createAndFill(null, plainParagraphs(schema, Array.isArray(root.content) ? root.content : []))!
  }
  return { doc: node.toJSON() as JSONContent, node, fixes }
}

/** Chữ thuần của cả cây JSON (để kiểm không mất chữ) */
export function jsonText(n: JSONContent | undefined): string {
  if (!n || typeof n !== 'object') return ''
  return (typeof n.text === 'string' ? n.text : '') + (Array.isArray(n.content) ? n.content.map(jsonText).join('') : '')
}

/* ---------- Dựng từ dưới lên ---------- */

function build(schema: Schema, j: JSONContent, fixes: string[]): PMNode[] {
  if (!j || typeof j !== 'object' || typeof j.type !== 'string') {
    fixes.push('Bỏ nút không có loại')
    return []
  }
  if (j.type === 'text') {
    if (typeof j.text !== 'string') {
      fixes.push('Bỏ nút chữ hỏng')
      return []
    }
    if (!j.text) return [] // chữ rỗng: ProseMirror không cho, không mất gì
    return [schema.text(j.text, marksOf(schema, j.marks, fixes))]
  }
  const kids = (Array.isArray(j.content) ? j.content : []).flatMap((c) => build(schema, c, fixes))
  const type = schema.nodes[j.type]
  if (!type) {
    // Khối của bản app khác / trình nhập lạ: giữ phần bên trong, bỏ vỏ
    fixes.push(`Bỏ loại khối lạ “${j.type}”`)
    if (!kids.length && typeof j.text === 'string' && j.text) return [schema.text(j.text)]
    return kids
  }
  const marks = marksOf(schema, j.marks, fixes)
  const node = fit(schema, type, j.attrs, kids, marks, fixes)
  if (node) return [node]
  // Không dựng được nút này: trả phần bên trong cho nút cha xếp lại
  fixes.push(`Tách nội dung của “${type.name}” không hợp lệ`)
  if (type.isLeaf) {
    const t = leafText(type, j)
    return t ? [schema.text(t)] : []
  }
  return kids
}

function marksOf(schema: Schema, raw: unknown, fixes: string[]): readonly Mark[] {
  if (!Array.isArray(raw) || !raw.length) return Mark.none
  let out: readonly Mark[] = Mark.none
  for (const m of raw) {
    const t = m && typeof m === 'object' ? (m as { type?: unknown }).type : undefined
    if (typeof t !== 'string' || !schema.marks[t]) {
      fixes.push(`Bỏ định dạng lạ “${String(t)}”`)
      continue
    }
    try {
      const mark = schema.markFromJSON(m)
      // addToSet bỏ định dạng loại trừ nhau (vd mã + đậm) thay vì để cả nút chữ thành sai
      const next = mark.addToSet(out)
      if (next.length <= out.length && !mark.isInSet(out)) fixes.push(`Bỏ định dạng “${t}” xung đột`)
      out = next
    } catch {
      fixes.push(`Bỏ định dạng hỏng “${t}”`)
    }
  }
  return out
}

/** Tạo nút `type` từ các con đã dựng; con sai chỗ được sắp lại. null nếu không thể. */
function fit(schema: Schema, type: NodeType, attrs: JSONContent['attrs'], kids: PMNode[], marks: readonly Mark[], fixes: string[]): PMNode | null {
  const tryMake = (a: JSONContent['attrs'] | null, content: PMNode[]): PMNode | null => {
    try {
      const n = type.create(a, content, marks)
      n.check()
      return n
    } catch {
      /* thử cách khác */
    }
    try {
      const n = type.createAndFill(a, content, marks)
      n?.check()
      if (n) fixes.push(`Bổ sung phần bắt buộc của “${type.name}”`)
      return n
    } catch {
      return null
    }
  }
  const direct = tryMake(attrs, kids)
  if (direct) return direct
  const arranged = type.inlineContent ? inlineFit(schema, type, kids, fixes) : blockFit(schema, type, kids, fixes)
  const made = tryMake(attrs, arranged)
  if (made) return made
  const plain = tryMake(null, arranged)
  if (plain) {
    fixes.push(`Đặt lại thuộc tính của “${type.name}”`)
    return plain
  }
  return null
}

const leafText = (type: NodeType, j?: JSONContent) => {
  const spec = type.spec.leafText
  if (spec && j) {
    try {
      return spec(type.create(j.attrs))
    } catch {
      return ''
    }
  }
  return type.name === 'hardBreak' ? ' ' : ''
}

/** Chữ của một nút bất kỳ (khối con nối bằng khoảng trắng) */
function textOf(n: PMNode): string {
  if (n.isText) return n.text ?? ''
  if (n.isLeaf) return n.type.spec.leafText ? n.type.spec.leafText(n) : n.type.name === 'hardBreak' ? ' ' : ''
  return n.textBetween(0, n.content.size, ' ', (leaf) => (leaf.type.spec.leafText ? leaf.type.spec.leafText(leaf) : leaf.type.name === 'hardBreak' ? ' ' : ''))
}

/** Khối chỉ nhận nội dung dòng (đoạn, tiêu đề, tiêu đề khối thu gọn `text*`…) */
function inlineFit(schema: Schema, type: NodeType, kids: PMNode[], fixes: string[]): PMNode[] {
  const out: PMNode[] = []
  let match = type.contentMatch
  for (const k of kids) {
    let n = k
    if (n.isInline && n.marks.some((m) => !type.allowsMarkType(m.type))) {
      n = n.mark(n.marks.filter((m) => type.allowsMarkType(m.type)))
      fixes.push(`Bỏ định dạng không dùng được trong “${type.name}”`)
    }
    const next = n.isInline ? match.matchType(n.type) : null
    if (next) {
      out.push(n)
      match = next
      continue
    }
    // Nút sai chỗ → chữ thuần (giữ định dạng nếu được)
    const t = textOf(n)
    fixes.push(`Đổi “${n.type.name}” trong “${type.name}” thành chữ`)
    if (!t) continue
    const keep = n.isText ? n.marks.filter((m) => type.allowsMarkType(m.type)) : Mark.none
    const tn = schema.text(t, keep)
    const tm = match.matchType(schema.nodes.text)
    if (tm) {
      out.push(tn)
      match = tm
    }
  }
  // gộp khoảng trắng đôi do đổi xuống dòng thành dấu cách
  return Fragment.fromArray(out).content as PMNode[]
}

/** Khối chứa khối (trang, danh sách, ô bảng, khối thu gọn…) */
function blockFit(schema: Schema, type: NodeType, kids: PMNode[], fixes: string[]): PMNode[] {
  const para = schema.nodes.paragraph
  // gom nội dung dòng nằm lẻ ở cấp khối thành đoạn
  const queue: PMNode[] = []
  let run: PMNode[] = []
  const flush = () => {
    if (!run.length) return
    fixes.push(`Bọc chữ lẻ trong “${type.name}” vào đoạn`)
    const p = para ? (para.createAndFill(null, inlineFit(schema, para, run, fixes)) ?? null) : null
    if (p) queue.push(p)
    run = []
  }
  for (const k of kids) {
    if (k.isInline && !type.contentMatch.matchType(k.type)) run.push(k)
    else {
      flush()
      queue.push(k)
    }
  }
  flush()

  const out: PMNode[] = []
  let match = type.contentMatch
  while (queue.length) {
    const k = queue.shift()!
    const next = match.matchType(k.type)
    if (next) {
      out.push(k)
      match = next
      continue
    }
    const fill = match.fillBefore(Fragment.from(k))
    if (fill) {
      fixes.push(`Bổ sung khối bắt buộc trước “${k.type.name}” trong “${type.name}”`)
      fill.forEach((f) => out.push(f))
      match = match.matchFragment(fill)!
      out.push(k)
      match = match.matchType(k.type)!
      continue
    }
    const wrap = match.findWrapping(k.type)
    if (wrap?.length) {
      let inner: PMNode | null = k
      for (let i = wrap.length - 1; i >= 0 && inner; i--) inner = wrap[i].createAndFill(null, inner)
      const m = inner && match.matchType(inner.type)
      if (inner && m) {
        fixes.push(`Bọc “${k.type.name}” trong “${wrap.map((w) => w.name).join(' › ')}”`)
        out.push(inner)
        match = m
        continue
      }
    }
    fixes.push(`Tách “${k.type.name}” không được đặt trong “${type.name}”`)
    if (k.isTextblock || k.isLeaf) {
      // khối chữ / khối lá không hợp chỗ → đoạn chữ thuần (nếu đoạn hợp chỗ)
      const t = textOf(k)
      if (t && para && (match.matchType(para) || match.findWrapping(para))) queue.unshift(para.create(null, schema.text(t)))
    } else {
      // khối chứa khối: đưa các con ra ngoài, xét lại từng con
      const inner: PMNode[] = []
      k.forEach((c) => inner.push(c))
      queue.unshift(...inner)
    }
  }
  const end = match.fillBefore(Fragment.empty, true)
  end?.forEach((f) => out.push(f))
  return out
}

/** Phương án cuối: mỗi khối gốc thành một đoạn chữ thuần */
function plainParagraphs(schema: Schema, blocks: JSONContent[]): PMNode[] {
  const para = schema.nodes.paragraph
  return blocks
    .map(jsonText)
    .filter(Boolean)
    .map((t) => para.create(null, schema.text(t)))
}
