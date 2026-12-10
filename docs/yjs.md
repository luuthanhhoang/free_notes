# Nội dung trang văn bản bằng Yjs (CRDT)

Mục tiêu: sửa cùng một trang văn bản trên nhiều thiết bị (kể cả ngoại tuyến) thì các thay đổi **gộp lại**,
không bản nào ghi đè bản nào. Không dùng dịch vụ trả phí: `yjs` + `@tiptap/extension-collaboration`
(`@tiptap/y-tiptap`) + Dexie + Supabase (Postgres + Realtime) có sẵn.

## 1. Ý chính

- **Y.Doc là nguồn sự thật** của nội dung trang văn bản. Trình soạn gắn thẳng vào Y.Doc (`Collaboration`).
- **`doc` JSON vẫn được giữ** ở cả máy (`contents.doc`) lẫn máy chủ (`page_contents.doc`), nhưng chỉ là
  *bản dựng lại* (materialized) từ Y.Doc. Nhờ vậy mọi chỗ chỉ đọc (tìm kiếm, liên kết ngược, thẻ ghi nhớ,
  xuất Markdown, trang công khai `/s/:id`, bản app cũ) không phải đổi.
- Sổ viết tay **giữ last-write-wins** như cũ (xem §9).

## 2. Lưu trên máy chủ: so sánh và lựa chọn

| Cách | Ưu | Nhược |
|---|---|---|
| A. Cột `ydoc bytea` trong `page_contents` | Đơn giản, một hàng mỗi trang | Postgres không gộp được Yjs → máy khách phải đọc–gộp–ghi kèm khoá lạc quan; mỗi lần gõ phải gửi **cả** trạng thái (trang lớn → nặng); hai máy ghi cùng lúc phải thử lại |
| B. Bảng `page_updates` chỉ thêm (append-only) + snapshot gộp định kỳ | Mỗi lần đẩy chỉ gửi phần thay đổi (vài trăm byte); không bao giờ phải khoá hay thử lại (update Yjs giao hoán, lặp lại vô hại); kéo theo con trỏ y như bảng khác; thời gian thực tự nhiên | Nhiều hàng hơn → cần gộp (compaction) |

**Chọn B.** Bảng `page_updates`:

| cột | ý nghĩa |
|---|---|
| `user_id uuid`, `id text` | khoá chính **(user_id, id)** — id do máy khách đặt nên đẩy lại nhiều lần vẫn chỉ một hàng |
| `page_id text` → `pages(id)` on delete cascade | trang |
| `kind` | `seed` (bản chuyển từ JSON lần đầu), `update`, `snapshot` (bản gộp), `json` (bản ghi JSON của app cũ đã chuyển vào Y) |
| `data text` | update Yjs, base64 (nhẹ hơn hex của bytea qua PostgREST ~33%) |
| `hash text` | SHA-256 của `data` |
| `server_updated_at` | dấu thời gian máy chủ để kéo theo con trỏ |

Id hàng: `<page>:u:<hash>` (update thường — **đặt theo nội dung** nên đẩy lại sau khi mất kết nối giữa chừng
không tạo bản sao khác), `<page>:seed`, `<page>:j:<rev>`, `<page>:s:<hash>`.

Thêm cột `page_contents.y_rev bigint` (xem §6).

## 3. Lưu trên máy (Dexie, phiên bản 8)

- `ydocs` `{ id: pageId, state: Uint8Array, seedHash?, seedDirty? }` — trạng thái đã gộp.
- `yupdates` `{ seq, pageId, data: Uint8Array | null, pending: 0|1, rid? }` — nhật ký update chưa gộp.
  - Update cục bộ: `pending = 1` cho tới khi máy chủ nhận.
  - Update kéo về hoặc đã đẩy: `pending = 0`, `rid` = id hàng trên máy chủ (để gộp phía máy chủ biết xoá hàng nào).
  - Khi > 64 hàng: gộp `data` vào `ydocs.state`, xoá `data` (giữ `rid` nhỏ cho tới khi máy chủ gộp xong).
