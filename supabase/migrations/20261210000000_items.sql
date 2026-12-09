-- Dữ liệu học tập: việc cần làm, danh sách việc, lịch học, phiên tập trung.
-- Một bảng chung, mỗi bản ghi là một JSON theo `kind`; đồng bộ last-write-wins như trang.
create table public.items (
  id text primary key check (char_length(id) between 6 and 40),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('task', 'tasklist', 'event', 'focus')),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 64000),
  deleted boolean not null default false,
  rev bigint not null,
  server_updated_at timestamptz not null default clock_timestamp()
);

create index items_user_sync_idx on public.items (user_id, server_updated_at);

create trigger items_sync_guard before insert or update on public.items
  for each row execute function public.sync_guard();

alter table public.items enable row level security;

create policy "items: chủ sở hữu đọc" on public.items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "items: chủ sở hữu thêm" on public.items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "items: chủ sở hữu sửa" on public.items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "items: chủ sở hữu xoá" on public.items
  for delete to authenticated using ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.items;
