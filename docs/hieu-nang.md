# Hiệu năng (đợt C)

Mục tiêu: mở app nhanh trên điện thoại tầm trung, thao tác mượt, có số đo để giữ được về sau.

## Cách đo

- **Trước** = `origin/main` lúc gộp (có Truy cập + Danh sách kiểm tra thiết bị); **sau** = nhánh này. Đo cùng ngày, cùng máy, mỗi bản một `vite preview` riêng.
- Cả hai build với cùng `.env.local` (có Supabase). Thiếu biến Supabase thì client bị bỏ khỏi bundle và số đo sai.
- Script: `scripts/perf/measure.mjs` (Lighthouse 12 + Puppeteer, cài riêng ngoài dự án: `npm i lighthouse@12 --cache <thư mục tạm>`), chạy `node measure.mjs http://localhost:<cổng> out.json 3`.
- **Lighthouse**: cấu hình di động mặc định (4G chậm giả lập, CPU chậm 4×), trung vị 3 lần. Người dùng quay lại nhưng cache trống: giữ IndexedDB, bỏ service worker và cache HTTP trước mỗi lần.
- **Dữ liệu lớn**: ghi thẳng vào IndexedDB của kho khách: trang 2.000 khối, sổ viết tay 40 trang × 80 nét, 1.000 việc, 5.000 thẻ (50 trang × 100). Đo từ lúc điều hướng tới khi nội dung hiện, CPU chậm 4×, service worker đã ấm, trung vị 3 lần. "Chặn luồng chính" = tổng phần vượt 50 ms của các long task trong lúc mở.

## Kích thước gói

| | Trước | Sau |
|---|---|---|
| `index-*.js` chưa nén | 1.044.829 B (1.045 kB) | 706.922 B (707 kB, −32%) |
| `index-*.js` gzip | 323 kB | 227 kB |
| JS tải trước lần vẽ đầu (gzip) | ~323 kB | 224 kB |
| Client Supabase | trong gói chính | gói riêng `supabaseClient-*.js` 219 kB (57 kB gzip), nạp lười |

Gói `cn` (25 kB) **giữ lại**: nó gộp lớp Tailwind xung đột (thay clsx + tailwind-merge, vốn còn nặng hơn); bỏ sẽ đổi giao diện.

## Lighthouse (di động, 4G chậm)

| Trang | Điểm | FCP | LCP | TBT | CLS | JS tải (kB nén) |
|---|---|---|---|---|---|---|
| Trang chủ | 73 → **76** | 3,3 s → **2,4 s** | 3,9 s → **3,8 s** | 2 → **13** ms | 0,19 → **0,20** | 387 → **341** |
| Trang văn bản | 70 → **73** | 3,3 s → **2,5 s** | 6,5 s → **7,0 s** | 24 → **23** ms | 0,00 → **0,00** | 603 → **587** |
| Việc cần làm | 75 → **79** | 3,3 s → **2,5 s** | 4,6 s → **4,8 s** | 143 → **105** ms | 0,00 → **0,00** | 366 → **321** |
| Lịch | 77 → **84** | 3,3 s → **2,7 s** | 4,6 s → **3,8 s** | 0 → **0** ms | 0,00 → **0,00** | 363 → **310** |
| Tập trung | 71 → **79** | 4,5 s → **2,6 s** | 4,9 s → **4,9 s** | 0 → **12** ms | 0,00 → **0,00** | 374 → **304** |

"JS tải" là tổng script Lighthouse thấy trong lần mở (cả gói lười của trang đó).

## Dữ liệu lớn

| Kịch bản | Hiện sau | Chặn luồng chính | Nút DOM |
|---|---|---|---|
| Trang chủ (có dữ liệu lớn) | 468 → **500** ms | 45 → **87** ms | 973 → 998 |
| Số thẻ đến hạn ở thanh bên (5.000 thẻ) | 465 → **474** ms | 45 → **87** ms | 973 → 998 |
| Mở trang 2.000 khối | 1.151 → **845** ms | 399 → **341** ms | 5.484 → 5.509 |
| Mở sổ viết tay 40 trang | 709 → **566** ms | 38 → **45** ms | 1.863 → 1.888 |
| Việc cần làm (1.000 việc) | 761 → **560** ms | 214 → **185** ms | 9.789 → 9.814 |
| Ôn tập (5.000 thẻ) | 734 → **707** ms | 148 → **183** ms | 1.785 → 1.810 |

## Đã sửa

- **Supabase nạp lười** (`loadSupabase()` trong `src/lib/supabase.ts`, client ở `supabaseClient.ts`; `supabase` vẫn là live binding cho mã đồng bộ).
  - Khách (không còn phiên trên máy, không vừa bấm liên kết đăng nhập) vẽ app ngay, Supabase nạp sau khi trang tải xong + 4 giây.
  - Ai còn phiên vẫn chờ phiên như trước (tránh tạo trang chào mừng trùng trước lần đồng bộ đầu), nhưng gói Supabase được `modulepreload` song song với gói chính (script nhỏ trong `index.html`, plugin `startupHints` ở `vite.config.ts`).
