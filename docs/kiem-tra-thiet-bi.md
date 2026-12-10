# Kiểm tra Mực trên thiết bị thật

Danh sách để tự thử trên **iPad + Apple Pencil**, **iPhone** và **Android**. Mọi tính năng dưới đây mới chỉ được thử trong trình duyệt máy tính có giả lập điện thoại/cảm ứng. Những gì giả lập không làm được (bút thật, micro Safari, thông báo, cài lên màn hình chính, camera, khoá màn hình) phải thử ở đây.

Cách dùng:
- Làm theo thứ tự. Trong mỗi thiết bị, mục **⚠ rủi ro cao** nằm trên cùng: đó là chỗ từng hỏng hoặc dễ hỏng nhất.
- Đúng như mong đợi → đánh `[x]`. Sai → ghi ngắn vào dòng **Lỗi:** rồi xem phần [Báo lỗi](#báo-lỗi).
- Chi tiết từng khu: `docs/pwa-man-hinh-chinh.md`, `docs/ghi-am.md`, `docs/ghi-nhanh.md`, `docs/yjs.md`.

---

## Chuẩn bị

- [ ] **Bản mới nhất.** Deploy nhánh `main` mới nhất. Mở trang trong Safari/Chrome **hai lần** (hoặc kéo xuống làm mới) để service worker lấy bản mới. Ghi lại giờ deploy: ______
- [ ] **Thêm vào màn hình chính** (iPhone, iPad: Safari → Chia sẻ → Thêm vào MH chính; Android: Chrome → ⋮ → Cài đặt ứng dụng). Từ đây **luôn mở Mực từ icon**, trừ khi mục ghi "trong Safari".
- [ ] **Đăng nhập** cùng một tài khoản trên mọi máy (Cài đặt → Tài khoản). App trên màn hình chính có kho riêng, tách khỏi Safari: ghi chú tạo trong Safari không tự sang app.
- [ ] **Bật thông báo**: Lịch học → thêm buổi học có "Nhắc trước" → Lưu → Cho phép. (iOS chỉ hỏi khi mở từ icon, iOS/iPadOS 16.4+.)
- [ ] **Quyền micro và camera**: sẽ được hỏi ở lần ghi âm/chụp đầu tiên; chọn Cho phép.
- [ ] Ghi lại máy và phiên bản: iPad ______ (iPadOS ____, Pencil đời ____), iPhone ______ (iOS ____), Android ______ (Android ____, Chrome ____).

---

## iPad + Apple Pencil

### ⚠ Rủi ro cao

**Bút và ngón tay** (từng nhầm bút với ngón, nét đứt)
- [ ] **P1. Bút bấm nút.** Mở một sổ viết tay. Chạm bút vào nút trên thanh trên, hộp bút, nút micro, ⋯, danh sách trang. → Nhận ngay lần chạm đầu, không phải chạm hai lần.
  Lỗi:
- [ ] **P2. Tách bút/ngón.** Viết một nét bằng bút. → Hiện "Đã nhận bút cảm ứng"; từ đó vuốt một ngón chỉ cuộn, không vẽ.
  Lỗi:
- [ ] **P3. Tì lòng bàn tay.** Đặt cả bàn tay lên màn hình rồi viết một câu. → Không có vết lạ ở chỗ lòng bàn tay, nét bút không mất đoạn nào.
  Lỗi:
- [ ] **P4. Nét liền.** Viết nhanh một câu dài, cả chữ nhỏ. → Nét liền, không đứt, không giật, không trễ rõ.
  Lỗi:
- [ ] **P5. Áp lực.** Viết nhẹ tay rồi ấn mạnh. → Nhẹ vẫn rõ nét; mạnh thì dày hơn, chuyển mượt.
  Lỗi:
- [ ] **P6. Chụm phóng to.** Chụm/mở hai ngón trên trang giấy, rồi trên nền xám ngoài trang. → Trang phóng quanh điểm giữa hai ngón, nhả tay thì nét sắc lại, không nhảy chỗ; cả app không bị phóng.
  Lỗi:
- [ ] **P7. Gạch xoá.** Gạch đi gạch lại nhanh lên một chữ. Rồi viết "mmm", "www" ở chỗ trống. → Chữ bị gạch biến mất (không để lại nét gạch); "mmm"/"www" không bị xoá.
  Lỗi:
- [ ] **P8. Nhấn giữ.** Nhấn giữ bút, rồi ngón tay trên trang. → Không hiện kính lúp, menu Sao chép hay vùng bôi đen.
  Lỗi:

**Ghi âm trong sổ** (từng không chạy trên bản production)
- [ ] **P9. Ghi lần đầu.** Bấm micro bằng bút → hộp giải thích → Safari hỏi quyền → Cho phép. → Nút đỏ đếm giây.
  Lỗi:
- [ ] **P10. Nghe lại.** Vừa ghi vừa viết vài dòng, dừng, rồi micro › Nghe lại. → Phát ra loa ngoài (kể cả khi gạt nút im lặng); nét hiện dần theo tiếng; chạm một nét thì tua tới lúc viết nét đó. Nếu phải bấm Phát hai lần mới chạy, ghi lại.
  Lỗi:
- [ ] **P11. Từ chối micro.** Cài đặt iPad → Safari/Mực → Micro: Từ chối; bấm micro lại. → Thông báo chỉ đường vào Cài đặt, không treo.
  Lỗi:

### Công cụ viết tay mới
- [ ] **P12. Nghiêng bút.** Bút › Chì, nghiêng hẳn bút. → Nét to và nhạt như tô bóng. Bút › Bi: nét đều.
- [ ] **P13. Bút lơ lửng** (iPad M2 trở lên). Đưa bút gần màn hình không chạm. → Thấy chấm xem trước màu/cỡ; với tẩy thấy vòng tròn.
- [ ] **P14. Chạm ngón.** Chạm nhanh hai ngón → hoàn tác; ba ngón → làm lại; chạm đúp một ngón → đổi bút ↔ công cụ vừa dùng.
- [ ] **P15. Tẩy.** Tẩy › Một phần: tẩy ngang giữa chữ chỉ mất đoạn đó. Tẩy › Chỉ dạ quang: chữ còn nguyên.
- [ ] **P16. Nắn hình.** Vẽ tròn/chữ nhật/đường thẳng rồi giữ yên bút ~0,5 giây. → Được nắn gọn. Dạ quang › Kẻ thẳng: vệt thẳng.
- [ ] **P17. Thước, Hình, Khung phóng to.** Nút + › Thước kẻ: kéo một ngón, xoay hai ngón, viết sát mép ra đường thẳng. Khung phóng to: viết ở dải dưới, chữ hiện đúng chỗ trên trang, viết tới vạch đứt thì tự dời.
- [ ] **P18. Lasso.** Khoanh nhóm nét: kéo, co giãn, xoay (tay nắm tròn), đổi màu, nút T chuyển thành chữ gõ, chép PNG, lưu nhãn dán.
- [ ] **P19. Băng che, dấu trang, chế độ đọc, vùng liên kết.** Mỗi thứ chạm bằng bút và bằng ngón đều đúng như mô tả trong menu.
- [ ] **P20. Đồng hồ tập trung trong sổ.** Bắt đầu 25 phút ở Tập trung, mở sổ. → Đồng hồ nổi nằm **trên** hộp bút, không che nút nào. *(Đã sửa đợt này.)*
  Lỗi:

### Màn hình chính, giao diện
- [ ] **P21. Ảnh khởi động** đúng cỡ khi mở ở dọc và ngang, sáng và tối.
- [ ] **P22. Split View / Slide Over**: khung co giãn đúng, không tràn ngang. Bàn phím rời: ⌘K mở tìm kiếm, ⌥N mở Ghi nhanh.

### Nhập tệp
- [ ] **P23. ⚠ Nhập .apkg.** Chép một tệp `.apkg` vào app Tệp. Mực → Cài đặt → Nhập từ app khác → Anki → chọn tệp. → Tệp **không bị mờ** trong bảng chọn; nhập xong thấy bộ thẻ, ảnh, âm thanh phát được. Lần đầu cần có mạng (tải bộ đọc SQLite).
  Nếu tệp bị mờ không chọn được: ghi lại — iOS có thể không nhận đuôi `.apkg`, cần bỏ bộ lọc tệp trên iOS (`src/importer/ImportPanel.tsx`, `pickFiles('.apkg,.colpkg')`).
  Lỗi:

---

## iPhone

### ⚠ Rủi ro cao

**Thông báo nhắc hẹn** (chỉ chạy khi đã thêm vào MH chính, iOS 16.4+)
- [ ] **I1. Xin quyền.** Mở từ icon. Lịch học → + → thêm buổi có "Nhắc trước 5 phút" → Thêm. → iOS hỏi quyền thông báo ngay. Trong Safari thường: hiện giải thích "thêm vào Màn hình chính", không hỏi gì.
  Lỗi:
- [ ] **I2. Đến giờ.** Đặt buổi học bắt đầu sau 2 phút, nhắc "Đúng giờ", để Mực mở. → Có âm báo + toast. Chuyển sang app khác rồi quay lại trong 15 phút → được nhắc bù. (Mực đã đóng hẳn thì không có thông báo: đúng thiết kế.)
  Lỗi:
- [ ] **I3. Bị chặn.** Cài đặt → Thông báo → Mực: tắt. Lưu buổi có nhắc. → Hiện hướng dẫn bật lại.
  Lỗi:
- [ ] **I4. Hết phiên tập trung.** Bắt đầu Tập trung 1 phút (Tuỳ chỉnh), chuyển sang app khác. → Thông báo "hết giờ" có icon Mực (không ô trống). *(Icon đã đổi sang PNG đợt này.)*
  Lỗi:

**Ghi âm Safari (MP4/AAC)**
- [ ] **I5. Ghi và phát.** Tạo mới › Ghi âm (hoặc Ghi âm ở thanh bên → nút đỏ). Hộp giải thích → quyền micro → ghi 30 giây → dừng → phát. → Có tiếng, tua được, tốc độ 0.5–2× giữ cao độ.
  Lỗi:
- [ ] **I6. Khoá màn hình khi đang ghi.** Ghi 1 phút, bấm nút nguồn giữa chừng, mở lại. → Có thông báo tạm dừng/đã lưu; phần đã ghi phát được. (iOS không cho ghi khi khoá máy: đúng như dự kiến, miễn không mất phần đã ghi.)
  Lỗi:
- [ ] **I7. Màn hình không tự tắt khi ghi** (Wake Lock: app MH chính cần iOS 18.4+). Ghi > thời gian tự khoá của máy.
  Lỗi:
- [ ] **I8. Màn hình khoá.** Phát một bản ghi rồi khoá máy. → Màn hình khoá có tên bản ghi, nút phát/tua.
  Lỗi:

**Thêm vào màn hình chính**
- [ ] **I9. Icon, tên, ảnh khởi động.** Tên gợi ý "Mực", icon ô tím nét trắng; mở từ icon có ảnh khởi động rồi vào thẳng trang chủ, không có thanh địa chỉ. Đổi sáng/tối máy → ảnh khởi động và thanh trạng thái đổi theo, chữ giờ/pin đọc được.
  Lỗi:
- [ ] **I10. Safe-area.** Tai thỏ/Dynamic Island không che thanh trên; xoay ngang không chui vào tai thỏ. Thanh home không đè: hộp bút sổ viết tay, nút + Ghi nhanh, đồng hồ tập trung nổi (kéo nó xuống sát đáy → dừng ngay trên vạch home), toast, tấm Tra cứu, thanh nút Ôn tập.
  Lỗi:
- [ ] **I11. Nút quay lại.** Mở một trang → nút ‹ góc trên trái về trang trước. Vuốt từ mép trái cũng quay lại.
  Lỗi:
- [ ] **I12. Cập nhật bản mới.** Deploy một thay đổi nhỏ, mở app, chờ vài giây hoặc chuyển ra/vào app. → "Có bản mới của Mực — Tải lại". Đang gõ dở rồi bấm Tải lại → chữ vừa gõ vẫn còn.
  Lỗi:
- [ ] **I13. Ngoại tuyến.** Bật chế độ máy bay, mở app từ icon. → Vào được, mở được trang cũ, tạo được trang mới.
  Lỗi:

### Ghi nhanh: camera và OCR
- [ ] **I14.** Chạm + (Trang chủ/Việc cần làm/Lịch học/Môn học). → Bàn phím hiện ngay, thanh nhập nằm trên bàn phím; gõ Telex không mất dấu; Enter lưu.
- [ ] **I15.** Chụp → mở thẳng camera sau; chụp trang vở/bảng. → Ảnh (HEIC) vào Hộp thư, vài giây sau có chữ nhận dạng. Lần đầu cần mạng (tải gói tiếng Việt). Tắt mạng rồi chụp → ảnh vẫn lưu, bật mạng mở Hộp thư → chữ hiện.
- [ ] **I16.** Ghi âm một chạm trong Ghi nhanh, khoá màn hình giữa chừng → phần đã ghi vẫn vào Hộp thư.
- [ ] **I17.** Dán: nút Dán hiện bong bóng "Dán" của iOS; dán ảnh chụp màn hình thẳng vào ô.
- [ ] **I18.** Gõ dở, vuốt đóng hẳn app, mở lại → chữ còn.

### Kéo thả, vuốt
- [ ] **I19. Việc cần làm.** Nhấn giữ một việc ~0,4 giây (máy rung nhẹ nếu có) rồi kéo lên/xuống, kéo sang khung Bảng. → Đổi thứ tự được; trong lúc kéo trang không cuộn, không hiện kính lúp/menu. Vuốt bình thường (không giữ) thì vẫn cuộn.
  Lỗi:
- [ ] **I20. Lịch học.** Khung Ngày: nhấn giữ ô trống rồi kéo để tạo buổi; nhấn giữ buổi học để dời giờ; kéo mép dưới để đổi độ dài. Vuốt ngang thanh tuần để đổi ngày.
  Lỗi:
- [ ] **I21. Nút + ở Lịch học.** Mở Lịch học. → Thấy **hai** nút: + Ghi nhanh (trên) và + Thêm lịch học (dưới), không chồng lên nhau. *(Đã sửa đợt này.)*
  Lỗi:
- [ ] **I22. Ôn tập.** Ôn tập → Bắt đầu ôn. Chạm thẻ để lật; vuốt phải = Được, vuốt trái = Học lại; vuốt dọc vẫn cuộn thẻ dài. Đang tập trung thì đồng hồ nổi nằm trên thanh nút, không che Dễ/Được. *(Đã sửa đợt này.)*
  Lỗi:

### Tập trung, Phố Mực, âm thanh nền
- [ ] **I23.** Tập trung → Phố Mực: bản đồ vừa khung, kéo/chụm (nếu có) không làm cuộn cả trang.
- [ ] **I24.** Âm thanh nền (mưa, sóng…): có tiếng; khoá máy/chuyển app thì dừng hay tiếp — ghi lại; gạt nút im lặng thì sao.
- [ ] **I25.** Đồng hồ nổi: kéo đi khắp màn hình; mở hộp thoại bất kỳ (Cài đặt, Thêm lịch học) → đồng hồ tạm ẩn, đóng hộp thoại thì hiện lại. *(Đã sửa đợt này.)*

### Tra cứu, Hỏi AI
- [ ] **I26. Tra cứu bằng ngón.** Trong trang văn bản, nhấn giữ một từ tiếng Anh để bôi đen. → Nút "Tra cứu" hiện dưới vùng chọn, không bị menu của iOS hay tay nắm chọn che; chạm → bảng nghĩa. Bôi > 6 từ → nút "Dịch" → Google Dịch.
  Lỗi:
- [ ] **I27. Hỏi ChatGPT/Claude.** Bôi đoạn văn → Hỏi ChatGPT/Claude → Gửi. Có cài app ChatGPT/Claude: ghi lại mở app hay mở web trong Safari; lời nhắc có sẵn trong ô chat không. Lời nhắc rất dài: toast bảo "nhấn giữ ô chat → Dán", dán được. *(Lời nhắc đã sửa đợt này.)*
  Lỗi:

### Cài đặt
- [ ] **I28.** Cài đặt trên iPhone dọc: nút × không đè tab; cuộn ngang dải tab tới "Giao diện" bấm được. *(Đã sửa đợt này.)*
- [ ] **I29.** Ôn tập → Nhập bộ thẻ (và các hộp thoại khác: Thêm môn, Thêm lịch học): không có chữ/nút nào tràn ra ngoài mép hộp, dòng dài kết thúc bằng "…". *(Đã sửa đợt này.)*

---

## Android (Chrome)

### ⚠ Rủi ro cao
- [ ] **A1. Cài đặt.** Lần mở thứ hai ở trang chủ: thẻ gợi ý có nút Cài đặt → hộp cài của Chrome có ảnh chụp màn hình. Icon trên màn hình chính không bị cắt (maskable).
  Lỗi:
- [ ] **A2. Thông báo.** Lưu buổi học có nhắc → Chrome hỏi quyền. Đến giờ khi đang ở app khác (Mực vẫn mở nền) → thông báo có icon Mực. Tập trung hết phiên khi ở app khác → thông báo có icon (không ô trống).
  Lỗi:
- [ ] **A3. Chia sẻ vào Mực.** Từ Chrome (liên kết), Zalo/Messenger (chữ), Thư viện ảnh (1 và nhiều ảnh) → Chia sẻ → Mực. → Mục vào Hộp thư, toast "Đã nhận…". Thử khi Mực đang đóng hẳn và khi đang mở. (Mới cài lại mới thấy Mực trong bảng chia sẻ.)
  Lỗi:
- [ ] **A4. Ghi âm.** Ghi, dừng, phát; tắt màn hình khi ghi → ghi lại có còn chạy không.
  Lỗi:

### Còn lại
- [ ] **A5.** Nhấn giữ icon: lối tắt Ghi nhanh, Trang mới, Sổ viết tay mới, Tập trung, Ôn tập — mỗi cái mở đúng chỗ; tải lại không tạo thêm trang.
- [ ] **A6.** Nút/cử chỉ Back hệ thống quay lại trang trước; ở trang chủ thì thoát app. Kéo xuống ở đầu trang không tải lại.
- [ ] **A7.** Liên kết ngoài mở bằng Chrome/tab tuỳ chỉnh, không thay mất app.
- [ ] **A8.** Ghi nhanh: chụp ảnh + OCR như I15; Ôn tập vuốt như I22; Việc cần làm/Lịch học kéo thả như I19–I20.
- [ ] **A9.** Viết bằng bút cảm ứng (nếu máy có, vd. Galaxy S Pen): tách bút/ngón như P2–P4.
- [ ] **A10.** Hỏi ChatGPT/Claude: mở app ChatGPT/Claude nếu có cài, hay mở web.
- [ ] **A11.** Bàn phím Gboard gõ tiếng Việt trong trang văn bản và ô Ghi nhanh: không nhân đôi chữ, không mất dấu.

---

## Hai thiết bị cùng lúc (đồng bộ)

Dùng iPad + iPhone (hoặc máy tính), cùng tài khoản.
- [ ] **S1. ⚠ Gõ cùng lúc.** Mở cùng một trang văn bản trên hai máy, cùng gõ ở hai đoạn khác nhau trong 30 giây. → Sau vài giây cả hai máy có đủ chữ của nhau, không mất chữ, không nhân đôi đoạn.
  Lỗi:
- [ ] **S2. ⚠ Ngoại tuyến rồi có mạng.** Máy A bật chế độ máy bay, sửa trang X (thêm vài dòng). Máy B (có mạng) sửa cùng trang X ở đoạn khác. Máy A tắt chế độ máy bay. → Trong ~1 phút, cả hai máy có cả hai phần sửa.
  Lỗi:
- [ ] **S3.** Sổ viết tay: viết trên iPad, mở trên iPhone → nét đầy đủ; bản ghi âm trong sổ tải về và phát được.
- [ ] **S4.** Việc, lịch, bản ghi âm, mục Ghi nhanh (cả ảnh), môn học tạo trên máy này xuất hiện ở máy kia. (Cần đã chạy các migration Supabase: recordings, subjects, capture.)
- [ ] **S5.** Xoá một trang trên máy A → máy B thấy vào Thùng rác, không "sống lại" sau khi đồng bộ.

---

## Đã sửa trong đợt này (tái hiện được bằng giả lập)

Cần thử lại trên máy thật để chắc (các mục có ghi *Đã sửa đợt này* ở trên):

| Lỗi | Thấy ở đâu | Mục thử |
|---|---|---|
| Nút + Ghi nhanh che kín nút + Thêm lịch học (không thêm được buổi học bằng nút nổi) | Lịch học, điện thoại | I21 |
| Đồng hồ tập trung nổi đè hộp bút sổ viết tay | Sổ viết tay, điện thoại | P20 |
| Đồng hồ tập trung đè nút chấm điểm Ôn tập (Được/Dễ) | Ôn tập, điện thoại | I22 |
| Đồng hồ tập trung đè thanh ghi âm/trình phát mini | Mọi trang, điện thoại | I25 |
| Đồng hồ tập trung (z-60) nằm trên hộp thoại, che nút Thêm/Lưu | Mọi hộp thoại | I25 |
| Kéo đồng hồ tập trung xuống sát đáy thì chui dưới thanh home | iPhone có thanh home | I10 |
| Hộp thoại tràn ngang khi có dòng chữ dài (Nhập bộ thẻ: cột 615px trong hộp 343px) | Mọi hộp thoại dạng grid | I29 |
| Nút × của Cài đặt đè lên tab cuối | Cài đặt, điện thoại | I28 |
| Thông báo hết phiên tập trung dùng icon SVG (Android không hiện) | Android | A2, I4 |
| Xin quyền thông báo ngoài cú bấm khi phiên tự bắt đầu sau giờ nghỉ (iOS bỏ qua, Chrome đánh dấu làm phiền) | iOS, Android | I1 |
| Lời nhắc "Ctrl+V" trên điện thoại khi lời nhắc Hỏi AI quá dài | Hỏi ChatGPT/Claude | I27 |

## Cần thiết bị thật (giả lập không kiểm được)

| Điều cần kiểm | Vì sao giả lập không đủ | Cách kiểm |
|---|---|---|
| Tách bút/ngón, lòng bàn tay, áp lực, nghiêng, lơ lửng | Chromium chỉ giả lập sự kiện bút, không có `touchType: stylus`, lòng bàn tay thật, độ trễ thật | P1–P8, P12–P13 |
| Micro Safari (MP4/AAC), phát lần đầu, nút im lặng, khoá màn hình | Preview dùng micro giả WebAudio trên Chrome | P9–P11, I5–I8 |
| Thông báo iOS 16.4+ | Chỉ có ở app đã thêm vào MH chính, có quyền | I1–I4, A2 |
| Ảnh khởi động, icon, safe-area, cập nhật bản mới, share target | Giả lập không có tai thỏ/thanh home thật, không cài được PWA | I9–I13, A1, A3, A5 |
| Camera, HEIC, OCR trên ảnh thật | Preview chỉ thử ảnh vẽ bằng canvas | I15 |
| Nhấn giữ để kéo trên Safari iOS | Safari có thể huỷ con trỏ (`pointercancel`) khi bắt đầu cuộn; giả lập Chromium không giống | I19–I20 |
| Vùng chọn bằng ngón + menu chọn của iOS | Giả lập không có tay nắm chọn, menu Sao chép/Tra cứu của iOS | I26 |
| Mở app ChatGPT/Claude từ liên kết | Universal link chỉ chạy trên máy có cài app | I27, A10 |
| Chọn tệp `.apkg` trong app Tệp | iOS lọc tệp theo kiểu đăng ký; đuôi lạ có thể bị mờ | P23 |
| Đồng bộ hai máy, ngoại tuyến thật | Cần hai thiết bị và mạng thật | S1–S5 |

---

## Báo lỗi

Với mỗi lỗi, gửi:
1. **Mã mục** (vd. `P4`) và một câu: đã làm gì, thấy gì, mong đợi gì.
2. **Ảnh chụp màn hình** (iPhone/iPad: nút nguồn + tăng âm lượng). Lỗi về nét viết, kéo thả, vuốt: **quay màn hình** (Trung tâm điều khiển → Ghi màn hình).
3. **Máy và phiên bản**: iPhone/iPad đời nào, **phiên bản iOS/iPadOS** (Cài đặt → Cài đặt chung → Giới thiệu), đời Apple Pencil.
4. **Mở bằng gì**: icon trên màn hình chính, Safari, Chrome… (kèm **phiên bản trình duyệt** trên Android: Chrome → ⋮ → Cài đặt → Giới thiệu về Chrome).
5. **Bản Mực**: giờ deploy, hoặc đã thấy thông báo "Có bản mới" chưa.
6. Lặp lại được không (luôn / thỉnh thoảng / một lần), có mạng hay không, đã đăng nhập chưa.

Lỗi nghiêm trọng (mất dữ liệu, không viết được, không ghi âm được) báo ngay, kèm thời điểm xảy ra để đối chiếu nhật ký đồng bộ.
