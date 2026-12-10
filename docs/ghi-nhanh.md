# Ghi nhanh

Một lối vào để ghi mọi thứ trong vài giây, mọi thứ vào **Hộp thư** để xử lý sau.

## Lối vào (cùng mở một thanh nhập)

- Nút nổi `+` trên điện thoại (Trang chủ, Việc cần làm, Lịch học, Môn học; ẩn khi đang ghi âm, nâng lên khi đang tập trung).
- `⌥N` / `Alt+N` trên máy tính (mở/đóng), mục **Ghi nhanh** trong menu Tạo mới.
- Lối tắt trên icon app: `shortcuts` → `/?open=capture` (nhấn giữ icon trên Android; iOS không hỗ trợ shortcuts của web app).
- Chia sẻ từ app khác: `share_target` (POST `/share-target`, chữ + liên kết + ảnh) — Chrome/Edge Android và Chrome desktop đã cài. Safari/iOS không hỗ trợ.

## Thanh nhập

- Gõ một dòng, Enter: có ngày/giờ/lặp (`parseQuick`) → **việc** ngay; có liên kết → **liên kết**; còn lại → **ghi chú**. Nhãn xem trước chạm để đổi việc ↔ ghi chú.
- Ghi âm một chạm (dùng `src/audio/store.ts`, nhãn `ghi-nhanh`), chụp ảnh (`capture="environment"`), chọn ảnh, dán (ảnh hoặc chữ; cả dán thẳng vào ô).
- Ảnh: thu nhỏ ≤ 2200 px, lưu vào bảng `files` cùng mục trong **một giao dịch**, nhận dạng chữ bằng tesseract.js (vie + eng) chạy nền.

## Quyết định: mở rộng Hộp thư sẵn có (không làm trang Hộp thư mới có tab)

Khung **Hộp thư** của Việc cần làm (`/tasks/inbox`) giờ có hai phần: **Ghi nhanh** (ghi chú, liên kết, ảnh + chữ, ghi âm — mới nhất trước) rồi **Việc chưa xếp** (như cũ). Số đếm Hộp thư gộp cả hai.

Vì sao: người dùng đã quen "Hộp thư = chỗ chưa xử lý", nó đã có trong thanh bên, trên điện thoại và trong phím tắt; không phải thêm route/mục thanh bên (giữ Sidebar, router, App gần như nguyên); việc tạo từ một mục ghi nhanh rơi đúng vào cùng chỗ để xếp tiếp. Một trang riêng có tab sẽ tách làm hai nơi phải kiểm.

Xử lý một mục: **Thành việc** (hiểu lại ngày giờ/nhãn, có Hoàn tác) · **Chèn vào trang…** (cuối trang văn bản) · **Vào môn…** (trang "Ghi nhanh" trong thư mục môn, tự tạo) · **Tạo thẻ** (sửa hai mặt, lưu vào "Thẻ ghi nhanh" hoặc trang Ghi nhanh của môn) · **Chép chữ** · **Xoá** (Hoàn tác). Chạm vào mục để sửa chú thích / chữ nhận dạng, "Đọc lại".

## Dữ liệu

- `items` kind mới **`capture`**: `{ type: note|link|image|audio, text, url?, fileId?, memoId?, ocr?, ocrState?, source, createdAt }`.
  Không dùng kind `task` vì ghi chú/ảnh sẽ lẫn vào mọi khung việc, thống kê và đếm.
  Migration `supabase/migrations/20261217000000_capture.sql` (liệt kê đủ mọi kind, chạy lại được); `capture` thêm vào `NEW_KINDS` → máy chủ chưa chạy migration thì mục ở lại trên máy, không hỏng đồng bộ.
