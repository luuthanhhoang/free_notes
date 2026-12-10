import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Eye, EyeOff, Loader2, MailCheck } from 'lucide-react'
import { authErrorText, cloudEnabled, oauthProviders, type OAuthProvider } from '@/lib/supabase'
import { navigate } from '@/lib/router'
import { toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  sendPasswordReset,
  signInWithMagicLink,
  signInWithPassword,
  signInWithProvider,
  signUp,
  updatePassword,
  useAuth,
} from '@/sync/auth'

type Mode = 'login' | 'signup' | 'forgot' | 'reset'

const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
  apple: 'Apple',
  azure: 'Microsoft',
}

export function AuthPage({ mode }: { mode: Mode }) {
  const { user, recovering } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [sent, setSent] = useState<null | { title: string; body: string }>(null)

  useEffect(() => {
    setError('')
    setSent(null)
  }, [mode])

  // Đã đăng nhập thì không cần ở đây (trừ luồng đặt lại mật khẩu)
  useEffect(() => {
    if (user && mode !== 'reset') navigate('/', { replace: true })
  }, [user, mode])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(authErrorText(err))
    } finally {
      setBusy(null)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mode === 'login') return run('submit', () => signInWithPassword(email, password))
    if (mode === 'signup')
      return run('submit', async () => {
        if (password.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.')
        const { needsConfirmation } = await signUp(email, password, name)
        if (needsConfirmation)
          setSent({
            title: 'Kiểm tra hộp thư của bạn',
            body: `Mực vừa gửi thư xác nhận tới ${email.trim()}. Bấm vào liên kết trong thư để hoàn tất đăng ký.`,
          })
      })
    if (mode === 'forgot')
      return run('submit', async () => {
        await sendPasswordReset(email)
        setSent({
          title: 'Đã gửi hướng dẫn',
          body: `Nếu ${email.trim()} có tài khoản, bạn sẽ nhận được thư chứa liên kết đặt lại mật khẩu trong ít phút.`,
        })
      })
    return run('submit', async () => {
      if (password.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.')
      await updatePassword(password)
      toast('Đã đổi mật khẩu.')
      navigate('/', { replace: true })
    })
  }

  const magicLink = () =>
    run('magic', async () => {
      if (!/\S+@\S+\.\S+/.test(email)) throw new Error('Nhập email trước, rồi bấm gửi liên kết.')
      await signInWithMagicLink(email)
      setSent({ title: 'Kiểm tra hộp thư của bạn', body: `Mở thư gửi tới ${email.trim()} và bấm liên kết để đăng nhập — không cần mật khẩu.` })
    })

  const heading: Record<Mode, { title: string; sub: string; cta: string }> = {
    login: { title: 'Đăng nhập', sub: 'Mở lại ghi chú của bạn trên bất kỳ thiết bị nào.', cta: 'Đăng nhập' },
    signup: { title: 'Tạo tài khoản', sub: 'Miễn phí. Ghi chú tự đồng bộ giữa máy tính, máy tính bảng và điện thoại.', cta: 'Tạo tài khoản' },
    forgot: { title: 'Quên mật khẩu', sub: 'Nhập email đã đăng ký, Mực sẽ gửi liên kết để đặt mật khẩu mới.', cta: 'Gửi liên kết' },
    reset: { title: 'Đặt mật khẩu mới', sub: 'Chọn mật khẩu mới cho tài khoản của bạn.', cta: 'Lưu mật khẩu' },
  }
  const h = heading[mode]

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <header className="flex items-center justify-between">
          <button onClick={() => navigate('/')} className="flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Logo />
            <span className="font-heading text-lg font-semibold tracking-tight">Mực</span>
          </button>
          <Button variant="ghost" size="sm" onClick={() => navigate('/')} className="text-muted-foreground">
            <ArrowLeft /> Về ghi chú
          </Button>
        </header>

        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          {!cloudEnabled ? (
            <Notice title="Chưa bật đồng bộ" body="Bản Mực này chưa kết nối máy chủ, nên chưa đăng nhập được. Ghi chú vẫn lưu đầy đủ trên máy này." />
          ) : sent ? (
            <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
              <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-ink-soft text-ink">
                <MailCheck className="size-6" />
              </span>
              <h1 className="font-heading text-3xl font-semibold tracking-tight">{sent.title}</h1>
              <p className="mt-3 leading-relaxed text-muted-foreground">{sent.body}</p>
              <p className="mt-6 text-sm text-muted-foreground">
                Không thấy thư? Xem thư mục Spam hoặc{' '}
                <button onClick={() => setSent(null)} className="font-medium text-foreground underline underline-offset-4">
                  thử lại
                </button>
                .
              </p>
            </div>
          ) : mode === 'reset' && !recovering && !user ? (
            <Notice
              title="Liên kết đã hết hạn"
              body="Liên kết đặt lại mật khẩu chỉ dùng được một lần và có thời hạn. Hãy yêu cầu liên kết mới."
              action={<Button onClick={() => navigate('/forgot')}>Gửi liên kết mới</Button>}
            />
          ) : (
            <>
              <h1 className="font-heading text-3xl font-semibold tracking-tight">{h.title}</h1>
              <p className="mt-2 text-muted-foreground">{h.sub}</p>

              {(mode === 'login' || mode === 'signup') && oauthProviders.length > 0 && (
                <>
                  <div className="mt-8 grid gap-2">
                    {oauthProviders.map((p) => (
                      <Button
                        key={p}
                        variant="outline"
                        size="lg"
                        className="h-11 justify-center gap-2.5"
                        disabled={!!busy}
                        onClick={() => run(p, () => signInWithProvider(p))}
                      >
                        {busy === p ? <Loader2 className="animate-spin" /> : <ProviderIcon provider={p} />}
                        Tiếp tục với {PROVIDER_LABEL[p]}
                      </Button>
                    ))}
                  </div>
                  <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" /> hoặc dùng email <span className="h-px flex-1 bg-border" />
                  </div>
                </>
              )}

              <form onSubmit={submit} className={cn('grid gap-4', !((mode === 'login' || mode === 'signup') && oauthProviders.length) && 'mt-8')} noValidate>
                {mode === 'signup' && (
                  <Field label="Tên hiển thị">
                    <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Nguyễn Văn An" className="h-11" />
                  </Field>
                )}
                {mode !== 'reset' && (
                  <Field label="Email">
                    <Input
                      type="email"
                      required
                      aria-invalid={!!error || undefined}
                      aria-describedby={error ? 'auth-error' : undefined}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      inputMode="email"
                      placeholder="ban@email.com"
                      className="h-11"
                      autoFocus
                    />
                  </Field>
                )}
                {mode !== 'forgot' && (
                  <Field
                    label={mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}
                    aside={
                      mode === 'login' && (
                        <button type="button" onClick={() => navigate('/forgot')} className="text-xs text-muted-foreground hover:text-foreground">
                          Quên mật khẩu?
                        </button>
                      )
                    }
                  >
                    <div className="relative">
                      <Input
                        type={showPw ? 'text' : 'password'}
                        required
                        aria-invalid={!!error || undefined}
                        aria-describedby={error ? 'auth-error' : undefined}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        placeholder={mode === 'login' ? '' : 'Ít nhất 8 ký tự'}
                        className="h-11 pr-11"
                        autoFocus={mode === 'reset'}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground hover:text-foreground"
                        aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                    {(mode === 'signup' || mode === 'reset') && password && <Strength pw={password} />}
                  </Field>
                )}

                {error && (
                  <p id="auth-error" role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </p>
                )}

                <Button type="submit" size="lg" className="h-11" disabled={!!busy}>
                  {busy === 'submit' && <Loader2 className="animate-spin" />}
                  {h.cta}
                </Button>

                {mode === 'login' && (
                  <button type="button" onClick={magicLink} disabled={!!busy} className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-50">
                    {busy === 'magic' ? 'Đang gửi…' : 'Gửi liên kết đăng nhập qua email thay vì mật khẩu'}
                  </button>
                )}
              </form>

              <p className="mt-8 text-sm text-muted-foreground">
                {mode === 'login' && (
                  <>
                    Chưa có tài khoản?{' '}
                    <button onClick={() => navigate('/signup')} className="font-medium text-foreground underline-offset-4 hover:underline">
                      Tạo tài khoản miễn phí
                    </button>
                  </>
                )}
                {mode === 'signup' && (
                  <>
                    Đã có tài khoản?{' '}
                    <button onClick={() => navigate('/login')} className="font-medium text-foreground underline-offset-4 hover:underline">
                      Đăng nhập
                    </button>
                  </>
                )}
                {mode === 'forgot' && (
                  <button onClick={() => navigate('/login')} className="font-medium text-foreground underline-offset-4 hover:underline">
                    Quay lại đăng nhập
                  </button>
                )}
              </p>
              {mode === 'signup' && (
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  Ghi chú của bạn là riêng tư: chỉ bạn xem được, trừ trang bạn chủ động chia sẻ.
                </p>
              )}
            </>
          )}
        </main>
      </div>

      <DeskPanel />
    </div>
  )
}

