# Mực trên màn hình chính (PWA): đã làm gì và tự kiểm tra thế nào

## Đã làm

| Hạng mục | Ở đâu |
|---|---|
| Manifest: `id`, `scope`, `start_url`, `display: standalone`, màu khớp nền sáng, icon any + maskable, 4 lối tắt, 2 ảnh chụp màn hình | `public/manifest.webmanifest` |
| Icon, apple-touch-icon 180px, 88 ảnh khởi động iOS (22 cỡ máy × dọc/ngang × sáng/tối), tự chèn thẻ `<link>` | `npm run pwa:assets` → `scripts/pwa-assets.mjs` (sharp) |
| Ảnh chụp màn hình cho hộp cài đặt Android | `npm run pwa:screenshots` (cần `vite preview --port 5181` đang chạy; dùng Chrome có sẵn trên máy) |
| Thẻ iOS/Android, `viewport-fit=cover`, `theme-color` đổi theo sáng/tối ngay từ lúc tải | `index.html`, `src/lib/theme.tsx` |
| Safe-area: khung app, ngăn kéo thanh bên, hộp thoại, tấm Tra cứu, toast; thanh công cụ sổ viết tay đã tự đệm từ trước | `src/pwa/pwa.css`, `src/App.tsx`, `src/lookup/LookupLayer.tsx`, `src/main.tsx` |
| Chặn kéo-để-tải-lại và nảy trang, không tự phóng to khi chạm ô nhập (iOS), không bôi đen chữ trên nút, ẩn thanh cuộn ngang trên máy cảm ứng | `src/pwa/pwa.css`, `src/pwa/setup.ts` |
| Nút quay lại khi chạy như app (mở thẳng một trang con thì nút đưa về trang chủ) | `src/components/Topbar.tsx`, `src/lib/router.ts` |
| Liên kết ngoài mở bằng trình duyệt hệ thống; liên kết nội bộ đi bằng router | `src/pwa/setup.ts` |
| Gợi ý cài đặt: Android dùng `beforeinstallprompt`, iOS hướng dẫn "Chia sẻ → Thêm vào MH chính"; chỉ ở trang chủ, từ lần mở thứ hai, đóng một lần là thôi | `src/pwa/PwaLayer.tsx` |
| Bản mới tự vào lúc không gián đoạn: vừa mở app (hoặc quay lại sau ≥ 5 phút) mà chưa chạm gì thì đổi ngay; rời app (chuyển app, khoá máy) thì lưu nốt rồi đổi trong nền; đang dùng thì hỏi "Có bản mới — Tải lại". Tự kiểm tra mỗi giờ và mỗi lần quay lại app. Trang cũ đòi gói lười đã bị xoá sau khi deploy → tự tải lại | `vite.config.ts` (`registerType: 'prompt'`), `src/pwa/setup.ts` |
| Giữ dữ liệu: `navigator.storage.persist()` | `src/pwa/setup.ts` |
| Thông báo nhắc hẹn: xin quyền ngay trong cú bấm Lưu; Safari thường → giải thích phải thêm vào MH chính; đã chặn → chỉ đường bật lại | `src/pwa/notify.ts`, `src/planner/EventDialog.tsx` |

Quyết định:
- `apple-mobile-web-app-status-bar-style: default`: thanh trạng thái tô bằng `theme-color` (sáng `#fcfbf9`, tối `#12110f`), chữ giờ/pin tự đủ tương phản. `black-translucent` cho nội dung tràn lên dưới thanh trạng thái nhưng chữ giờ luôn trắng, khó đọc trên nền sáng.
- Icon giữ ô tím mực + nét trắng như logo trong thanh bên (đồng bộ nhận diện); màu thanh trạng thái/nền dùng trung tính ấm.
- Không tự làm cử chỉ vuốt từ mép: iOS (từ 12.2) đã có vuốt mép trái để quay lại trong app màn hình chính, Android có nút/cử chỉ Back hệ thống; tự làm thêm sẽ quay lại hai lần.
- Nhắc hẹn chỉ chạy khi Mực đang mở (đã chốt): iOS dừng JavaScript khi app chạy nền.

## Lưu ý quan trọng trên iOS

- **App trên màn hình chính có kho dữ liệu riêng, tách khỏi Safari.** Ghi chú tạo trong Safari không tự xuất hiện trong app. Cách mang sang: đăng nhập (đồng bộ), hoặc Cài đặt → Sao lưu → Tải bản sao lưu trong Safari, rồi Khôi phục trong app.
- Xoá app khỏi màn hình chính là xoá luôn kho dữ liệu của nó (trừ phần đã đồng bộ).
- iOS chỉ đọc manifest/icon/ảnh khởi động **lúc thêm vào MH chính**. Đổi icon xong phải xoá app đi rồi thêm lại mới thấy.

## Danh sách tự kiểm tra

Trước khi thử: deploy bản mới, mở trang trong trình duyệt hai lần (để service worker lấy bản mới).

### iPhone (Safari, iOS 16.4+)

