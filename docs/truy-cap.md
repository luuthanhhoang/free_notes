# Truy cập (accessibility) — Đợt C

Kiểm tra ngày 10/12/2026 bằng axe-core 4 (chạy trong trang dev, cả giao diện sáng và tối) và đo tương phản token trong `src/index.css`.

## Kết quả axe trên các trang chính

Trang đã quét: Trang chủ, trang văn bản, sổ viết tay, thư mục, Việc cần làm (danh sách + bảng, Hôm nay / Sắp tới / Hộp thư), Lịch (Ngày / Tuần / Tháng / Lịch trình), Ôn tập (tổng quan, duyệt thẻ, thống kê), Tập trung (kèm Phố Mực), Ghi âm, Luyện nói, Tổng kết ngày/tuần, Thùng rác.

Sau khi sửa: **0 lỗi serious/critical** ở cả hai giao diện (lần quét cuối còn một chữ phụ `/80` ở trang Tập trung, đã sửa).

Đã sửa (lỗi axe tìm thấy):
- `label-content-name-mismatch`: nút logo thanh bên ("Mực, về trang chủ"), khối lịch.
- `region`: tiêu đề ẩn của bảng lệnh nằm ngoài hộp thoại → chuyển vào trong; nhãn tiếng Việt ("Bảng lệnh", "Đóng").
- `aria-prohibited-attr`: cột ngày lưới lịch có `aria-label` nhưng không có vai trò → `role="group"`.
- `scrollable-region-focusable`: lưới lịch, bản đồ nhiệt Tập trung, vùng Ôn tập → focus được, có nhãn.
- `nested-interactive`: khối việc / dòng lịch trình là `role=button` chứa checkbox → tên việc thành nút thật, dòng vẫn nhấp được.
- `aria-required-children`: cột Kanban rỗng mang `role=list`.
- `color-contrast`: số ngày ngoài tháng, gợi ý cột trống, chữ phụ có độ mờ (`/40`–`/80`) → dùng `muted-foreground` đầy đủ; placeholder `/70` → `muted-foreground`.
- `aria-input-field-name`, `page-has-heading-one`: vùng soạn thảo có `role=textbox` + nhãn; ô tiêu đề trang nằm trong `h1`; sổ viết tay/thư mục có `h1` ẩn; `heading-order` ở Thống kê ôn tập.

## Tương phản token (WCAG AA)

| Cặp | Sáng | Tối |
|---|---|---|
| foreground / background | 16.99 | 15.13 |
| muted-foreground / background | 5.35 | 6.55 |
| muted-foreground / muted | 4.94 | 5.74 |
| muted-foreground / accent | 4.74 | 5.36 |
| sidebar-foreground / sidebar | 11.72 | 11.91 |
| ink / background | 6.48 | 8.28 |
| ink-foreground / ink | 6.50 | 8.13 |
| destructive / background | 4.99 | 5.80 |
| ring / background (≥3) | 4.32 | 6.88 |

Thay đổi màu (giữ trung tính ấm):
- `--input` sáng `oklch(0.885 0.006 75)` → `oklch(0.66 0.006 75)` (1.37 → 3.02:1); tối `12%` → `35%` trắng (1.38 → 3.2:1). Nền ô nhập/nút outline tối giảm từ `bg-input/30` xuống `/10` để giữ độ sáng nền như cũ; trạng thái vô hiệu dùng `bg-muted`.
- `--tc-orange` sáng `0.6 0.16 55` → `0.56 0.15 55` (4.16 → 4.89); `--tc-yellow` sáng `0.62 0.13 85` → `0.53 0.11 85` (3.68 → 5.33).
- `--border` (1.26 / 1.22) giữ nguyên: viền trang trí, không phải ranh giới duy nhất của điều khiển.

Còn lại có chủ ý: placeholder tiêu đề lớn (`foreground/20–25`) là chữ gợi ý trang trí; trên giấy tối của sổ viết tay, màu chữ `--tc-*` bản tối không dùng (giấy tối đảo màu cả trang).

## Bàn phím

- Vòng focus chung (`:focus-visible`, 2px màu `--ring`) trong `@layer base`, phần tử tự vẽ vòng vẫn thắng.
- Cây trang (thanh bên) theo mẫu WAI-ARIA Tree: roving tabindex, ↑/↓, →/← mở/đóng/vào/ra, Home/End, Enter mở. **Alt+↑/↓** đổi thứ tự, **Alt+→** lồng vào trang phía trên, **Alt+←** đưa ra ngoài một cấp. Mục Yêu thích cũng là tree.
- Lưới lịch Ngày/Tuần: **Alt+↑/↓** dời 15 phút, **Alt+←/→** dời một ngày, **Alt+Shift+↑/↓** đổi độ dài; focus giữ trên khối sau khi dời; toast (vùng live của sonner, nhãn "Thông báo") đọc kết quả.
- Lịch tháng: số ngày là nút có nhãn đầy đủ, `aria-current="date"`.
- Việc cần làm: tên việc là nút (Tab tới, Enter mở). **Alt+↑/↓** đổi thứ tự trong nhóm, **Alt+←/→** chuyển sang nhóm/cột kề bên (Kanban). Đã ghi vào bảng phím tắt.
- Sổ viết tay, danh sách trang: **Alt+↑/↓** đổi chỗ trang.
- Sửa lỗi có sẵn: phím tắt trang Việc cần làm không chạy vì lớp Ghi nhanh đã đóng (`role=dialog inert`) vẫn bị coi là hộp thoại đang mở.

