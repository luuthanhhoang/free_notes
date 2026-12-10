import { unzip, unzipSync } from 'fflate'
import type { ImportPlan, ImportSource } from './model'
import { looksLikeNotion, planMarkdown, planNotion, type InFile } from './notes'

/* Từ tệp người dùng chọn → kế hoạch nhập. Anki đọc trong worker; Notion/Markdown giải nén bằng fflate
 * (tự chạy trong worker của fflate) rồi đọc Markdown từng tệp, nhường giao diện giữa chừng. */

export interface LoadOpts {
  signal?: AbortSignal
  onProgress?: (done: number, total: number, label: string) => void
}

const abortErr = () => new DOMException('Đã huỷ', 'AbortError')

function unzipAsync(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((res) => {
    try {
      unzip(bytes, (err, out) => (err ? res(unzipSync(bytes)) : res(out)))
    } catch {
      res(unzipSync(bytes))
    }
  })
}

const relPath = (f: File) => ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/')

/** Đọc các tệp đã chọn; tệp .zip (kể cả zip lồng zip như bản xuất Notion mới) được giải nén */
export async function readInputs(files: File[], opts: LoadOpts = {}): Promise<InFile[]> {
  const out: InFile[] = []
  const addZip = async (bytes: Uint8Array, prefix: string, depth: number) => {
    const entries = await unzipAsync(bytes)
    for (const [name, data] of Object.entries(entries)) {
      if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue
      if (/\.zip$/i.test(name) && depth < 2) await addZip(data, prefix, depth + 1)
      else out.push({ path: prefix + name, data })
    }
  }
  let i = 0
  for (const f of files) {
    if (opts.signal?.aborted) throw abortErr()
    opts.onProgress?.(i++, files.length, 'Đang đọc tệp')
    const data = new Uint8Array(await f.arrayBuffer())
    if (/\.zip$/i.test(f.name)) await addZip(data, '', 0)
    else out.push({ path: relPath(f), data })
  }
  return out
}

export async function planAnki(file: File, opts: LoadOpts = {}): Promise<ImportPlan> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  opts.onProgress?.(0, 1, 'Đang đọc bộ thẻ Anki')
  const worker = new Worker(new URL('./anki.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<ImportPlan>((res, rej) => {
      opts.signal?.addEventListener('abort', () => rej(abortErr()), { once: true })
      worker.onmessage = (e: MessageEvent<{ ok: true; plan: ImportPlan } | { ok: false; error: string }>) =>
        e.data.ok ? res(e.data.plan) : rej(new Error(e.data.error))
      worker.onerror = (e) => rej(new Error(e.message || 'Không đọc được tệp Anki.'))
      worker.postMessage({ bytes, name: file.name }, [bytes.buffer])
    })
  } finally {
    worker.terminate()
  }
}

export async function planFiles(source: ImportSource, files: File[], opts: LoadOpts = {}): Promise<ImportPlan> {
  if (source === 'anki') {
    const f = files.find((x) => /\.(apkg|colpkg)$/i.test(x.name)) ?? files[0]
    if (!f) throw new Error('Chưa chọn tệp.')
    return planAnki(f, opts)
  }
  const inputs = await readInputs(files, opts)
  const { markdownToDoc } = await import('@/editor/markdown')
  const title = files.length === 1 ? files[0].name.replace(/\.(zip|md|markdown)$/i, '') : source === 'notion' ? 'Notion' : 'Markdown'
  const p = { mdToDoc: markdownToDoc, title, signal: opts.signal, onProgress: (d: number, t: number) => opts.onProgress?.(d, t, 'Đang đọc trang') }
  // Notion hay Markdown: tự nhận theo tên tệp có mã băm 32 ký tự của Notion
  return looksLikeNotion(inputs) ? planNotion(inputs, p) : planMarkdown(inputs, p)
}
