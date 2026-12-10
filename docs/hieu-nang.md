# Hiệu năng (đợt C)

Cách đo: `vite build` với `.env.local` (có Supabase), `vite preview`, Chrome headless.
- Lighthouse 12, cấu hình di động mặc định (4G chậm giả lập, CPU 4×), trung vị 3 lần; người dùng quay lại nhưng cache trống (giữ IndexedDB, bỏ SW + cache HTTP).
- Dữ liệu lớn (ghi thẳng IndexedDB): trang 2.000 khối, sổ viết tay 40 trang × 80 nét, 1.000 việc, 5.000 thẻ (50 trang × 100). Đo thời gian tới khi nội dung hiện, CPU 4×, SW ấm.
- Script đo (Lighthouse + Puppeteer) nằm ngoài repo; xem phần "Đo lại" bên dưới.

## Kích thước gói

| | Trước | Sau |
|---|---|---|
| `index-*.js` chưa nén | 1.039 kB | 701 kB |
| `index-*.js` gzip | 321 kB | 225 kB |
| JS trước lần vẽ đầu (gzip) | ~321 kB | 222 kB |
| Client Supabase | trong gói chính | gói riêng 219 kB (57 kB gzip), nạp lười |

Gói `cn` (25 kB) **giữ lại**: nó gộp lớp Tailwind xung đột (thay clsx + tailwind-merge, vốn còn nặng hơn); bỏ sẽ đổi giao diện.

## Lighthouse (trước)

| Trang | Điểm | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|
| Trang chủ | 70 | 3,4 s | 3,9 s | 5 ms | 0,20 |
| Trang văn bản | 70 | 3,3 s | 6,6 s | 32 ms | 0 |
| Việc cần làm | 75 | 3,3 s | 4,6 s | 129 ms | 0 |
| Lịch | 77 | 3,4 s | 4,7 s | 0 | 0 |
| Tập trung | 75 | 3,5 s | 4,8 s | 0 | 0 |

Sau: xem `after` dưới đây (đợt đo lại đang chạy khi phiên kết thúc — **cần điền**).

## Dữ liệu lớn (trước)

| Kịch bản | Hiện sau | Chặn luồng chính | Số nút DOM |
|---|---|---|---|
| Trang chủ | 485 ms | 54 ms | 974 |
| Mở trang 2.000 khối | 1.170 ms | 406 ms | 5.484 |
| Sổ viết tay 40 trang | 714 ms | 39 ms | 1.863 |
| Việc cần làm 1.000 việc | 785 ms | 165 ms | 9.789 |
| Ôn tập 5.000 thẻ | 789 ms | 164 ms | 1.786 |

Hồ sơ CPU trang 2.000 khối: ~150 ms là Liên kết ngược đọc **toàn bộ** bảng `contents` (cả sổ viết tay) và JSON.stringify từng trang, chạy lại mỗi lần trang đang mở tự lưu.

## Đã sửa

- Supabase nạp lười (`loadSupabase()` trong `src/lib/supabase.ts`, client ở `supabaseClient.ts`). Khách không còn phiên → vẽ app ngay; người còn phiên vẫn chờ phiên như trước (tránh tạo trang chào mừng trùng trước lần đồng bộ đầu), nhưng gói Supabase được `modulepreload` song song (script nhỏ trong `index.html`, plugin `startupHints` ở `vite.config.ts`).
- Nạp lười: Cài đặt, Bảng lệnh (gắn khi mở lần đầu, nạp sẵn lúc rảnh), Tra cứu và Nhắc hẹn (gắn sau lần vẽ đầu; `openLookup` gọi sớm được giữ lại). `SyncBadge` tách khỏi Settings.
- Font tự host bằng `@fontsource` (cùng độ đậm), bỏ hai máy chủ Google chặn lần vẽ đầu; preload 4 tệp chữ chính; precache chỉ bộ latin + tiếng Việt.
- Liên kết ngược: chỉ đọc trang văn bản còn sống, quét lúc rảnh, bỏ qua lần tự lưu của chính trang đang mở.
- Số thẻ đến hạn: một lượt đếm dùng chung cho thanh bên / Tập trung / Hôm nay (trước mỗi nơi đọc lại cả kho); bỏ JSON.stringify từng trang khi gom thẻ.
- Thanh bên: số việc đến hạn đếm thẳng trong liveQuery (không dựng mảng 1.000 việc, không vẽ lại khi số không đổi).
- Việc cần làm: `onOpen` ổn định → `TaskRow` (memo) không vẽ lại cả danh sách mỗi lần chọn.

Không làm: tách vendor (React/Dexie) — gói đầu vỡ thành ~20 tệp nhỏ, thêm request trên 4G. `content-visibility` cho trình soạn thảo/danh sách việc — làm lệch cuộn và cắt tay kéo.

## Giữ thành quả

CI build với `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` giả rồi chạy `node scripts/check-bundle-size.mjs`: gói chính ≤ 760 kB, JS lúc mở ≤ 245 kB gzip.

## Việc còn lại

- Điền số Lighthouse/dữ liệu lớn *sau* (đo lại cùng script).
- Danh sách 1.000 việc vẫn dựng ~9.800 nút DOM: cân nhắc dựng dần hoặc ảo hoá (phải giữ kéo thả).
- Thử lại các trang chính trong preview sau khi gộp.