- [ ] Trang chủ trong Safari, lần mở thứ hai: hiện thẻ "Dùng Mực như một ứng dụng" ở mép trên, có hướng dẫn Chia sẻ → Thêm vào MH chính. Bấm × → mở lại không hiện nữa.
- [ ] Chia sẻ → Thêm vào MH chính: tên gợi ý là "Mực", icon ô tím nét trắng, không viền trắng/đen lạ.
- [ ] Mở từ icon: có màn hình khởi động (nền ngà + logo), sau đó vào thẳng trang chủ, không có thanh địa chỉ.
- [ ] Đổi máy sang giao diện tối (Cài đặt → Màn hình) rồi mở lại: màn hình khởi động nền tối, thanh trạng thái tối, chữ giờ/pin đọc được. Giao diện sáng cũng vậy.
- [ ] Tai thỏ / Dynamic Island không che thanh trên; xoay ngang: nội dung không chui vào tai thỏ hai bên.
- [ ] Thanh home (vạch dưới đáy) không đè lên thanh công cụ sổ viết tay, ngăn kéo thanh bên (dòng tài khoản), tấm Tra cứu, toast.
- [ ] Kéo trang chủ xuống tận cùng/kéo lên quá đầu: không nảy cả khung app, không tải lại trang.
- [ ] Chạm ô tìm kiếm, ô thêm việc, ô tiêu đề: màn hình **không** tự phóng to. Chụm hai ngón vẫn phóng được ở trang văn bản.
- [ ] Nhấn giữ nút trên thanh bên / menu: không bôi đen chữ, không bật menu Sao chép.
- [ ] Mở một trang → có nút ‹ ở góc trên trái → về trang trước. Vuốt từ mép trái cũng quay lại.
- [ ] Bấm một liên kết ngoài trong trang ở chế độ xem (hoặc liên kết chia sẻ): mở bằng Safari, quay lại app vẫn ở chỗ cũ.
- [ ] Ghi chú đã tạo trong Safari **không** có trong app (đúng như dự kiến); đăng nhập hoặc khôi phục bản sao lưu thì có.
- [ ] Thông báo: Lịch học → thêm buổi học có nhắc → Lưu: iOS hỏi quyền thông báo (chỉ trong app màn hình chính). Trong Safari thường: hiện giải thích cần thêm vào MH chính, không hỏi gì.
- [ ] Đặt nhắc trước 1–2 phút, để app mở: đến giờ có âm báo + toast. Chuyển sang app khác rồi quay lại trong vòng 15 phút: vẫn được nhắc bù. (Không có thông báo khi Mực đã đóng hẳn: đúng thiết kế.)
- [ ] Cài đặt → Thông báo → Mực có mục bật/tắt; tắt đi rồi lưu buổi học có nhắc: hiện hướng dẫn bật lại.
- [ ] Bản mới: deploy một thay đổi nhỏ, mở app và không chạm gì: trong vài giây app tự tải lại sang bản mới. Đang gõ dở thì chỉ hiện "Có bản mới của Mực — Tải lại"; chuyển sang app khác rồi quay lại: đã là bản mới, chữ vừa gõ vẫn còn.
- [ ] Tắt mạng (chế độ máy bay) rồi mở app từ icon: vẫn vào được, mở được trang cũ.

### iPad (Safari, iPadOS 16.4+)

- [ ] Như iPhone, thêm: màn hình khởi động đúng cỡ khi mở ở dọc và ngang, sáng và tối.
- [ ] Split View / Slide Over: khung app co giãn đúng, không tràn ngang.
- [ ] Sổ viết tay: vẽ bằng Apple Pencil như trong Safari (không bị cử chỉ hệ thống chặn), chụm phóng trang giấy vẫn chạy.
- [ ] Bàn phím rời: ⌘K mở tìm kiếm.

### Android (Chrome)

- [ ] Lần mở thứ hai ở trang chủ: thẻ gợi ý có nút "Cài đặt" → hộp cài đặt của Chrome có ảnh chụp màn hình và mô tả. Bấm "Để sau" → không hiện nữa.
- [ ] Icon trên màn hình chính tròn/vuông theo launcher, logo không bị cắt (icon maskable).
- [ ] Mở từ icon: màn hình chờ nền ngà + logo, thanh trạng thái cùng màu nền app (sáng/tối theo giao diện).
- [ ] Nhấn giữ icon: có 4 lối tắt Trang mới, Sổ viết tay mới, Tập trung, Ôn tập. Mỗi lối tắt mở đúng chỗ; tải lại trang sau đó không tạo thêm trang mới.
- [ ] Kéo xuống ở đầu trang: không tải lại trang.
- [ ] Nút/cử chỉ Back hệ thống: quay lại trang trước trong Mực; ở trang chủ thì thoát app.
- [ ] Liên kết ngoài mở bằng Chrome (hoặc tab tuỳ chỉnh), không thay mất app.
- [ ] Thông báo nhắc hẹn: xin quyền khi lưu buổi học có nhắc; nhắc hiện ra khi đang ở app khác (Mực vẫn mở nền).
- [ ] Cài đặt hệ thống → Ứng dụng → Mực → Bộ nhớ: dữ liệu không bị dọn khi máy đầy (đã xin lưu trữ bền).
- [ ] Bản mới và chế độ máy bay: như iPhone.

## Gợi ý cho các phiên khác (chưa sửa vì nằm trong khu của họ)

- `src/focus/alerts.ts`: `icon: '/favicon.svg'` → Android không hiện được icon SVG trong thông báo; nên dùng `/icons/icon-192.png` (thêm `badge` nếu muốn). `src/focus/store.ts:305` gọi `Notification.requestPermission()` ngoài cú bấm của người dùng → iOS bỏ qua; nên dùng `ensureNotifications()` trong `src/pwa/notify.ts` từ nút bấm.
- `src/focus/FocusWidget.tsx`: kẹp vị trí bằng `innerHeight - MARGIN`, chưa trừ `env(safe-area-inset-bottom)` → kéo xuống sát đáy có thể nằm dưới thanh home.
- Sổ viết tay: nhóm nút bên phải thanh trên rộng ~344px, trên iPhone dọc (375px) không đủ chỗ; nay nhóm này cuộn ngang được (`Topbar.tsx`), nhưng nên gom bớt nút vào menu "…" trên màn hẹp.
- Hộp thoại Cài đặt trên điện thoại: nút × đè lên tab cuối ("Giao diện").
