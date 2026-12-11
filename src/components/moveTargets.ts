/* "Chuyển đến…": các thư mục có thể nhận một trang (thuần, để test).
 * Bỏ chính nó và mọi thứ bên trong nó (không thả thư mục vào con của nó); thư mục cha hiện tại → "đang ở đây". */

export interface TreeNode {
  id: string
  parentId: string | null
  kind: string
  title: string
  trashed?: 0 | 1
  deleted?: 0 | 1
}

export interface MoveTarget {
  id: string
  /** tên các thư mục từ gốc tới thư mục này (để phân biệt hai thư mục trùng tên) */
  path: string[]
  space: boolean
  here: boolean
}

export function moveTargets(pageId: string, pages: readonly TreeNode[], spaces: ReadonlySet<string>, name: (p: TreeNode) => string = (p) => p.title): MoveTarget[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const me = byId.get(pageId)
  const kids = new Map<string, string[]>()
  for (const p of pages) if (p.parentId) kids.set(p.parentId, [...(kids.get(p.parentId) ?? []), p.id])
  const inside = new Set<string>()
  for (const stack = [pageId]; stack.length; ) {
    const id = stack.pop()!
    if (inside.has(id)) continue
    inside.add(id)
    stack.push(...(kids.get(id) ?? []))
  }
  const pathOf = (p: TreeNode) => {
    const out: string[] = []
    const seen = new Set<string>()
    for (let cur: TreeNode | undefined = p; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      seen.add(cur.id)
      out.unshift(name(cur))
    }
    return out
  }
  return pages
    .filter((p) => p.kind === 'folder' && !p.trashed && !p.deleted && !inside.has(p.id))
    .map((p) => ({ id: p.id, path: pathOf(p), space: spaces.has(p.id), here: me?.parentId === p.id }))
    .sort((a, b) => Number(b.space) - Number(a.space) || a.path.join('/').localeCompare(b.path.join('/'), 'vi'))
}
