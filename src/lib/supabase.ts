import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** Chỉ giữ phần gốc https://<ref>.supabase.co — phòng khi dán nhầm địa chỉ "API URL" có đuôi /rest/v1/ */
function projectOrigin(raw: string | undefined) {
  if (!raw) return undefined
  try {
    return new URL(raw.trim()).origin
  } catch {
    return undefined
  }
}

const url = projectOrigin(import.meta.env.VITE_SUPABASE_URL as string | undefined)
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** null khi chưa cấu hình máy chủ → ứng dụng chạy chế độ chỉ-trên-máy */
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        realtime: { params: { eventsPerSecond: 5 } },
      })
    : null

export const cloudEnabled = supabase !== null

export type OAuthProvider = 'google' | 'github' | 'apple' | 'azure'
export const oauthProviders: OAuthProvider[] = ((import.meta.env.VITE_AUTH_PROVIDERS as string | undefined) ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean) as OAuthProvider[]

/** Thông báo lỗi Supabase → tiếng Việt dễ hiểu */
export function authErrorText(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err)
  const code = (err as { code?: string })?.code ?? ''
  const map: [RegExp | string, string][] = [
    ['invalid_credentials', 'Email hoặc mật khẩu không đúng.'],
    [/Invalid login credentials/i, 'Email hoặc mật khẩu không đúng.'],
    ['email_not_confirmed', 'Email chưa được xác nhận. Hãy mở thư xác nhận trong hộp thư của bạn.'],
    [/Email not confirmed/i, 'Email chưa được xác nhận. Hãy mở thư xác nhận trong hộp thư của bạn.'],
    ['user_already_exists', 'Email này đã có tài khoản. Hãy đăng nhập.'],
    [/already registered/i, 'Email này đã có tài khoản. Hãy đăng nhập.'],
    ['weak_password', 'Mật khẩu quá yếu. Dùng ít nhất 8 ký tự, có chữ và số.'],
    [/Password should be/i, 'Mật khẩu quá yếu. Dùng ít nhất 8 ký tự, có chữ và số.'],
    ['over_email_send_rate_limit', 'Đã gửi quá nhiều email. Hãy thử lại sau ít phút.'],
    [/rate limit/i, 'Thao tác quá nhanh. Hãy thử lại sau ít phút.'],
    ['same_password', 'Mật khẩu mới phải khác mật khẩu cũ.'],
    ['validation_failed', 'Thông tin chưa hợp lệ. Hãy kiểm tra lại email.'],
    [/provider is not enabled/i, 'Cách đăng nhập này chưa được bật trên máy chủ.'],
    [/Failed to fetch|NetworkError/i, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'],
  ]
  for (const [k, v] of map) {
    if (typeof k === 'string' ? code === k : k.test(msg)) return v
  }
  return msg || 'Đã có lỗi xảy ra. Hãy thử lại.'
}