- **Màn chờ có sẵn trong `index.html`**: đúng logo của `Splash`, vẽ ngay khi có HTML + CSS thay vì trang trắng tới lúc JS chạy xong. Đây là phần làm FCP giảm mạnh.
- **Nạp lười** Cài đặt và Bảng lệnh (gắn khi mở lần đầu, nạp sẵn sau khi tải xong), Tra cứu và Nhắc hẹn (gắn sau khi trang tải xong; `openLookup` gọi sớm được giữ lại để giao). `SyncBadge` tách khỏi Settings để thanh bên không kéo cả hộp Cài đặt.
- **Liên kết ngược**: chỉ đọc trang văn bản còn sống (trước: đọc cả bảng `contents`, gồm sổ viết tay), quét lúc rảnh, không quét lại mỗi lần chính trang đang mở tự lưu.
- **Số thẻ đến hạn**: một lượt đếm dùng chung cho thanh bên / Tập trung / Hôm nay (trước mỗi nơi tự đọc lại cả kho thẻ); gom thẻ bằng duyệt cây thay vì `JSON.stringify` từng trang.
- **Thanh bên**: số việc đến hạn đếm thẳng trong liveQuery (không dựng mảng mọi việc, số không đổi thì không vẽ lại).
- **Việc cần làm**: `onOpen` ổn định để `TaskRow` (memo) không vẽ lại cả danh sách mỗi lần chọn một việc.

## Đợt di động: gói tải đầu nhỏ hơn, dùng tốt trên màn nhỏ

Đo bằng `npm run build` với `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` giả (như CI), gzip mức 9 (`scripts/check-bundle-size.mjs`).

| JS phải tải trước lần vẽ đầu | Trước | Sau |
|---|---|---|
| `index-*.js` chưa nén | 735,7 kB | 506,9 kB (−31%) |
| Khách (gzip) | 233,1 kB | 163,1 kB (**−30%**) |
| Đã đăng nhập, máy đã đồng bộ (gzip): gói chính + Supabase phải chờ trước khi vẽ | 233,1 + 56,2 = 289,3 kB | 163,1 kB (**−44%**) |

Thứ còn lại trong gói chính (gzip): React DOM 64 kB, Dexie 31 kB, `cn` 10,5 kB, lucide 6 kB — khoảng 112 kB không tách được vì trang chủ cần ngay.
Phần app còn lại ~50 kB, lớn nhất là thanh bên + Không gian (`Sidebar.tsx`, `src/subjects/`, ~15 kB) — đợt này không đụng vì đang có phiên khác sửa.

**Đã tách khỏi đường tải đầu**
- **Đã đăng nhập không chờ Supabase.** Phiên lưu trên máy (khoá `sb-<ref>-auth-token` của supabase-js) và máy này đã từng đồng bộ tài khoản đó (`fn:synced:<id>`) → mở kho của tài khoản ngay (`cachedUser()` trong `src/lib/supabase.ts`); Supabase + bộ máy đồng bộ nạp sau lần vẽ đầu. Ai chờ "lần đồng bộ đầu" (trang chào mừng, chuyển trang sang Yjs) vẫn chờ như cũ (`beginFirstSync`). Gợi ý `modulepreload` Supabase giờ chỉ còn khi vừa bấm liên kết đăng nhập hoặc máy chưa đồng bộ tài khoản.
  Kèm sửa: mở app khi **mất mạng mà phiên đã hết hạn** → trước rơi về kho Khách trống; giờ giữ kho của tài khoản (supabase-js vẫn giữ phiên trên máy), có mạng lại thì tự làm mới phiên và đồng bộ.
- **Radix** (menu, popover, hộp thoại, chú thích + floating-ui, ~36 kB gzip): `src/components/ui/{dropdown-menu,popover,dialog,tooltip}.tsx` giờ là vỏ mỏng (`lazy.tsx`), bản thật ở `*.impl.tsx`, một gói `radix-impl` nạp sẵn ngay sau khi trang tải xong. Chưa nạp mà bấm nút mở → nạp rồi mở luôn (test `lazy.test.ts`). `TooltipProvider` không còn là Provider của Radix (bọc cả app, đổi về sau sẽ gắn lại toàn bộ); mỗi chú thích có Provider riêng, còn "vừa đóng chú thích thì chú thích kế hiện ngay" làm lại bằng cờ chung.
- **sonner** (`src/lib/toast.ts`): `toast()` gọi lúc nào cũng được, thông báo được giữ tới khi hộp thông báo gắn xong (sau khi trang tải, hoặc ngay khi có thông báo đầu).
- **Bộ máy đồng bộ** (`engine.ts`): trạng thái dùng chung tách ra `src/sync/state.ts`.
- **Ôn tập**: số thẻ đến hạn ở thanh bên tách ra `src/review/due.ts`, bộ máy Ôn tập (FSRS, xếp lượt) nạp khi đếm.
- **Tập trung**: ô hẹn giờ nổi nạp lười (gắn ngay nếu đang có phiên); thống kê và tên loài cây chỉ nạp lúc xong phiên.
- Thùng rác, hộp mời đưa ghi chú khách vào tài khoản, trang chào mừng, `Topbar` (trang chủ chỉ cần nút mở thanh bên: `SidebarToggle.tsx`).

