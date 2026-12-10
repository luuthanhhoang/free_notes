/* Âm báo (tự tổng hợp bằng Web Audio — không cần tệp âm thanh) và thông báo hệ thống */

let ctx: AudioContext | null = null

/** Chuông nhẹ: “done” 3 nốt đi lên, “break” 2 nốt, “remind” 2 nốt cao */
export function chime(kind: 'done' | 'break' | 'remind' = 'done') {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const notes = kind === 'done' ? [659.25, 783.99, 1046.5] : kind === 'break' ? [783.99, 587.33] : [880, 1174.66]
    const t0 = ctx.currentTime + 0.02
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator()
      const g = ctx!.createGain()
      o.type = 'sine'
      o.frequency.value = f
      const t = t0 + i * 0.16
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9)
      o.connect(g).connect(ctx!.destination)
      o.start(t)
      o.stop(t + 1)
    })
  } catch {
    /* trình duyệt chặn âm thanh khi chưa tương tác — bỏ qua */
  }
}

/** Thông báo hệ thống khi đang ở tab/ứng dụng khác (trong Mực thì đã có toast) */
export function notify(title: string, body: string, opts: { force?: boolean; tag?: string } = {}) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  if (!opts.force && document.visibilityState === 'visible') return
  try {
    const n = new Notification(title, { body, icon: '/icons/icon-192.png', tag: opts.tag, silent: false })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // Android Chrome chỉ cho thông báo qua service worker
    navigator.serviceWorker?.ready.then((r) => r.showNotification(title, { body, icon: '/icons/icon-192.png', tag: opts.tag })).catch(() => {})
  }
}

export const notificationsAllowed = () => typeof Notification !== 'undefined' && Notification.permission === 'granted'
export async function askNotifications() {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  return (await Notification.requestPermission()) === 'granted'
}
