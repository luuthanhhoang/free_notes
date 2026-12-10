-- Môn học (hoặc dự án): dấu "môn" đặt lên một thư mục, nằm trong bảng items (kind 'subject').
-- data: { folderId, color, code, teacher, room, listId, createdAt }. Tên môn = tên thư mục.
-- Chạy lại nhiều lần vẫn an toàn.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('task', 'tasklist', 'event', 'focus', 'memo', 'prompt', 'subject'));