- Không dùng `y-indexeddb`: tự lưu vào Dexie để **cùng kho theo tài khoản**, cùng giao dịch với `contents`, và
  đếm được "chờ đồng bộ" như các bảng khác.
- Gõ phím: update gom 250 ms rồi ghi một hàng; ẩn tab/đóng tab thì ghi ngay.
- Hai tab cùng máy dùng chung IndexedDB → mỗi update đã lưu được phát qua `BroadcastChannel` để tab kia áp ngay
  vào Y.Doc đang mở (không lưu lại lần nữa).
- `contents` có thêm trường `yjs: 1` khi `doc` là bản dựng lại từ Y.Doc; bị đặt về `0` khi có ai ghi `doc` JSON
  trực tiếp (xem §7).

## 4. Đẩy và kéo (theo con trỏ như cũ)

Thứ tự một lượt: **đẩy** pages → files → *page_updates* → contents → items, rồi **kéo** pages → *page_updates* →
page_contents → items, cuối cùng *chuyển dữ liệu cũ* và *dựng lại JSON* cho trang vừa đổi.

- Đẩy: mọi hàng `pending` của một trang được gộp (`Y.mergeUpdates`) thành **một** hàng, id theo hash →
  `upsert(..., { ignoreDuplicates: true })`. Thành công thì đánh `pending = 0`.
- Kéo: `server_updated_at > con trỏ − 10 s`, 200 hàng mỗi lượt. Áp update đã có (trùng `rid`) thì bỏ qua;
  Yjs vốn bỏ qua update trùng nên lùi 10 s không gây hại.
- Trang bị xoá vĩnh viễn → xoá luôn `page_updates` của trang trên máy chủ và Y.Doc trên máy.
- Máy chủ chưa chạy migration (`page_updates` chưa có) → tắt phần Yjs trên máy chủ, vẫn đồng bộ JSON như cũ;
  mỗi máy giữ Y.Doc riêng và nạp JSON kéo về vào Y.Doc của mình bằng phép so khác (như §6).

## 5. Thời gian thực

- Supabase Realtime `postgres_changes` (INSERT trên `page_updates`, lọc `user_id`) → kéo sau 150 ms.
  Realtime tôn trọng RLS nên chỉ nhận hàng của mình.
- Update cục bộ mới → hẹn đồng bộ sau 300 ms (thay vì 1.5 s). Độ trễ thực tế giữa hai thiết bị ~0.5–1 s.
- Trang đang mở nhận update qua `ySyncPlugin`: chỉ phần đổi được vẽ lại, giữ con trỏ — **không** `setContent` cả trang.
- `broadcast` (không qua DB) có thể hạ độ trễ thêm, nhưng cần lưu song song; để sau.

## 6. Tương thích ngược và chuyển dữ liệu cũ

### 6.1 Máy chạy bản cũ
- Bản mới vẫn ghi `page_contents.doc` (JSON dựng lại) **và** `y_rev = rev`. Trang công khai và bản cũ đọc JSON như trước.
- Bản cũ upsert chỉ các cột nó biết (`id, user_id, doc, notebook, rev`) nên **không đụng `y_rev`**. Vì vậy
  `y_rev ≠ rev` nghĩa là "JSON này do bản cũ (hoặc máy chưa chuyển) ghi, Y.Doc chưa có".
- Máy mới kéo được hàng như vậy → chụp bản hiện tại vào Lịch sử phiên bản → tính update Yjs biến Y.Doc thành JSON đó
  (`updateYFragment`: so khác theo khối, giữ nguyên khối không đổi) → **giành quyền** bằng cách đẩy hàng
  `<page>:j:<rev>` (`ignoreDuplicates`). Chỉ máy giành được mới áp update; máy khác chờ kéo hàng đó về.
  Như vậy mỗi bản JSON cũ được đưa vào Y.Doc **đúng một lần**, không nhân đôi chữ.