## Trình đọc màn hình, chuyển động, cảm ứng

- `lang="vi"` có sẵn; landmark `aside` (thanh bên), `main`, `nav` (vị trí trang, có `aria-current`).
- Hẹn giờ tập trung: vùng `role=status` riêng, chỉ báo bắt đầu / tạm dừng / tiếp tục / sang nghỉ / kết thúc và mốc còn 5 phút, 1 phút (không đọc từng giây).
- `prefers-reduced-motion`: khối có sẵn rút mọi animation/transition về 0.01ms, Phố Mực và cảnh vườn tắt hẳn; thêm tắt cuộn mượt và `animate-bounce/ping/pulse`.
- Vùng chạm ≥44px trên `pointer: coarse`: giả phần tử `::after` vô hình nới vùng chạm của nút shadcn và nút icon có `aria-label`, không đổi bố cục.

## Test tự động

`src/test/a11y.test.ts` chạy axe-core trong Vitest (happy-dom) trên nút icon, dòng việc, lưới giờ, lịch tháng + lịch trình, kiểm tra phím Alt dời khối, và một ca âm để chắc bộ kiểm tra bắt được lỗi. Tương phản không đo được trong happy-dom.

## Đợt bổ sung (11/12/2026): hộp thoại, ôn thẻ, Môn học

Đã quét axe, cả sáng và tối (chờ hoạt ảnh mở xong rồi mới đo):
- Cài đặt (Tài khoản, Đồng bộ & dữ liệu, Nhập từ app khác, Giao diện), bảng lệnh ⌘K, thư viện mẫu, Ghi nhanh (⌥N), thêm môn học, thêm lịch học, chi tiết việc, hộp xin quyền micro.
- Màn ôn thẻ (mặt trước, mặt sau, nút chấm), trang Môn học (Tổng quan, Ghi chú, Thẻ, Ghi âm, Việc, Lịch), trang Thư mục.

Kết quả: **0 lỗi serious/critical**. Đã sửa:
- Chi tiết việc: ô chọn “Nhắc” và ô số phiên không có nhãn (critical) → có nhãn; mỗi dòng trường là `role=group` mang tên trường.
- Nút chấm điểm ôn thẻ và các chữ màu `amber/emerald/sky-600` (3.2–4.0:1) → `-700` trên toàn app (giao diện tối giữ `-400`).
- Đánh dấu vàng trong trang văn bản ở giao diện tối (chữ sáng trên vàng 55%: 3.1:1) → dùng `--hl-yellow` tối (8.0:1).
- Nhãn màu môn học (“Môn học”, tên môn ở thanh bên, tên khối trong lịch) pha 70–75% màu môn với chữ → 55%; màu sáng như hổ phách nay đạt AA.
- Gắn nhãn cho mọi ô nhập còn thiếu (ô liên kết, tìm trang, việc con, tên việc, ghi chú, nhãn, tên buổi học, địa điểm, tên danh sách, nghĩa trong Tra cứu, việc đang tập trung, số phút trong Tuỳ chỉnh tập trung, tên hiển thị/email/xác nhận xoá trong Cài đặt, tìm biểu tượng, liên kết chia sẻ, gõ đáp án, tỷ lệ nhớ, tìm thẻ, ghi chú bản ghi, công thức LaTeX).
- Trang đăng nhập: lỗi gắn với ô (`aria-invalid` + `aria-describedby` trỏ tới thông báo lỗi).
- Ôn thẻ: có `h1` ẩn “Phiên ôn tập”; lật thẻ thì focus sang nút “Được”, chấm xong thì focus về “Hiện đáp án” (trước đó rơi về `<body>`); vùng đáp án là vùng live để VoiceOver đọc khi lật; nút chấm có `aria-keyshortcuts`.

Bàn phím:
- Thư mục: menu “…” của mỗi thẻ có “Chuyển vào thư mục” (thay cho kéo thẻ thả vào thư mục).
- Cây trang: nút “…” và “+” trong từng dòng không còn là điểm dừng Tab (trước đó mỗi trang thêm 2 điểm dừng). **Shift+F10** hoặc phím Menu trên dòng mở menu thao tác; đóng menu thì focus về dòng. Câu hướng dẫn cho trình đọc màn hình chuyển ra ngoài `role=tree`.

## Còn lại

- Chưa thử VoiceOver trên thiết bị thật (macOS/iPad): cần người dùng thử theo danh sách kiểm tra thiết bị.
- Kéo việc từ khung “Chưa xếp giờ” vào lưới lịch: làm bằng bàn phím qua ô hạn/giờ trong chi tiết việc (chưa có phím tắt riêng).
- Hỏi AI và Nhập (Anki/Notion/Markdown) chỉ quét qua tab Nhập trong Cài đặt; luồng nhập có tệp thật chưa quét.
