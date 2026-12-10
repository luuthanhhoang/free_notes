import { THEME_COLOR } from '@/pwa/env'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

/* Sáng / tối / theo hệ thống. Theme được áp trước khi React chạy bằng
 * đoạn script nhỏ trong index.html → không bị nháy màu khi mở trang. */

type Theme = 'light' | 'dark' | 'system'
const KEY = 'fn:theme'
const mq = () => window.matchMedia('(prefers-color-scheme: dark)')

function apply(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && mq().matches)
  const root = document.documentElement
  // Tắt chuyển động trong khoảnh khắc đổi theme để tránh màu "trượt"
  const css = document.createElement('style')
  css.textContent = '*,*::before,*::after{transition:none!important}'
  document.head.appendChild(css)
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME_COLOR.dark : THEME_COLOR.light)
  void root.offsetHeight
  setTimeout(() => css.remove(), 0)
  return dark ? 'dark' : 'light'
}

const Ctx = createContext<{ theme: Theme; resolvedTheme: 'light' | 'dark'; setTheme: (t: string) => void }>({
  theme: 'system',
  resolvedTheme: 'light',
  setTheme: () => {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      return (localStorage.getItem(KEY) as Theme) || 'system'
    } catch {
      return 'system'
    }
  })
  const [resolvedTheme, setResolved] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )

  useEffect(() => {
    setResolved(apply(theme))
    if (theme !== 'system') return
    const m = mq()
    const on = () => setResolved(apply('system'))
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [theme])

  const setTheme = useCallback((t: string) => {
    try {
      localStorage.setItem(KEY, t)
    } catch {
      /* bỏ qua */
    }
    setThemeState(t as Theme)
  }, [])

  return <Ctx.Provider value={{ theme, resolvedTheme, setTheme }}>{children}</Ctx.Provider>
}

export const useTheme = () => useContext(Ctx)