- Ảnh: bảng `files` (đồng bộ lên Storage như ảnh trong sổ). `src/lib/cleanup.ts` giữ ảnh của mục còn sống; mục bị xoá thì ảnh thành tệp mồ côi sau 1 giờ (để Hoàn tác được).
- Ghi âm: một Memo bình thường (vẫn có trong Ghi âm) + mục `capture` id cố định `cap-<memoId>` → không trùng; mở app lại thì tạo bù nếu app tắt ngay sau khi lưu bản ghi.
- Chèn vào trang văn bản đi qua `updateDocJSON` (Yjs, docs/yjs.md §7); khi tắt Yjs thì ghi JSON như cũ. Ảnh chèn thành data URL ≤ 1600 px như ảnh dán trong trình soạn.

## Nhanh, ngoại tuyến, không mất gì

- Gói chính chỉ thêm dây nối (~1,3 kB): `CaptureLayer` là chunk lười (12 kB) nạp ngay sau lần vẽ đầu và được precache.
- Thanh nhập luôn nằm trong DOM (`inert` khi đóng); chạm nút → gỡ `inert` + `focus()` ngay trong cú chạm → iOS bật bàn phím. Đo trong preview: React vẽ xong 3,7 ms sau cú chạm, + 150 ms hiệu ứng.
- Chữ gõ dở lưu `localStorage` mỗi lần gõ. Mỗi mục ghi thẳng vào IndexedDB khi bấm. Ảnh chưa đọc xong chữ (`ocrState: pending`) được đọc lại khi mở app/Hộp thư. Chia sẻ: SW cất vào Cache Storage `muc-share` trước, app chỉ xoá sau khi đã ghi Dexie; lần mở sau quét lại mục còn sót.
- OCR lần đầu cần mạng để tải gói ngôn ngữ tesseract (sau đó dùng được ngoại tuyến); mất mạng thì ảnh vẫn lưu, chữ đọc sau.

## Đã kiểm trong preview (375×812 và desktop)

Gõ việc/ghi chú/liên kết; ảnh giả (canvas có chữ) qua ô chụp → OCR "Exam on Friday…"; ghi âm với micro giả (WebAudio) → mục Hộp thư; Thành việc, Chèn vào trang (ảnh + trích dẫn chữ, `yjs: 1`), Vào môn (thẻ + khối ghi âm), Tạo thẻ; `⌥N`; `/?open=capture` khôi phục chữ dở; bản build thật: POST `/share-target` qua SW → `/?share=…` → mục ảnh + chữ + liên kết, Cache Storage được dọn.

## Cần thử trên máy thật

**iPhone / iPad (app trên màn hình chính)**
- [ ] Chạm `+` → bàn phím hiện ngay, thanh nhập nằm trên bàn phím (không bị che), gõ tiếng Việt (Telex) không mất dấu, Enter lưu.
- [ ] Chụp: mở thẳng camera sau; ảnh HEIC được thu nhỏ/lưu; chữ nhận dạng đúng với bảng/giấy thật; tắt mạng rồi chụp → ảnh vẫn lưu, bật mạng mở Hộp thư → chữ hiện.
- [ ] Ghi âm một chạm: lần đầu hiện lời giải thích quyền micro; khoá màn hình giữa chừng → phần đã ghi vẫn vào Hộp thư.
- [ ] Dán: nút Dán hiện bong bóng "Dán" của iOS; dán ảnh chụp màn hình trực tiếp vào ô.
- [ ] Đóng hẳn app khi đang gõ dở → mở lại, chữ còn.
- [ ] Nút `+` không đè thanh home, không đè đồng hồ tập trung.
**Android (Chrome, đã cài)**
- [ ] Nhấn giữ icon → "Ghi nhanh" mở thẳng thanh nhập.
- [ ] Chia sẻ từ Chrome (liên kết), Zalo/Messenger (chữ), Thư viện ảnh (1 và nhiều ảnh) → Mực có trong bảng chia sẻ, mục vào Hộp thư, toast "Đã nhận…". (Cần cài lại hoặc chờ Chrome cập nhật manifest để thấy Mực trong bảng chia sẻ.)
- [ ] Chia sẻ khi Mực đang đóng hẳn và khi đang mở.
**Supabase**
- [ ] Chạy `20261217000000_capture.sql`; mục ghi nhanh đồng bộ sang máy thứ hai (ảnh tải về khi mở Hộp thư).
