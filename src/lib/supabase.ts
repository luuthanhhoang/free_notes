import type { SupabaseClient, User } from '@supabase/supabase-js'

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

/** false khi chưa cấu hình máy chủ → ứng dụng chạy chế độ chỉ-trên-máy */
export const cloudEnabled = Boolean(url && key)

/** Client Supabase — gói riêng (~230 kB), nạp lười bằng loadSupabase().
 *  null cho tới khi nạp xong (hoặc khi chưa cấu hình máy chủ). Là live binding: đọc lại sau khi nạp sẽ thấy client. */
export let supabase: SupabaseClient | null = null
let loading: Promise<SupabaseClient | null> | null = null

/** Nạp client Supabase (một lần); null nếu chưa cấu hình máy chủ */
export function loadSupabase(): Promise<SupabaseClient | null> {
  if (!cloudEnabled) return Promise.resolve(null)
  return (loading ??= import('./supabaseClient').then((m) => (supabase = m.createSupabase(url!, key!))))
}

const authCallback = () => /[?&](code|error|error_description)=/.test(location.search) || /(access_token|error|type)=/.test(location.hash)

/** Người dùng của phiên đã lưu trên máy, đọc thẳng localStorage (khoá mặc định của supabase-js), không cần nạp Supabase.
 *  Chỉ khi máy này đã đồng bộ tài khoản đó ít nhất một lần (`fn:synced:<id>`): kho trên máy đã có dữ liệu,
 *  nên vẽ app ngay được mà không lo tạo trang chào mừng trùng trước lần đồng bộ đầu.
 *  null → phải chờ Supabase (khách, vừa bấm liên kết đăng nhập, máy mới). Phiên hết hạn / bị thu hồi: Supabase nạp xong sẽ báo và app chuyển về khách như cũ. */
export function cachedUser(): User | null {
  if (!cloudEnabled) return null
  try {
    if (authCallback()) return null
    const raw = localStorage.getItem(`sb-${new URL(url!).hostname.split('.')[0]}-auth-token`)
    const u = raw ? (JSON.parse(raw) as { user?: User } | null)?.user : null
    return u?.id && localStorage.getItem(`fn:synced:${u.id}`) ? u : null
  } catch {
    return null
  }
}

/** Có thể đang đăng nhập (còn phiên lưu trên máy) hoặc vừa quay về từ liên kết đăng nhập / đặt lại mật khẩu.
 *  false → chắc chắn là khách, không cần chờ Supabase mới vẽ app. */
export function maybeSignedIn(): boolean {
  if (!cloudEnabled) return false
  try {
    if (authCallback()) return true
    for (let i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i) ?? '')) return true
    return false
  } catch {
    return true
  }
}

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
