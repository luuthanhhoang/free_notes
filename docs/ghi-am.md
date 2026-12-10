# Ghi âm trong Mực

## Nghiên cứu ngắn

**Ghi âm (Voice Memos, iPhone)**: danh sách bản ghi mới nhất ở trên, nút đỏ lớn để ghi, dạng sóng chạy khi ghi, đặt tên theo nơi/giờ, tua bằng dạng sóng, lùi/tới 15 giây, tốc độ phát, *bỏ qua khoảng lặng*, *tăng cường bản ghi* (giảm ồn, vang), cắt/ghi đè một đoạn, thư mục, yêu thích, "Đã xoá gần đây" 30 ngày, phiên âm (iOS 18).

**Notability**: ghi âm song song với ghi chú; mỗi nét/chữ gắn thời điểm, nghe lại thì ghi chú hiện dần, chạm vào chữ để nhảy tới đoạn đang nói lúc đó.

**App luyện speaking** (ELSA, các app luyện IELTS): đề/cue card, 1 phút chuẩn bị + 2 phút nói (Part 2), ghi lại mỗi lần, nghe so sánh lần trước, phiên âm, tốc độ nói, từ đệm, tự chấm theo 4 tiêu chí.

| Tính năng | Đáng làm | Làm được trên web, miễn phí |
|---|---|---|
| Danh sách, tìm, đổi tên, xoá có thùng rác, yêu thích, thẻ | ✓ | ✓ (IndexedDB + bảng `items`) |
| Dạng sóng khi ghi và khi nghe, tua | ✓ | ✓ (Web Audio) |
| Tốc độ 0.5–2×, lùi/tới 15 giây, lặp đoạn A–B | ✓ | ✓ (`playbackRate` giữ cao độ) |
| Bỏ qua khoảng lặng | ✓ | ✓ (giải mã tệp, tính RMS) |
| Tăng cường bản ghi | ✓ | ✓ mức cơ bản: lọc thông cao + nén + tăng âm (Web Audio) — không khử ồn bằng AI |
| Cắt | ✓ | ✓ cắt không phá huỷ (lưu khoảng phát). Cắt thật/ghi đè cần mã hoá lại — chưa làm |
| Ghi khi tắt màn hình | ✓ | ✗ trên iOS: Safari ngắt micro khi khoá máy/chuyển app → giữ màn hình sáng (Wake Lock) và báo rõ |
| Ghi chú đồng bộ thời gian (Notability) | ✓ | ✓ mốc thời gian chèn vào trang văn bản |
| Luyện nói: đề, đồng hồ, các lần thử, so sánh, tự chấm | ✓ | ✓ |
| Phiên âm | ✓ | Chỉ khi trình duyệt có Web Speech API (Chrome, Safari có Siri). Không có thì ẩn |
| Chấm phát âm tự động | – | ✗ cần dịch vụ trả phí |

## Đã làm

- **Tạo mới › Ghi âm** và mục **Ghi âm** ở thanh bên (`/recordings`).
- **Thanh ghi âm nổi** (giữ khi chuyển trang): đồng hồ phần mười giây, dạng sóng trực tiếp, đánh dấu mốc, tạm dừng/ghi tiếp, dừng-lưu, "Chèn vào ghi chú" khi đang mở trang văn bản.
- **Trang văn bản**: gõ `/` › *Ghi âm* để chèn khối bản ghi và bắt đầu ghi; bấm cờ (trên khối hoặc thanh nổi) để chèn mốc `▶ 1:23` vào chỗ con trỏ; bấm mốc là phát từ trước đó 1,5 giây.
- **Trang Ghi âm**: tìm không dấu (tên, thẻ, ghi chú, phiên âm), lọc Tất cả / Yêu thích / Luyện nói / Đã xoá, thẻ, đổi tên, ghi chú, dạng sóng chi tiết, tốc độ 0.5–2×, lặp A–B và lặp giữa hai mốc, bỏ qua khoảng lặng, tăng cường, cắt không phá huỷ, tải tệp, ghi lại bản mới. Thùng rác tự xoá hẳn sau 30 ngày.
- **Luyện nói** (`/recordings/practice`): đề tự tạo hoặc 6 đề mẫu tự soạn theo dạng IELTS Part 1/2/3, đồng hồ chuẩn bị (ghi nhanh ý) → tự ghi khi sang pha nói → tự dừng hết giờ, các lần thử, so sánh hai lần (đổi bản giữ vị trí), tự chấm 4 tiêu chí, ghi chú, phiên âm (nếu có) kèm số từ/phút và số từ đệm.
- **Trình phát chung** một thẻ `<audio>`: chuyển trang vẫn phát, điều khiển trên màn hình khoá (Media Session).
- **iPhone/iPad**: hỏi quyền micro có giải thích trước, hướng dẫn khi bị chặn, ghi MP4/AAC, giữ màn hình sáng khi ghi, tự tạm dừng khi rời app và báo khi quay lại; micro bị hệ thống ngắt thì lưu phần đã ghi và báo.

## Dữ liệu

- Siêu dữ liệu: bảng `items`, `kind = 'memo'` (bản ghi) và `'prompt'` (đề). Âm thanh: bảng `files` → Storage như PDF.
- **Cần chạy migration** `supabase/migrations/20261212000000_recordings.sql` trên Supabase (nới `items_kind_check`). Chưa chạy thì bản ghi vẫn lưu trên máy, việc/lịch vẫn đồng bộ bình thường, console báo một lần.
- Lõi ghi dùng chung với sổ viết tay: `src/audio/capture.ts` (tách từ `useRecorder` cũ trong `src/ink/audio.tsx`).

## Cần thử trên iPhone/iPad thật

1. Lần đầu ghi: hộp giải thích → hộp hỏi quyền của Safari → ghi được. Từ chối rồi ghi lại → hiện hướng dẫn bật micro.
2. Ghi 1–2 phút, khoá màn hình giữa chừng rồi mở lại: phải thấy thông báo tạm dừng/đã lưu, bản ghi phát được.
3. Màn hình có tự tắt khi đang ghi không (Wake Lock: Safari 16.4+, app màn hình chính iOS 18.4+).
4. Phát bản ghi lần đầu sau khi mở app (iOS chặn phát tự động) — nếu phải bấm hai lần, ghi lại để sửa.
5. "Tăng cường" khi phát: có tiếng không, có rè không. Gạt nút im lặng vẫn nghe được.
6. Luyện nói: chuyển sang pha nói tự ghi; dạng sóng trực tiếp có nhảy không (AudioContext tạo ngoài cú chạm có thể bị iOS treo — chỉ ảnh hưởng hình sóng).
7. Nút Phiên âm có hiện không; bật thì ghi âm còn chạy không (iOS có thể không cho chạy song song).
8. Màn hình khoá hiện tên bản ghi và nút phát/tua.
9. Ghi trên iPad, mở bản ghi trên iPhone sau khi đồng bộ (sau khi chạy migration).
