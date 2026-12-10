/// <reference lib="webworker" />
import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { parseApkg } from './anki'

/* Đọc gói Anki ngoài luồng giao diện: giải nén + SQLite (sql.js, WASM) có thể mất vài giây với bộ lớn */

self.onmessage = async (e: MessageEvent<{ bytes: Uint8Array; name: string }>) => {
  try {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl })
    const plan = parseApkg(e.data.bytes, SQL, e.data.name)
    const transfer = Object.values(plan.media).map((m) => m.data.buffer as ArrayBuffer)
    ;(self as unknown as Worker).postMessage({ ok: true, plan }, [...new Set(transfer)])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
