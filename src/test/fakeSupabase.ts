/* Máy chủ Supabase giả trong bộ nhớ — chỉ đủ phần bộ máy đồng bộ dùng.
 * Mô phỏng đúng các luật phía máy chủ trong supabase/migrations:
 *  - trigger sync_guard: bỏ qua lặng lẽ bản gửi lên có rev nhỏ hơn, gán server_updated_at tăng dần
 *  - RLS: mỗi người chỉ thấy / xoá được hàng của mình
 *  - page_updates: khoá chính (user_id, id), chỉ thêm vào trang của mình, upsert ignoreDuplicates = bỏ qua hàng đã có */

type Row = Record<string, unknown>
type Err = { code?: string; message: string }
type Result = { data: unknown; error: Err | null }

const GUARDED = new Set(['pages', 'page_contents', 'files', 'items'])
/** Bảng chỉ thêm, đóng dấu server_updated_at nhưng không có rev */
const STAMPED = new Set(['page_updates'])
/** Khoá chính gồm cả user_id */
const keyOf = (name: string, row: Row) => (name === 'page_updates' ? `${row.user_id}|${row.id}` : (row.id as string))

export class FakeServer {
  tables = new Map<string, Map<string, Row>>()
  storage = new Map<string, Blob>()
  /** Bảng chưa tạo (chưa chạy migration) */
  missing = new Set<string>()
  /** Lỗi trả về cho lần gọi kế tiếp khớp bảng + thao tác */
  failures: { table: string; op: string; error: Err }[] = []
  /** Mọi thao tác, để kiểm tra đã gọi gì */
  log: string[] = []
  uid = ''
  /** Chạy trước mỗi truy vấn bảng — để chen thao tác vào giữa lúc đồng bộ */
  beforeOp: ((table: string, op: string) => void | Promise<void>) | null = null
  private clock = Date.parse('2026-12-01T00:00:00.000Z')

  reset() {
    this.tables.clear()
    this.storage.clear()
    this.missing.clear()
    this.failures = []
    this.log = []
    this.uid = ''
    this.beforeOp = null
  }

  table(name: string) {
    let t = this.tables.get(name)
    if (!t) this.tables.set(name, (t = new Map()))
    return t
  }

  rows(name: string) {
    return [...this.table(name).values()]
  }

  get(name: string, id: string) {
    return this.table(name).get(id) ?? this.rows(name).find((r) => r.id === id)
  }

  failNext(table: string, op: string, error: Err = { message: 'Máy chủ lỗi (giả lập)' }) {
    this.failures.push({ table, op, error })
  }

  tick() {
    this.clock += 1
    return new Date(this.clock).toISOString()
  }

  /** Ghi một hàng như PostgreSQL + trigger sync_guard */
  write(name: string, row: Row) {
    const t = this.table(name)
    const key = keyOf(name, row)
    const old = t.get(key)
    if (GUARDED.has(name) && old && Number(row.rev) < Number(old.rev)) return
    const next: Row = { ...old, ...row }
    if (old) next.user_id = old.user_id
    if (GUARDED.has(name) || STAMPED.has(name)) next.server_updated_at = this.tick()
    t.set(key, next)
  }

  takeFailure(table: string, op: string): Err | null {
    const i = this.failures.findIndex((f) => f.table === table && f.op === op)
    if (i < 0) return null
    return this.failures.splice(i, 1)[0].error
  }

  client() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const server = this
    const channel = { on: () => channel, subscribe: () => channel }
    return {
      from: (name: string) => new Query(server, name),
      channel: () => channel,
      removeChannel: async () => 'ok',
      rpc: async () => ({ data: null, error: null }),
      storage: {
        from: (bucket: string) => ({
          upload: async (path: string, blob: Blob) => {
            const error = server.takeFailure(`storage:${bucket}`, 'upload')
            if (error) return { data: null, error }
            server.log.push(`upload ${path}`)
            server.storage.set(path, blob)
            return { data: { path }, error: null }
          },
          remove: async (paths: string[]) => {
            server.log.push(`remove ${paths.join(',')}`)
            for (const p of paths) server.storage.delete(p)
            return { data: [], error: null }
          },
          download: async (path: string) => {
            const b = server.storage.get(path)
            return b ? { data: b, error: null } : { data: null, error: { message: 'Object not found' } }
          },
        }),
      },
    }
  }
}

type Filter = (r: Row) => boolean

class Query implements PromiseLike<Result> {
  private op: 'select' | 'upsert' | 'insert' | 'delete' = 'select'
  private payload: Row[] = []
  private filters: Filter[] = []
  private orderBy: { col: string; asc: boolean }[] = []
  private max = Infinity
  private offset = 0
  private one = false
  private ignoreDuplicates = false

  constructor(
    private server: FakeServer,
    private name: string,
  ) {}

  select() {
    return this
  }
  upsert(rows: Row | Row[], opts: { ignoreDuplicates?: boolean } = {}) {
    this.op = 'upsert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    this.ignoreDuplicates = !!opts.ignoreDuplicates
    return this
  }
  insert(rows: Row | Row[]) {
    this.op = 'insert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    return this
  }
  delete() {
    this.op = 'delete'
    return this
  }
  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v)
    return this
  }
  gt(col: string, v: string | number) {
    this.filters.push((r) => (r[col] as string | number) > v)
    return this
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]))
    return this
  }
  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orderBy.push({ col, asc: opts.ascending !== false })
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  range(from: number, to: number) {
    this.offset = from
    this.max = to - from + 1
    return this
  }
  single() {
    this.one = true
    return this
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve()
      .then(() => this.server.beforeOp?.(this.name, this.op))
      .then(() => this.run())
      .then(ok, fail)
  }

  private run(): Result {
    const s = this.server
    s.log.push(`${this.op} ${this.name}${this.payload.length ? ` ×${this.payload.length}` : ''}`)
    if (s.missing.has(this.name)) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${this.name}' in the schema cache` } }
    const failure = s.takeFailure(this.name, this.op)
    if (failure) return { data: null, error: failure }

    // RLS: chỉ thấy hàng của chính mình (bảng packs công khai thì bỏ qua)
    const mine: Filter = (r) => this.name === 'packs' || r.user_id === s.uid
    const t = s.table(this.name)

    if (this.op === 'upsert' || this.op === 'insert') {
      for (const row of this.payload) {
        const full = { user_id: s.uid, ...row }
        const old = t.get(keyOf(this.name, full))
        if (old && !mine(old)) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } }
        if (this.name === 'page_updates') {
          const page = s.table('pages').get((full as Row).page_id as string)
          if (full.user_id !== s.uid || !page || page.user_id !== s.uid) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "page_updates"' } }
        }
        if (old && this.ignoreDuplicates) continue
        s.write(this.name, full)
      }
      return { data: null, error: null }
    }

    let rows = [...t.values()].filter(mine).filter((r) => this.filters.every((f) => f(r)))
    if (this.op === 'delete') {
      for (const r of rows) t.delete(keyOf(this.name, r))
      return { data: null, error: null }
    }
    for (const { col, asc } of [...this.orderBy].reverse()) {
      rows = rows.sort((a, b) => {
        const x = a[col] as string | number
        const y = b[col] as string | number
        return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1)
      })
    }
    rows = rows.slice(this.offset, this.offset + this.max).map((r) => structuredClone(r))
    if (this.one) return rows.length ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
    return { data: rows, error: null }
  }
}

export const server = new FakeServer()