- Giới hạn: bản cũ vẫn là last-write-wins — chữ mà máy mới gõ sau khi bản cũ đọc trang có thể bị bản cũ "xoá"
  khỏi trang, nhưng vẫn còn trong Lịch sử phiên bản. Nên cập nhật mọi thiết bị.

### 6.2 JSON → Y.Doc lần đầu, đúng một lần
- Bản chuyển (seed) được tạo **tất định**: dựng Y.Doc từ JSON với clientID tạm, lấy hash của bytes, rồi dựng lại với
  `clientID = hash`. Hai máy cùng JSON → **cùng bytes** → Yjs coi là một (không nhân đôi). Khác JSON → khác clientID
  → không bao giờ trùng id mà khác nội dung (không hỏng tài liệu).
- Máy mới chuyển mọi trang văn bản **sau lượt đồng bộ đầu** (đã đẩy JSON chưa đẩy và kéo bản mới nhất) → các máy
  thường chuyển từ cùng một JSON. Trình soạn mở trang chưa chuyển cũng chờ lượt đồng bộ đầu xong rồi mới chuyển.
- Hàng `<page>:seed` là trọng tài: đẩy kiểu `ignoreDuplicates`, rồi đọc lại `hash`. Khác hash (hiếm: máy ngoại tuyến
  chuyển từ JSON cũ hơn) → bỏ Y.Doc của mình, lấy của máy chủ; nếu máy mình đã sửa sau khi chuyển (hoặc JSON dùng để
  chuyển chưa từng được đẩy) thì chụp bản máy chủ vào Lịch sử phiên bản rồi áp bản của mình lên bằng phép so khác.

## 7. Ai được ghi nội dung

- Trình soạn: chỉ ghi Y.Doc. JSON được dựng lại sau 450 ms.
- Thẻ ghi nhớ / Ôn tập: chấm thẻ sửa **thuộc tính `card`** của đúng phần tử `details` trong Y.Doc
  (`mutateCards`) → máy A chấm thẻ trong khi máy B gõ chữ thì cả hai được giữ. Sửa nội dung thẻ dùng `updateDocJSON`
  (so khác, chỉ đổi khối thẻ).
- Khôi phục phiên bản: `updateDocJSON` (một thay đổi Yjs bình thường, đồng bộ sang máy khác như một lần sửa).
- Lưới an toàn cho mọi chỗ khác còn ghi `contents.doc` JSON (tạo trang, nhân bản, nhập sao lưu, thêm từ vựng…):
  hook Dexie đánh `yjs = 0` và báo cho tầng Yjs; tầng Yjs so khác JSON đó vào Y.Doc (hoặc tạo seed nếu chưa có)
  ngay sau giao dịch, và chắc chắn trước khi đẩy.

## 8. Lịch sử phiên bản

Giữ như cũ: ảnh chụp JSON lưu trên máy (`versions`). Chụp tự động mỗi 10 phút khi đang sửa, và **luôn** chụp trước
khi JSON từ bản cũ hoặc xung đột seed thay nội dung. Gộp Yjs không xoá chữ nên không cần chụp khi nhận update thường.
(Lịch sử dựa trên `Y.snapshot` cần tắt GC của Yjs → tài liệu phình to; không làm.)

## 9. Sổ viết tay: giữ last-write-wins

Quyết định: **chưa chuyển**. Nét mực đã có lịch sử phiên bản và ít khi viết cùng lúc trên hai máy; sổ có cấu trúc
riêng (trang giấy, ảnh, PDF, ghi âm) và trình vẽ có ngăn hoàn tác riêng. Khi cần: mỗi trang giấy một `Y.Array` nét
(nét là bất biến → thêm/xoá nét gộp rất tốt), `Y.Map` cho thuộc tính trang. Hạ tầng `page_updates` dùng lại được.

## 10. Gộp (compaction)

