import { createClient } from '@supabase/supabase-js'

/* Tách gói: chỉ nạp qua loadSupabase() trong lib/supabase.ts */
export const createSupabase = (url: string, key: string) =>
  createClient(url, key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    realtime: { params: { eventsPerSecond: 5 } },
  })
