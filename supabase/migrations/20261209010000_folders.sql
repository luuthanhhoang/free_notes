-- Thêm loại trang "thư mục" (chỉ chứa trang khác, không có nội dung riêng)
alter table public.pages drop constraint if exists pages_kind_check;
alter table public.pages add constraint pages_kind_check check (kind in ('doc', 'notebook', 'folder'));
