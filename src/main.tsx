import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/lib/theme'
import './index.css'
import App from './App'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/sync/auth'
import { installPenTapFallback } from '@/lib/penTap'

installPenTapFallback()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider delayDuration={400}>
        <AuthProvider>
          <App />
        </AuthProvider>
        <Toaster position="bottom-center" offset={96} />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)
