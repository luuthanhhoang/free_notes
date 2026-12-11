import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { probeServer, reportGap, resetServerGaps, serverGaps } from './serverHealth'
import { clearLog, readLog } from '@/lib/errorLog'

type Res = { error: { code?: string; message?: string } | null }
/** Supabase giả: bảng / cột / hàm nào thiếu thì trả mã lỗi PostgREST tương ứng */
function fakeSb(missing: { tables?: string[]; columns?: string[]; rpcs?: string[] }): SupabaseClient {
  const ok: Res = { error: null }
  return {
    from: (t: string) => ({
      select: (col: string) => ({
        limit: async (): Promise<Res> =>
          missing.tables?.includes(t)
            ? { error: { code: 'PGRST205', message: `Could not find the table 'public.${t}'` } }
            : missing.columns?.includes(`${t}.${col}`)
              ? { error: { code: '42703', message: `column ${t}.${col} does not exist` } }
              : ok,
      }),
    }),
    rpc: async (fn: string): Promise<Res> => (missing.rpcs?.includes(fn) ? { error: { code: 'PGRST202', message: 'Could not find the function' } } : ok),
  } as unknown as SupabaseClient
}

beforeEach(() => {
  resetServerGaps()
  clearLog()
})

describe('phát hiện máy chủ thiếu migration', () => {
  it('máy chủ đủ: không báo gì', async () => {
    await probeServer(fakeSb({}))
    expect(serverGaps()).toEqual([])
    expect(readLog()).toEqual([])
  })

  it('thiếu hàm chia sẻ cây, bảng page_updates và cột y_rev → báo đúng tệp, ghi nhật ký', async () => {
    await probeServer(fakeSb({ tables: ['page_updates'], columns: ['page_contents.y_rev'], rpcs: ['is_shared_page'] }))
    expect(new Set(serverGaps())).toEqual(new Set(['pageUpdates', 'yRev', 'shareTree']))
    expect(readLog().map((e) => e.msg).join('\n')).toContain('20261219000000_share_tree.sql')
  })

  it('lỗi mạng không bị coi là thiếu migration', async () => {
    const sb = { from: () => ({ select: () => ({ limit: async () => Promise.reject(new Error('offline')) }) }), rpc: async () => Promise.reject(new Error('offline')) }
    await probeServer(sb as unknown as SupabaseClient)
    expect(serverGaps()).toEqual([])
  })

  it('bộ máy đồng bộ báo thiếu loại dữ liệu → chỉ báo một lần', () => {
    reportGap('itemKinds')
    reportGap('itemKinds')
    expect(serverGaps()).toEqual(['itemKinds'])
    expect(readLog()).toHaveLength(1)
  })
})
