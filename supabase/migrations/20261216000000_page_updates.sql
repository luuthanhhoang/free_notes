-- Nội dung trang văn bản bằng Yjs (CRDT) — xem docs/yjs.md.
-- Chỉ THÊM bảng/cột: bản app cũ vẫn chạy. Chạy lại nhiều lần vẫn an toàn.

-- JSON trong page_contents do bản mới ghi thì y_rev = rev; bản cũ không biết cột này nên y_rev ≠ rev.
alter table public.page_contents add column if not exists y_rev bigint;

-- Nhật ký update Yjs, chỉ thêm (append-only) + bản gộp định kỳ
create table if not exists public.page_updates (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 6 and 120),
  page_id text not null references public.pages (id) on delete cascade,
  kind text not null default 'update' check (kind in ('seed', 'update', 'snapshot', 'json')),
  data text not null check (char_length(data) < 20000000),
  hash text not null default '' check (char_length(hash) <= 64),
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index if not exists page_updates_user_sync_idx on public.page_updates (user_id, server_updated_at);
create index if not exists page_updates_page_idx on public.page_updates (page_id);

-- Dấu thời gian máy chủ luôn do máy chủ đặt (kéo theo con trỏ)
create or replace function public.page_updates_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists page_updates_stamp on public.page_updates;
create trigger page_updates_stamp before insert on public.page_updates
  for each row execute function public.page_updates_stamp();

alter table public.page_updates enable row level security;

drop policy if exists "page_updates: chủ sở hữu đọc" on public.page_updates;
create policy "page_updates: chủ sở hữu đọc" on public.page_updates
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "page_updates: chủ sở hữu thêm" on public.page_updates;
create policy "page_updates: chủ sở hữu thêm" on public.page_updates
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.pages p where p.id = page_id and p.user_id = (select auth.uid()))
  );

drop policy if exists "page_updates: chủ sở hữu xoá" on public.page_updates;
create policy "page_updates: chủ sở hữu xoá" on public.page_updates
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Thời gian thực: báo cho thiết bị khác kéo update mới
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'page_updates'
  ) then
    alter publication supabase_realtime add table public.page_updates;
  end if;
end $$;

-- Thống kê dung lượng: cộng thêm nhật ký Yjs
create or replace function public.my_usage() returns json
language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'pages', (select count(*) from public.pages where user_id = auth.uid() and not deleted),
    'files', (select count(*) from public.files where user_id = auth.uid()),
    'file_bytes', (select coalesce(sum(size), 0) from public.files where user_id = auth.uid()),
    'content_bytes',
      (select coalesce(sum(pg_column_size(doc) + pg_column_size(notebook)), 0) from public.page_contents where user_id = auth.uid())
      + (select coalesce(sum(pg_column_size(data)), 0) from public.page_updates where user_id = auth.uid())
  );
$$;
