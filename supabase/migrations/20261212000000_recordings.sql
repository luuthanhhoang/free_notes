-- Ghi âm: bản ghi (memo) và đề luyện nói (prompt) dùng chung bảng items.
-- Âm thanh nằm trong bảng files + Storage như PDF/ảnh; items chỉ giữ siêu dữ liệu (tên, thẻ, mốc, ghi chú…).
-- Chạy lại nhiều lần vẫn an toàn.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('task', 'tasklist', 'event', 'focus', 'memo', 'prompt'));
