import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import Dexie from 'dexie'
import type { Session, User } from '@supabase/supabase-js'
import { cachedUser, cloudEnabled, loadSupabase, maybeSignedIn, type OAuthProvider } from '@/lib/supabase'
import { GUEST_DB, currentDbName, dbNameFor, switchDatabase } from '@/db'
import { navigate } from '@/lib/router'
import { afterLoad } from '@/lib/idle'
import { beginFirstSync, firstSync, getSyncState, subscribeSync } from './state'

/** Bộ máy đồng bộ: nạp lười (chỉ cần khi đã có Supabase) */
const engine = () => import('./engine')

export interface Profile {
  display_name: string
  avatar_url: string
}

interface AuthCtx {
  ready: boolean
  user: User | null
  profile: Profile | null
  /** tên kho cục bộ hiện tại — đổi khi đổi tài khoản */
  dbName: string
  /** đang ở luồng đặt lại mật khẩu (sau khi bấm link trong email) */
  recovering: boolean
  refreshProfile: () => Promise<void>
  signOut: (opts?: { force?: boolean }) => Promise<{ ok: boolean; pending?: number }>
}

const Ctx = createContext<AuthCtx>({
  ready: true,
  user: null,
  profile: null,
  dbName: GUEST_DB,
  recovering: false,
  refreshProfile: async () => {},
  signOut: async () => ({ ok: true }),
})

export const useAuth = () => useContext(Ctx)
export const useSync = () => useSyncExternalStore(subscribeSync, getSyncState)

export function AuthProvider({ children }: { children: ReactNode }) {
  // Vẽ app ngay, không chờ Supabase (~57 kB gzip):
  //  - khách (không còn phiên trên máy, không vừa bấm liên kết đăng nhập): Supabase nạp sau ở nền;
  //  - đã đăng nhập và máy này từng đồng bộ (cachedUser): mở kho của tài khoản ngay, Supabase nạp sau lần vẽ đầu rồi mới bắt đầu đồng bộ.
  // Còn lại (vừa bấm liên kết đăng nhập, máy mới đăng nhập) vẫn chờ phiên như trước.
  const [cached] = useState(() => {
    const u = cachedUser()
    if (u) {
      switchDatabase(dbNameFor(u.id))
      // ai chờ lần đồng bộ đầu (trang chào mừng, chuyển trang sang Yjs) vẫn chờ như khi phải đợi phiên
      beginFirstSync()
    }
    return u
  })
  const [ready, setReady] = useState(() => !!cached || !maybeSignedIn())
  const [user, setUser] = useState<User | null>(cached)
  const [profile, setProfile] = useState<Profile | null>(() => (cached ? metaProfile(cached) : null))
  const [dbName, setDbName] = useState(currentDbName)
  const [recovering, setRecovering] = useState(false)
  const uidRef = useRef<string | null>(cached?.id ?? null)
  /** đã nhận phiên thật từ Supabase (lần đầu thì phải bắt đầu đồng bộ dù tài khoản trùng với phiên đọc từ máy) */
  const confirmed = useRef(false)

  const loadProfile = useCallback(async (u: User | null) => {
    if (!cloudEnabled || !u) return setProfile(null)
    // Hiện ngay thông tin có sẵn trong phiên, rồi cập nhật từ bảng profiles
    setProfile((p) => p ?? metaProfile(u))
    const supabase = (await loadSupabase())!
    const { data } = await supabase.from('profiles').select('display_name, avatar_url').eq('id', u.id).maybeSingle()
    if (data) setProfile(data)
  }, [])

  const apply = useCallback(
    (session: Session | null) => {
      const u = session?.user ?? null
      const uid = u?.id ?? null
      // Không làm mới được phiên vì mất mạng: supabase-js vẫn giữ phiên trên máy → giữ kho của tài khoản (ghi chú vẫn mở được),
      // chưa đồng bộ; có mạng lại supabase-js tự làm mới phiên và báo về đây. Phiên bị thu hồi / đăng xuất thì đã bị xoá khỏi máy.
      if (!u && uidRef.current && cachedUser()?.id === uidRef.current) return
      setUser(u)
      const first = !confirmed.current
      confirmed.current = true
      if (uid === uidRef.current) {
        // phiên đọc từ máy được Supabase xác nhận → giờ mới đồng bộ được
        if (first && uid) void engine().then((e) => e.startSync(uid))
        return
      }
      uidRef.current = uid
      // bộ máy đồng bộ nạp lười → đặt "đang chờ lần đồng bộ đầu" ngay, trước khi không gian làm việc mới kịp đọc firstSync
      if (uid) beginFirstSync()
      switchDatabase(dbNameFor(uid))
      setDbName(dbNameFor(uid))
      void engine().then((e) => (uid ? e.startSync(uid) : e.stopSync()))
      void loadProfile(u)
    },
    [loadProfile],
  )

  useEffect(() => {
    if (!cloudEnabled) return
    let alive = true
    let unsub = () => {}
    const start = () => void loadSupabase().then((supabase) => {
      if (!alive || !supabase) return
      supabase.auth.getSession().then(({ data }) => {
        if (!alive) return
        apply(data.session)
        setReady(true)
      })
      const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setRecovering(true)
          navigate('/reset-password', { replace: true })
        }
        if (event === 'USER_UPDATED' && session?.user) void loadProfile(session.user)
        // Chạy ngoài callback để tránh khoá phiên của supabase-js
        setTimeout(() => apply(session), 0)
      })
      unsub = () => sub.subscription.unsubscribe()
    })
    // Đã vẽ bằng phiên trên máy → nạp Supabase ngay sau khi trang tải xong để bắt đầu đồng bộ.
    // Có thể đang đăng nhập → cần phiên ngay (app đang chờ). Khách → nạp Supabase vài giây sau khi trang tải xong,
    // không tranh băng thông với gói chính và các gói lười của trang đang mở (đăng nhập / trang chia sẻ tự nạp khi cần)
    const cancel = cached ? afterLoad(start, 1000) : maybeSignedIn() ? (start(), () => {}) : afterLoad(start, 3000, 4000)
    return () => {
      alive = false
      cancel()
      unsub()
    }
  }, [apply, loadProfile, cached])

  // Tên / ảnh có sẵn trong phiên trên máy đã hiện ngay; bảng profiles đọc sau khi trang tải xong
  useEffect(() => (cached ? afterLoad(() => void loadProfile(cached), 1000) : undefined), [cached, loadProfile])

  const signOut = useCallback(async (opts: { force?: boolean } = {}) => {
    const supabase = await loadSupabase()
    if (!supabase) return { ok: true }
    const uid = uidRef.current
    // Cố đẩy nốt thay đổi trước khi rời đi
    const { syncNow, countPending } = await engine()
    await syncNow()
    const pending = await countPending()
    if (pending > 0 && !opts.force) return { ok: false, pending }
    await supabase.auth.signOut({ scope: 'local' })
    // Dữ liệu đã nằm an toàn trên máy chủ → xoá bản sao trên máy này (máy dùng chung vẫn an toàn)
    if (uid) {
      switchDatabase(GUEST_DB)
      await Dexie.delete(dbNameFor(uid)).catch(() => {})
      for (const k of Object.keys(localStorage)) if (k.includes(uid)) localStorage.removeItem(k)
    }
    navigate('/', { replace: true })
    return { ok: true }
  }, [])

  return (
    <Ctx.Provider value={{ ready, user, profile, dbName, recovering, refreshProfile: () => loadProfile(uidRef.current ? user : null), signOut }}>
      {ready ? children : <Splash />}
    </Ctx.Provider>
  )
}

