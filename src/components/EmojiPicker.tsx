import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'

const GROUPS: { name: string; list: string }[] = [
  { name: 'Học tập & công việc', list: '📘 📗 📕 📙 📓 📔 📒 📚 📝 ✏️ 🖊️ 🖋️ 📐 📏 📎 📌 🗂️ 📁 📊 📈 🧮 💼 🗓️ ⏰ ✅ ☑️ 🎯 💡 🔖 🏷️' },
  { name: 'Khoa học & công nghệ', list: '🧪 🔬 🔭 🧬 ⚗️ 🧠 💻 🖥️ ⌨️ 📱 🤖 ⚙️ 🛠️ 🔧 🧩 🔐 🌐 📡 🛰️ 🚀' },
  { name: 'Cuộc sống', list: '🏠 🌱 🌿 🌸 🌻 ☕ 🍵 🍜 🍳 🎵 🎨 📷 🎬 🎮 ⚽ 🏃 🧘 ✈️ 🗺️ 🏖️ 💰 🛒 ❤️ ⭐ 🔥 🌙 ☀️ 🌈 🎁 🎉' },
  { name: 'Biểu tượng', list: '📄 🧾 📜 🗒️ 🗃️ 📦 🧭 🔔 💬 💭 ❓ ❗ ⚠️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫' },
]

const NAMES: Record<string, string> = {
  '📘': 'sach so book', '📝': 'ghi chu note', '✏️': 'but chi pencil', '📚': 'sach thu vien', '💡': 'y tuong idea',
  '✅': 'xong done', '🎯': 'muc tieu goal', '🗓️': 'lich calendar', '💻': 'may tinh code', '🧠': 'nao suy nghi',
  '🏠': 'nha home', '☕': 'ca phe coffee', '❤️': 'tim yeu', '⭐': 'sao star', '🔥': 'lua hot', '💰': 'tien money tai chinh',
  '✈️': 'du lich travel', '🎵': 'nhac music', '🧪': 'hoa thi nghiem', '📊': 'bieu do chart', '🌱': 'cay mam',
}

export function EmojiPicker({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  const [q, setQ] = useState('')
  const groups = useMemo(() => {
    const query = q.trim().toLowerCase()
    return GROUPS.map((g) => ({
      ...g,
      items: g.list.split(' ').filter((e) => !query || (NAMES[e] ?? '').includes(query)),
    })).filter((g) => g.items.length)
  }, [q])

  return (
    <div className="w-[19.5rem]">
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 text-muted-foreground" />
        <input aria-label="Tìm biểu tượng"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm biểu tượng (không dấu)"
          className="h-10 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {value && (
          <button onClick={() => onChange('')} className="text-xs text-muted-foreground hover:text-foreground">
            Gỡ bỏ
          </button>
        )}
      </div>
      <div className="thin-scroll max-h-72 overflow-y-auto p-2">
        {groups.map((g) => (
          <div key={g.name} className="mb-1">
            <div className="px-1 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">{g.name}</div>
            <div className="grid grid-cols-8 gap-0.5">
              {g.items.map((e) => (
                <button
                  key={e}
                  onClick={() => onChange(e)}
                  className={`grid size-9 place-items-center rounded-md text-xl transition-transform hover:scale-110 hover:bg-accent ${value === e ? 'bg-ink-soft' : ''}`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!groups.length && <p className="py-6 text-center text-sm text-muted-foreground">Không tìm thấy biểu tượng phù hợp.</p>}
      </div>
    </div>
  )
}
