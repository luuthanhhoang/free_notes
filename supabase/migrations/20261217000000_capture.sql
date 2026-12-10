-- Ghi nhanh: mục chưa xử lý trong Hộp thư (ghi chú, liên kết, ảnh + chữ nhận dạng, ghi âm) nằm trong bảng items (kind 'capture').
-- data: { type, text, url, fileId, memoId, ocr, ocrState, source, createdAt }. Ảnh nằm trong bảng files như ảnh trong sổ.
-- Liệt kê đủ mọi kind đã có. Chạy lại nhiều lần vẫn an toàn.
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check
  check (kind in ('task', 'tasklist', 'event', 'focus', 'memo', 'prompt', 'subject', 'capture'));
