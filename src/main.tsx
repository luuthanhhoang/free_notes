import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/lib/theme'
import './index.css'
import './pwa/pwa.css'
import '@/pwa/launch'
import { setupPwa } from '@/pwa/setup'
import App from './App'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/sync/auth'
import { installPenTapFallback } from '@/lib/penTap'

installPenTapFallback()
setupPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider delayDuration={400}>
        <AuthProvider>
          <App />
        </AuthProvider>
        <Toaster
          position="bottom-center"
          containerAriaLabel="Thông báo"
          offset={96}
          mobileOffset={{ bottom: 'max(16px, env(safe-area-inset-bottom))', left: 'max(16px, env(safe-area-inset-left))', right: 'max(16px, env(safe-area-inset-right))' }}
        />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)
