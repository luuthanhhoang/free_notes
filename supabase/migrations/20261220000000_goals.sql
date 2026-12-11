-- Mục tiêu (đếm ngược, cột mốc, tiến độ) nằm trong bảng items (kind 'goal').
-- data: { title, why, due, eventId, folderId, color, measure, target, current, unit, milestones, pinned, status, doneAt, startAt, createdAt, order }.
-- Việc (task) và phiên tập trung (focus) trỏ tới mục tiêu qua data.goalId — không cần cột mới.
-- Liệt kê đủ mọi kind đã có. Chạy lại nhiều lần vẫn an toàn.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('task', 'tasklist', 'event', 'focus', 'memo', 'prompt', 'subject', 'capture', 'link', 'goal'));
