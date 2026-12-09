-- Thư viện cộng đồng: mọi người đóng góp từ điển, bộ thẻ, mẫu trang.
-- Ai cũng đọc được gói đã công khai; chỉ tác giả sửa/xoá gói của mình.
create table public.packs (
  id text primary key check (char_length(id) between 6 and 40),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name text not null default '' check (char_length(author_name) <= 80),
  kind text not null check (kind in ('dictionary', 'deck', 'template')),
  title text not null check (char_length(title) between 2 and 80),
  description text not null default '' check (char_length(description) <= 600),
  lang text not null default '' check (char_length(lang) <= 16),
  tags text[] not null default '{}' check (cardinality(tags) <= 8),
  size integer not null default 0,
  data jsonb not null check (pg_column_size(data) < 6000000),
  installs integer not null default 0,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index packs_list_idx on public.packs (published, installs desc, created_at desc);

alter table public.packs enable row level security;

create policy "packs: mọi người đọc gói công khai" on public.packs
  for select to anon, authenticated using (published or (select auth.uid()) = owner);
create policy "packs: tác giả thêm" on public.packs
  for insert to authenticated with check ((select auth.uid()) = owner);
create policy "packs: tác giả sửa" on public.packs
  for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "packs: tác giả xoá" on public.packs
  for delete to authenticated using ((select auth.uid()) = owner);

-- Đếm lượt cài (không cho sửa cột khác)
create function public.pack_installed(pack_id text) returns void
language sql security definer set search_path = '' as $$
  update public.packs set installs = installs + 1 where id = pack_id and published;
$$;
grant execute on function public.pack_installed(text) to anon, authenticated;
