/** 12:34 hoặc 1:02:03 — dùng ở thanh bên, ô hẹn giờ nổi, Hôm nay (tách riêng để thanh bên không kéo cả ô hẹn giờ vào gói chính) */
export const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}