- Trên máy: > 64 hàng của một trang → gộp vào `ydocs.state`.
- Trên máy chủ: máy nào thấy một trang có > 100 hàng đã áp (có `rid`, không còn `pending`) thì đẩy hàng `snapshot`
  = `Y.encodeStateAsUpdate` rồi **chỉ xoá đúng các hàng mình đã áp** (theo `rid`), trừ hàng `seed` (giữ làm trọng tài).
  Hai máy gộp cùng lúc vô hại. Máy có con trỏ cũ sẽ nhận hàng snapshot mới nên không thiếu gì.

## 11. Dung lượng

- Update gõ phím ~ 20–200 byte; một hàng mỗi 250 ms gõ (gộp thêm khi đẩy) → vài KB mỗi phút gõ, gộp lại sau 100 hàng.
- Snapshot ≈ 1–1.5 × kích thước JSON (Yjs GC bỏ nội dung đã xoá, chỉ giữ mốc nhỏ).
- Tổng trên máy chủ ≈ JSON + seed + snapshot ≈ 3 × JSON cho trang có Yjs. Ảnh dán vào trang (data URL) chiếm phần lớn
  cả hai cách như nhau. `my_usage()` cộng thêm `page_updates`.

## 12. RLS

- `page_updates`: chủ sở hữu đọc / thêm / xoá; **thêm** phải là trang của chính mình
  (`exists (select 1 from pages where id = page_id and user_id = auth.uid())`). Không có quyền sửa.
  Khoá chính `(user_id, id)` → người khác không chiếm trước được id `<page>:seed` của mình.
- Không có chính sách cho `anon`: trang công khai đọc JSON trong `page_contents` như cũ.

## 13. Gói JS và độ bền

- `src/sync/yflags.ts` (nhẹ, trong gói chính): công tắc `yjsEnabled`, trạng thái máy chủ, sự kiện, lưới an toàn ghi JSON.
  `src/sync/ydoc.ts` (Y.Doc, `yjs`, `@tiptap/y-tiptap`) và `src/sync/yengine.ts` (đẩy/kéo `page_updates`) chỉ nạp lười
  khi kho có trang văn bản. Gói chính tăng ~4 kB so với trước Yjs; `yjs` nằm trong chunk `ydoc-*.js`.
- Không bao giờ dựng JSON từ Y.Doc còn thiếu phần phụ thuộc (`pendingStructs`) hoặc rỗng. Trang như vậy được kéo lại toàn bộ
  nhật ký từ máy chủ (vd: kho Yjs trên máy bị xoá mà con trỏ kéo vẫn giữ).

## 14. Migration cần chạy trên Supabase cloud

`supabase/migrations/20261216000000_page_updates.sql` (sau `20261215000000_subjects.sql`). Chỉ thêm bảng `page_updates`,
cột `page_contents.y_rev`, chính sách RLS, đưa bảng vào `supabase_realtime`, cập nhật `my_usage()`. Chạy lại nhiều lần
vẫn an toàn. Chưa chạy thì app vẫn chạy (cảnh báo trong console, đồng bộ JSON như cũ).

Lưu ý khi so sánh JSON: `jsonb` của Postgres sắp lại thứ tự khoá, nên mọi phép so nội dung dùng `sameJSON` (so sâu),
không so chuỗi — so chuỗi làm mỗi lượt kéo về tưởng là "khác" và ghi đẩy thừa.

## 15. Quay lui khi có sự cố

1. **Tắt nhanh phía máy khách**: `localStorage['fn:yjs-off'] = '1'` (hoặc biến môi trường `VITE_YJS_OFF=1` khi build)
   → trình soạn quay về lưu JSON như cũ, đồng bộ last-write-wins. Bản JSON luôn được giữ mới nên không mất gì.
2. **Bản app cũ** vẫn chạy được với máy chủ đã migrate (cột/bảng mới bị bỏ qua).
3. **Máy chủ**: migration chỉ *thêm* bảng/cột; quay lui = `drop table page_updates; alter table page_contents drop column y_rev;`
   (nội dung JSON vẫn đủ).
4. Dữ liệu Yjs trên máy (`ydocs`, `yupdates`) có thể xoá; lần mở sau sẽ chuyển lại từ JSON.