**Ngân sách** (`npm run build` tự chạy `scripts/check-bundle-size.mjs`; CI chạy riêng sau build): gói chính ≤ 530 kB, JS trước lần vẽ đầu ≤ 172 kB gzip, CSS ≤ 38 kB gzip, và mọi gói JS phải có trong danh sách lưu sẵn của service worker (ngoại tuyến).

**Màn nhỏ / cảm ứng** (chỉ khi `pointer: coarse`, máy tính giữ nguyên; danh sách thử trên máy thật: `docs/kiem-tra-may-that.md`)
- Dòng thanh bên 32 → 40 px, mục menu ≥ 40 px, ô tích việc trong trang văn bản có vùng chạm 40 px (`src/pwa/pwa.css`); tab Cài đặt 40 px.
- Thanh trên của trang: ☆ và "…" luôn thấy (trước bị đẩy ra ngoài mép ở sổ viết tay trên iPhone), tên trang giữ tối thiểu 80 px, nhóm công cụ cuộn ngang không hiện thanh cuộn.
- Thanh bút xuống hàng thay vì cuộn ngang (Hoàn tác / Làm lại không bị giấu).
- Bàn phím ảo (`src/lib/keyboard.ts`): đo phần bị che (`--keyboard-inset`), đẩy con trỏ lên khi bàn phím hiện, trình soạn văn bản giữ con trỏ trên bàn phím khi gõ (`scrollMargin`). Chrome Android: `interactive-widget=resizes-content`.

## Đã thử, không giữ

- **Font tự host (@fontsource)**: FCP tốt hơn chút nhưng LCP trang chủ 3,8 → 4,7 s và precache +470 kB. Giữ Google Fonts (`display=swap`, SW lưu đệm như cũ).
- **Tách vendor** (React/Dexie thành gói riêng để cache lâu): gói đầu vỡ thành ~20 tệp nhỏ, thêm request trên 4G.
- **`content-visibility`** cho trình soạn thảo / danh sách việc: lệch vị trí cuộn và cắt tay kéo việc.
- **Ảo hoá danh sách việc**: chưa làm, vì phải giữ kéo thả giữa nhóm.

## Giữ thành quả

CI (`.github/workflows/ci.yml`) build với `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` giả rồi chạy `node scripts/check-bundle-size.mjs` (`npm run build` cũng tự chạy; trên máy thiếu biến Supabase chỉ cảnh báo). Ngưỡng hiện tại: xem mục "Đợt di động" ở trên.

Trên CI, script dừng với lỗi nếu không thấy gói `supabaseClient-*.js` (build thiếu biến). Nâng ngưỡng chỉ khi đã cân nhắc nạp lười, và ghi lý do vào đây.

## Còn mở

- **LCP trang văn bản** chậm hơn một chút (6,5 → 7,0 s) dù JS ít hơn; LCP là đoạn văn trong trình soạn thảo, chờ gói `extensions` (~100 kB gzip) và TipTap. Hướng tiếp: tách bớt extension ít dùng (bảng, toán, code) ra khỏi gói chính của trình soạn thảo.
- **Chặn luồng chính lúc mở trang chủ** 45 → 87 ms: khách không còn qua màn chờ, nên dựng cả không gian làm việc trong một lượt. Vẫn dưới ngưỡng TBT tốt, nhưng có thể chia nhỏ (dựng thanh bên trước).
- **Ôn tập 5.000 thẻ**: chặn luồng chính không giảm (148 → 183 ms, trong sai số giữa các lần đo); phần nặng là đọc và giải mã 50 trang thẻ từ IndexedDB. Hướng tiếp: chỉ mục thẻ riêng.
- **Danh sách 1.000 việc** vẫn dựng ~9.800 nút DOM: dựng dần hoặc ảo hoá (phải giữ kéo thả).
- Số Lighthouse dao động ±0,3 s giữa các lần; so sánh nên dùng trung vị ≥ 3 lần, cùng máy, cùng lúc.
