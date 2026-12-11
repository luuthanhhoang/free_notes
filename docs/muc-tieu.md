# Mục tiêu

Một đích đến có hạn (hoặc không hạn). Mực đếm ngược, tính tiến độ từ dữ liệu sẵn có và nói mỗi ngày cần làm bao nhiêu.

## Dữ liệu

- Bản ghi `items` với `kind: 'goal'` (đồng bộ như việc/lịch). Cần migration `supabase/migrations/20261220000000_goals.sql` trên máy chủ; thiếu thì mục tiêu vẫn lưu trên máy, Cài đặt báo thiếu migration.
- Không chép dữ liệu của tính năng khác, chỉ trỏ tới:
  - `eventId`: một buổi trên Lịch (thường là lịch thi). Ngày đích đi theo buổi đó, dời lịch là mục tiêu dời theo. Buổi bị xoá thì quay về `due`.
  - `folderId`: một không gian. Phiên tập trung trong không gian được tính cho mục tiêu; trang mục tiêu hiện số thẻ cần ôn của không gian.
  - `Task.goalId`: việc góp vào mục tiêu (bản ghi "đã xong" của việc lặp giữ `goalId`).
  - `FocusSession.goalId`: phiên bắt đầu từ trang mục tiêu, hoặc từ một việc có `goalId`.
- Xoá mục tiêu gỡ `goalId` khỏi các việc (việc vẫn còn), có Hoàn tác.

## Cách đo (`measure`)

| measure | tiến độ |
|---|---|
| `none` | chỉ đếm ngược; thanh hiện phần thời gian đã trôi |
| `milestones` | cột mốc đã xong / tổng |
| `tasks` | việc gắn mục tiêu đã xong / tổng |
| `focus` | phút tập trung tính cho mục tiêu / `target` giờ (từ `startAt`) |
| `count` | `current` / `target` (đếm tay, nút +1) |

Nhịp (`goalPace`): so tiến độ với phần thời gian đã trôi từ `startAt` tới ngày đích. Chậm hơn 12 điểm (sau 10% thời gian đầu) → "Chậm hơn kế hoạch"; nhanh hơn 10 điểm → "Vượt tiến độ". Kèm "cần X mỗi ngày để kịp hạn".

Toàn bộ phép tính nằm trong `src/goals/model.ts` (thuần, có test).

## Mục tiêu xuất hiện ở đâu

- Thanh bên: nút Mục tiêu và các mục tiêu đã ghim (vòng tiến độ, số ngày còn lại). Nạp lười để không làm nặng gói đầu.
- Trang chủ: tối đa 3 mục tiêu đang theo đuổi; chưa có thì một dòng mời đặt mục tiêu.
- Lịch: cờ hạn trên ô ngày (tháng, tuần/ngày, lịch trình), mục "Mục tiêu" ở khung bên, dòng mục tiêu dưới mỗi kỳ thi ở "Sắp thi". Mục tiêu gắn kỳ thi không vẽ cờ riêng (kỳ thi đã có mặt).
- Hộp thoại sự kiện thi: "Đặt mục tiêu" / "Mục tiêu".
- Việc cần làm: nhãn mục tiêu trên dòng việc, "Góp vào mục tiêu" trong menu "…", trường Mục tiêu trong hộp thoại việc.
- Không gian: nút "Đặt mục tiêu" (điền sẵn kỳ thi gần nhất của không gian) và khối mục tiêu của không gian.
- Bảng lệnh ⌘K: tìm mục tiêu theo tên, "Mục tiêu", "Đặt mục tiêu mới".
- Nhắc hẹn: thông báo ở các mốc 30 / 7 / 3 / 1 ngày và đúng ngày, mỗi mốc một lần.
