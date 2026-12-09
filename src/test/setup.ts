// IndexedDB giả trong bộ nhớ cho Dexie
import 'fake-indexeddb/auto'

// Múi giờ cố định để test ngày giờ cho kết quả như nhau trên máy và CI
process.env.TZ = 'Asia/Ho_Chi_Minh'

// Node ≥ 22 có localStorage riêng (cần --localstorage-file) che mất bản của happy-dom → thay bằng bản trong bộ nhớ
class MemoryStorage implements Storage {
  private m = new Map<string, string>()
  get length() {
    return this.m.size
  }
  clear() {
    this.m.clear()
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
}
for (const name of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true, writable: true })
}
