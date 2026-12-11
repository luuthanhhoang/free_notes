# Thử trên máy thật — đợt "mở nhanh trên điện thoại, dùng tốt trên màn nhỏ"

Đợt này đã thử bằng Chrome giả lập (375×812, 768×1024, có cảm ứng) và Safari trong iOS Simulator (iPhone 17, bàn phím ảo thật).
Dưới đây là những thứ **giả lập không thử được**, cần thử trên máy thật. Danh sách đầy đủ của cả app (bút, ghi âm, thông báo, cài lên màn hình chính…) vẫn ở [kiem-tra-thiet-bi.md](kiem-tra-thiet-bi.md); làm danh sách này trước vì nó chạm phần vừa đổi.

Đúng như mong đợi → đánh `[x]`. Sai → ghi vào dòng **Lỗi:** (máy, iOS/Android, đang mở trang nào, làm gì).

Thông tin chi tiết về các thay đổi: [hieu-nang.md](hieu-nang.md) (mục "Đợt di động").

---

## 1. Mở app trên mạng yếu (rủi ro cao: đổi cách khởi động)

- [ ] **M1. Đã đăng nhập, mở lại app.** Đóng hẳn app (vuốt khỏi đa nhiệm), mở lại từ icon. → Thấy ngay ghi chú của tài khoản (không qua màn chờ logo lâu). Vài giây sau huy hiệu đồng bộ ở thanh bên chuyển "Đã đồng bộ"; sửa một trang ở máy khác thì máy này nhận được.
  Lỗi:
- [ ] **M2. Mạng yếu thật.** iPhone: Cài đặt → Nhà phát triển → Network Link Conditioner → "3G" hoặc "Very Bad Network" (cần bật chế độ nhà phát triển qua Xcode), hoặc đơn giản đứng chỗ sóng yếu. Xoá dữ liệu trang web của Mực trong Safari rồi mở lại. → Logo hiện ngay, trang chủ có trong vài giây; menu "Tạo mới", "…" bấm được ngay sau khi trang hiện (lần bấm đầu có thể trễ nửa giây, không được mất lần bấm).
  Lỗi:
- [ ] **M3. Không mạng, phiên đã cũ.** Để app không mở ≥ 2 giờ (phiên đăng nhập hết hạn), bật Chế độ máy bay, mở app. → Vẫn thấy ghi chú của **tài khoản** (không phải kho "Khách" trống), sửa được. Tắt chế độ máy bay → tự đồng bộ trong khoảng một phút, không cần đăng nhập lại.
  Lỗi:
- [ ] **M4. Đăng xuất ở máy khác / đổi mật khẩu.** Trên máy tính: Cài đặt → Tài khoản → đổi mật khẩu (thu hồi phiên các máy khác). Mở app trên điện thoại. → Lúc đầu có thể thấy ghi chú cũ, vài giây sau chuyển về trang đăng nhập / kho khách; không mất ghi chú chưa đồng bộ (đăng nhập lại thì chúng đẩy lên).
  Lỗi:
- [ ] **M5. Máy mới đăng nhập lần đầu.** Trên một máy/trình duyệt chưa từng dùng tài khoản: đăng nhập. → Như trước: chờ đồng bộ lần đầu rồi mới thấy ghi chú; **không** có trang "Bắt đầu với Mực" bị tạo trùng.
  Lỗi:
- [ ] **M6. Thông báo nhỏ (toast).** Xoá một trang → thấy "Đã chuyển … vào thùng rác" + nút Hoàn tác ngay; bấm Hoàn tác được. Mở app xong làm việc này ngay lập tức (trong 1–2 giây đầu) cũng phải thấy thông báo.
  Lỗi:
- [ ] **M7. Ngoại tuyến hoàn toàn.** Mở app một lần khi có mạng, đợi 10 giây, bật Chế độ máy bay, đóng hẳn app, mở lại. Đi qua: trang chủ, một trang văn bản, một sổ viết tay, Ôn tập, Lịch, Cài đặt, menu "…". → Không trang nào trắng hay báo lỗi tải.
  Lỗi:

## 2. Bàn phím ảo (rủi ro cao)

- [ ] **K1. Gõ ở cuối trang dài (iPhone dọc).** Mở trang văn bản dài, chạm vào dòng cuối, gõ rồi Enter nhiều lần. → Dòng đang gõ luôn nằm **trên** bàn phím (đã thử được trong Simulator; cần xác nhận trên máy thật, nhất là khi có thanh gợi ý từ / bàn phím tiếng Việt Telex).
  Lỗi:
- [ ] **K2. Gõ ở giữa trang, rồi chạm xuống dưới.** Đang gõ ở giữa, chạm vào đoạn gần đáy màn hình. → Đoạn đó tự cuộn lên trên bàn phím.
  Lỗi:
- [ ] **K3. Ô nhập trong hộp thoại.** Cài đặt → Tài khoản → sửa tên; Lịch → thêm buổi học → ô tên; Ôn tập → Sửa thẻ. → Ô đang gõ không bị bàn phím che; hộp thoại không nhảy lung tung khi bàn phím hiện/ẩn.
  Lỗi:
- [ ] **K4. Android (Chrome).** Như K1–K3. Thêm: mở sổ viết tay, chạm "Hộp chữ" để gõ chữ → thanh bút ở đáy nổi lên trên bàn phím (không bị che), ẩn bàn phím thì về chỗ cũ.
  Lỗi:
- [ ] **K5. iPad + bàn phím rời (Magic Keyboard).** Gõ bình thường. → Không có khoảng trống lạ ở đáy, trang không tự cuộn khi không cần.
  Lỗi:

## 3. Chạm bằng ngón tay (màn nhỏ)

- [ ] **T1. Thanh bên (iPhone).** Mở ngăn kéo thanh bên: các dòng cao hơn trước (≈ 40 px). Chạm từng mục, chạm mũi tên mở rộng thư mục, nút "…" và "+" ở mỗi dòng. → Trúng ngay, không mở nhầm dòng bên cạnh.
  Lỗi:
- [ ] **T2. Menu.** "Tạo mới" và "…" của trang: mỗi mục cao ≈ 40 px, chạm đúng mục; menu con "Chuyển vào không gian" mở được bằng chạm.
  Lỗi:
- [ ] **T3. Ô tích việc trong trang văn bản.** Danh sách việc (gõ `[]`): chạm cạnh ô tích (hơi lệch trái/trên/dưới) vẫn tích được; chạm vào chữ ngay sau ô tích thì **không** tích (đặt con trỏ để sửa chữ).
  Lỗi:
- [ ] **T4. Thanh trên của sổ viết tay (iPhone dọc).** Tên sổ vẫn đọc được (ít nhất vài chữ), nút ☆ và "…" luôn thấy ở mép phải; các nút công cụ ở giữa vuốt ngang để xem hết.
  Lỗi:
- [ ] **T5. Thanh bút (iPhone dọc, iPad dọc có thanh bên).** Thanh bút xuống hai hàng, thấy đủ Hoàn tác / Làm lại / Cài đặt bút; vẽ bằng bút ngay sát thanh bút không bị nhận nhầm là chạm nút.
  Lỗi:
- [ ] **T6. Chú thích (tooltip) với Apple Pencil.** Đưa bút lơ lửng trên các nút thanh trên. → Không bật chú thích làm nuốt mất lần chạm đầu (lỗi cũ, phải vẫn hết).
  Lỗi:
- [ ] **T7. Cài đặt (iPhone).** Các tab Tài khoản / Đồng bộ & dữ liệu / Nhập… cao hơn, vuốt ngang xem tab cuối được.
  Lỗi:

## 4. Vùng an toàn (tai thỏ, thanh home) — xoay máy

- [ ] **S1. iPhone xoay ngang.** Trang chủ, trang văn bản, sổ viết tay, phiên ôn: không nút nào nằm dưới tai thỏ / Dynamic Island; thanh bút và nút chấm điểm Ôn tập không đè lên thanh home.
  Lỗi:
- [ ] **S2. App mở từ màn hình chính (không có thanh Safari).** Phiên ôn: 4 nút chấm điểm nằm trên thanh home, chạm thoải mái. Ngăn kéo thanh bên: dòng "Khách"/tài khoản ở đáy không bị thanh home che.
  Lỗi:

## Đã thử trong giả lập (không cần thử lại trừ khi thấy lạ)

- Không trang nào tràn ngang ở 375 px: trang chủ, ngăn kéo thanh bên, trang văn bản, sổ viết tay, thư mục, không gian, Ôn tập + phiên ôn, Cài đặt, popover Chia sẻ (khách).
- Nút chấm điểm phiên ôn ≈ 82×56 px, có đệm thanh home.
- Menu / popover / hộp thoại nạp lười: bấm trước khi kịp nạp vẫn mở đúng (có test tự động `src/components/ui/lazy.test.ts`).

## Chưa thử được, cần người thật

- Hộp **Chia sẻ khi đã đăng nhập** (công tắc công khai, chép liên kết): Simulator không có tài khoản thử.
- **Nét bút Apple Pencil / S Pen, áp lực, tì tay**: xem P1–P8 trong [kiem-tra-thiet-bi.md](kiem-tra-thiet-bi.md).
- **Bàn phím tiếng Việt** (Telex/VNI, gõ dấu trong trình soạn): Simulator chỉ có bàn phím tiếng Anh.
