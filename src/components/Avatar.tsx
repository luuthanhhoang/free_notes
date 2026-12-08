import { useState } from 'react'

/** Ảnh đại diện; không có ảnh thì dùng chữ cái đầu trên nền màu ổn định theo tên */
export function Avatar({ name, url, size = 28 }: { name: string; url?: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  const initials =
    name
      .replace(/@.*/, '')
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(-2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?'
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4, background: `oklch(0.58 0.12 ${h})` }}
    >
      {initials}
    </span>
  )
}