function Field({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="flex items-center justify-between text-sm font-medium">
        {label}
        {aside}
      </span>
      {children}
    </label>
  )
}

function Strength({ pw }: { pw: string }) {
  const score = [pw.length >= 8, pw.length >= 12, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^\w]/.test(pw)].filter(Boolean).length
  const level = score <= 2 ? 0 : score <= 3 ? 1 : 2
  const label = ['Yếu', 'Tạm được', 'Mạnh'][level]
  const color = ['bg-destructive', 'bg-amber-500', 'bg-emerald-500'][level]
  return (
    <span className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
      <span className="flex flex-1 gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full transition-colors', i <= level ? color : 'bg-muted')} />
        ))}
      </span>
      {label}
    </span>
  )
}

function Notice({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div>
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-3 leading-relaxed text-muted-foreground">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <path d="M9 22.5c3-1 5-5 7-9 1.5-3 3.5-4.5 5.5-4 1.5.5 1.5 2.5 0 4.5-2 3-5.5 5.5-8.5 7" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

function ProviderIcon({ provider }: { provider: OAuthProvider }) {
  if (provider === 'google')
    return (
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
        <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
      </svg>
    )
  if (provider === 'github')
    return (
      <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden>
        <path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z" />
      </svg>
    )
  return null
}

/** Tấm giấy minh hoạ đúng tinh thần sản phẩm: chữ gõ và nét viết tay cùng một trang */
function DeskPanel() {
  return (
    <aside aria-hidden className="relative hidden overflow-hidden bg-desk lg:block">
      <div className="absolute inset-0 grid place-items-center p-12">
        <div className="relative w-full max-w-md rotate-[-2deg] rounded-[4px] bg-paper p-10 shadow-sheet">
          <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" aria-hidden>
            <defs>
              <pattern id="auth-lines" width="100%" height="30" patternUnits="userSpaceOnUse">
                <line x1="0" x2="100%" y1="29.5" y2="29.5" stroke="var(--paper-line)" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#auth-lines)" />
          </svg>
          <div className="relative">
            <p className="font-heading text-2xl font-semibold text-zinc-900">Ôn tập Giải tích 1</p>
            <ul className="mt-5 space-y-2.5 text-[15px] text-zinc-700">
              {['Giới hạn và liên tục', 'Đạo hàm, vi phân', 'Tích phân xác định'].map((t, i) => (
                <li key={t} className="flex items-center gap-2.5">
                  <span className={cn('grid size-4 place-items-center rounded-[4px] border', i < 2 ? 'border-[#5b3fc4] bg-[#5b3fc4]' : 'border-zinc-400')}>
                    {i < 2 && (
                      <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
                        <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                  <span className={i < 2 ? 'text-zinc-400 line-through' : ''}>{t}</span>
                </li>
              ))}
            </ul>
            <svg viewBox="0 0 360 150" className="mt-6 w-full" aria-hidden>
              <path d="M20 120 C 70 118, 90 40, 140 38 S 220 110, 270 60 S 330 30, 345 34" fill="none" stroke="#5b3fc4" strokeWidth="3" strokeLinecap="round" />
              <path d="M20 130 H 345 M 30 140 V 20" fill="none" stroke="#1d1d22" strokeWidth="2" strokeLinecap="round" />
              <path d="M150 80 c 10 -14 26 -14 32 0" fill="none" stroke="#d1323f" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M188 70 l 30 -22" stroke="#d1323f" strokeWidth="2.4" strokeLinecap="round" />
              <text x="222" y="46" fill="#d1323f" fontSize="18" fontFamily="'Segoe Print', 'Bradley Hand', cursive">f′(x) = 0</text>
              <path d="M40 110 h 92" stroke="#ffd43b" strokeOpacity=".55" strokeWidth="12" strokeLinecap="round" />
            </svg>
          </div>
        </div>
      </div>
      <p className="absolute inset-x-0 bottom-10 text-center text-sm text-muted-foreground">Gõ, viết tay và đánh dấu PDF — đồng bộ trên mọi thiết bị.</p>
    </aside>
  )
}
