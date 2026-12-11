-- Liên kết: nối hai đầu mối bằng id mà không di chuyển dữ liệu (vd thư mục "Family" dùng bộ thẻ "Từ vựng").
-- Nằm trong bảng items (kind 'link'). data: { rel, from, to, createdAt }; id cố định 'lnk-<rel>-<from>-<to>'.
-- Liệt kê đủ mọi kind đã có. Chạy lại nhiều lần vẫn an toàn.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('task', 'tasklist', 'event', 'focus', 'memo', 'prompt', 'subject', 'capture', 'link'));
