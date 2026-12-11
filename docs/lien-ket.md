# Liên kết (bộ thẻ dùng ở nhiều nơi)

## Thuật ngữ (dùng thống nhất trong app)

| Từ | Nghĩa |
| --- | --- |
| **Trang** | trang văn bản hoặc sổ viết tay |
| **Thư mục** | trang loại `folder`, chứa trang khác |
| **Không gian** | thư mục được "Biến thành không gian" (dấu `subject` trong `items`; xem [khai-niem.md](khai-niem.md)) |
| **Bộ thẻ** | một trang / thư mục có thẻ ghi nhớ trong cây con của nó; trang con là bộ con |
| **Chuyển đến…** (di chuyển) | đổi chỗ thật: trang đổi `parentId`, chỉ ở một nơi |
| **Liên kết vào…** | trang **không** di chuyển; một nơi khác "dùng" nó. Một bộ liên kết được vào nhiều nơi |

Biểu tượng liên kết duy nhất: `Link2` (lucide); bỏ liên kết: `Unlink`.

## Dữ liệu

- Bảng `items`, kind `link`, `data: { rel, from, to, createdAt }`, id cố định `lnk-<rel>-<from>-<to>`
  → hai máy cùng liên kết một cặp ra đúng một bản ghi; bỏ liên kết = `deleted`, liên kết lại = bật lại bản ghi đó.
- `rel` hiện có `'deck'` (from = trang/thư mục/môn, to = trang/thư mục có thẻ). Việc cần làm, lịch, ghi âm sau này chỉ cần
  thêm `rel` mới, không đổi lược đồ.
- Đầu mối ở thùng rác / đã xoá → liên kết tự ẩn (lọc lúc đọc, `liveLinks`), khôi phục thì hiện lại.
- Migration: `supabase/migrations/20261218000000_links.sql` (nới `items_kind_check`). Máy chủ chưa chạy → liên kết giữ trên máy
  (`NEW_KINDS` trong `src/sync/engine.ts`), lên khi đã chạy.

## Quy tắc tính bộ thẻ

Bộ của một nơi D = thẻ trong cây con của D ∪ thẻ của mọi bộ được liên kết vào bất kỳ nút nào trong cây con đó
(kể cả cây con của bộ liên kết, bắc cầu). Cài đặt: coi liên kết `from → to` như "to là con ảo của from"; trang P thuộc D khi
đi ngược từ P qua cha thật hoặc liên kết gặp D (`deckGraph` trong `src/links/model.ts`, BFS, chặn chu trình).

- Mỗi thẻ chỉ có một lượt trong danh sách → dù tới bằng nhiều đường cũng **không đếm trùng**. "Tất cả thẻ" chỉ theo cây thật.
- Giới hạn thẻ mới/ôn mỗi ngày áp cho mọi bộ trên đường đi (đường ngắn nhất), như Anki: ôn "Family" vẫn giữ giới hạn của bộ
  "Từ vựng" được liên kết vào.
- Dùng chung ở: `buildQueue` (`graph` trong `QueueOpts`), `inDeck`, `dueCounts`, `useSubjectCards`, phiên `/review/<bộ>`,
  Duyệt thẻ, Ôn ngoài lịch, cây bộ thẻ ở trang Ôn tập.
- Giao diện không cho tạo liên kết thành vòng lặp (bộ chọn đánh dấu "tạo vòng lặp"); dữ liệu cũ có vòng vẫn tính đúng.

## Chỗ trong giao diện

- **Thư mục / Không gian** → khu **Thẻ ôn tập** (`src/links/DeckPanel.tsx`): số cần ôn, **Ôn ngay**, danh sách bộ (con có thẻ + bộ
  liên kết có nhãn "liên kết" và nút bỏ liên kết; bộ con chứa liên kết hiện "gồm …"), **Liên kết bộ thẻ**, **Tạo bộ thẻ ở đây**,
  **Nhập bộ Anki/CSV vào đây** (bộ nhập nhận nơi đích). Ở môn học: tab Thẻ.
- **Trang Ôn tập**: bộ liên kết hiện như bộ con có dấu liên kết dưới nơi dùng nó; bộ gốc hiện "Dùng trong: …" (bấm để đi tới).
  Menu ⋯ của bộ: **Liên kết vào…**, **Bỏ liên kết khỏi …**.
- **Trang bộ thẻ**: thanh trên có "Dùng trong: Family · IELTS Writing" (đi tới, liên kết thêm, bỏ liên kết).
- **Menu ⋯** (thanh bên, thanh trên, lưới thư mục): **Liên kết vào…**; thư mục có thêm **Liên kết bộ thẻ vào đây…**.
- **Kéo thả**: thả thường = di chuyển (như cũ). Giữ **⌥ / Alt** khi thả lên thư mục / trang / môn = liên kết (dòng đích hiện "Liên kết").
