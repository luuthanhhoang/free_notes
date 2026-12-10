/* Nhận biết môi trường: đang chạy như app (từ màn hình chính) hay trong tab trình duyệt */

const nav = typeof navigator !== 'undefined' ? navigator : undefined

/** iPhone/iPad (iPadOS 13+ tự xưng là Mac nhưng có màn hình cảm ứng) */
export const isIOS = () => !!nav && (/iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1))

export const isAndroid = () => !!nav && /Android/i.test(nav.userAgent)

/** Safari thật trên iOS (Chrome/Firefox/Edge iOS có chữ CriOS/FxiOS/EdgiOS) */
export const isIOSSafari = () => isIOS() && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(nav!.userAgent)

/** Đang mở từ màn hình chính / cửa sổ app riêng */
export function isStandalone() {
  if (typeof window === 'undefined') return false
  return (
    (nav as Navigator & { standalone?: boolean })?.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  )
}

/** Màn hình cảm ứng là chính (điện thoại, máy tính bảng) */
export const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

/** Màu thanh trạng thái / thanh tiêu đề — khớp --background trong src/index.css */
export const THEME_COLOR = { light: '#fcfbf9', dark: '#12110f' } as const