function metaProfile(u: User): Profile {
  const meta = u.user_metadata ?? {}
  return { display_name: meta.full_name ?? meta.name ?? u.email?.split('@')[0] ?? '', avatar_url: meta.avatar_url ?? meta.picture ?? '' }
}

function Splash() {
  return (
    <div className="grid h-dvh place-items-center bg-background" aria-busy>
      <svg viewBox="0 0 32 32" className="size-10 animate-pulse" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-ink" />
        <path d="M9 22.5c3-1 5-5 7-9 1.5-3 3.5-4.5 5.5-4 1.5.5 1.5 2.5 0 4.5-2 3-5.5 5.5-8.5 7" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </div>
  )
}

/* ---------- Các thao tác tài khoản ---------- */

const origin = () => location.origin
const client = async () => (await loadSupabase())!

export async function signInWithPassword(email: string, password: string) {
  const { error } = await (await client()).auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
}

export async function signUp(email: string, password: string, name: string) {
  const { data, error } = await (await client()).auth.signUp({
    email: email.trim(),
    password,
    options: { data: { full_name: name.trim() }, emailRedirectTo: `${origin()}/` },
  })
  if (error) throw error
  // Supabase trả identities rỗng khi email đã tồn tại (để không lộ thông tin)
  if (data.user && data.user.identities?.length === 0) throw Object.assign(new Error('exists'), { code: 'user_already_exists' })
  return { needsConfirmation: !data.session }
}

export async function signInWithMagicLink(email: string) {
  const { error } = await (await client()).auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: `${origin()}/` } })
  if (error) throw error
}

export async function signInWithProvider(provider: OAuthProvider) {
  const { error } = await (await client()).auth.signInWithOAuth({ provider, options: { redirectTo: `${origin()}/` } })
  if (error) throw error
}

export async function sendPasswordReset(email: string) {
  const { error } = await (await client()).auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin()}/reset-password` })
  if (error) throw error
}

export async function updatePassword(password: string) {
  const { error } = await (await client()).auth.updateUser({ password })
  if (error) throw error
}

export async function updateEmail(email: string) {
  const { error } = await (await client()).auth.updateUser({ email: email.trim() }, { emailRedirectTo: `${origin()}/` })
  if (error) throw error
}

export async function updateProfile(uid: string, patch: Partial<Profile>) {
  const { error } = await (await client()).from('profiles').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', uid)
  if (error) throw error
}

export async function deleteAccount(uid: string) {
  const sb = await client()
  // Xoá tệp trên Storage trước (CSDL không tự xoá được tệp)
  for (;;) {
    const { data } = await sb.storage.from('files').list(uid, { limit: 100 })
    if (!data?.length) break
    await sb.storage.from('files').remove(data.map((f) => `${uid}/${f.name}`))
    if (data.length < 100) break
  }
  const { error } = await sb.rpc('delete_my_account')
  if (error) throw error
  ;(await engine()).stopSync()
  await sb.auth.signOut({ scope: 'local' })
  switchDatabase(GUEST_DB)
  await Dexie.delete(dbNameFor(uid)).catch(() => {})
}

export async function fetchUsage(): Promise<{ pages: number; files: number; file_bytes: number; content_bytes: number } | null> {
  const supabase = await loadSupabase()
  if (!supabase) return null
  const { data } = await supabase.rpc('my_usage')
  return data
}

export { firstSync }
