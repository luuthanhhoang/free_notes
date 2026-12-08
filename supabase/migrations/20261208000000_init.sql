-- Mực — lược đồ đồng bộ
-- Nguyên tắc: máy khách lưu cục bộ trước, đồng bộ sau. Mỗi bản ghi mang `rev`
-- (thời điểm sửa phía máy khách, ms). Máy chủ chỉ nhận bản mới hơn (last-write-wins)
-- và đóng dấu `server_updated_at` để máy khách kéo thay đổi theo con trỏ.

-- ---------- Hồ sơ người dùng ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: chủ sở hữu đọc" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles: chủ sở hữu sửa" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture', '')
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Trang (siêu dữ liệu nhẹ) ----------
create table public.pages (
  id text primary key check (char_length(id) between 6 and 40),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id text,
  kind text not null check (kind in ('doc', 'notebook')),
  title text not null default '' check (char_length(title) <= 500),
  icon text not null default '' check (char_length(icon) <= 32),
  sort_order double precision not null default 0,
  favorite boolean not null default false,
  trashed boolean not null default false,
  deleted boolean not null default false,
  is_public boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  rev bigint not null,
  server_updated_at timestamptz not null default clock_timestamp()
);

create index pages_user_sync_idx on public.pages (user_id, server_updated_at);

-- ---------- Nội dung trang (nặng) ----------
create table public.page_contents (
  id text primary key references public.pages (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  doc jsonb,
  notebook jsonb,
  rev bigint not null,
  server_updated_at timestamptz not null default clock_timestamp()
);

create index page_contents_user_sync_idx on public.page_contents (user_id, server_updated_at);

-- ---------- Tệp (PDF…) — nội dung nằm trong Storage: files/<user_id>/<id> ----------
create table public.files (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  type text not null default '',
  size bigint not null default 0,
  created_at bigint not null,
  rev bigint not null,
  server_updated_at timestamptz not null default clock_timestamp()
);

-- ---------- Last-write-wins + dấu thời gian máy chủ ----------
create function public.sync_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- Bản gửi lên cũ hơn bản đang có → bỏ qua lặng lẽ
    if new.rev < old.rev then
      return null;
    end if;
    new.user_id := old.user_id; -- không cho đổi chủ sở hữu
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

create trigger pages_sync_guard before insert or update on public.pages
  for each row execute function public.sync_guard();
create trigger page_contents_sync_guard before insert or update on public.page_contents
  for each row execute function public.sync_guard();
create trigger files_sync_guard before insert or update on public.files
  for each row execute function public.sync_guard();

-- ---------- Bảo mật theo hàng ----------
alter table public.pages enable row level security;
alter table public.page_contents enable row level security;
alter table public.files enable row level security;

-- Trang công khai: ai có đường dẫn cũng đọc được
create function public.is_public_page(page_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pages p
    where p.id = page_id and p.is_public and not p.trashed and not p.deleted
  );
$$;

create policy "pages: chủ sở hữu đọc" on public.pages
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "pages: trang công khai" on public.pages
  for select to anon, authenticated using (is_public and not trashed and not deleted);
create policy "pages: chủ sở hữu thêm" on public.pages
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pages: chủ sở hữu sửa" on public.pages
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pages: chủ sở hữu xoá" on public.pages
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "contents: chủ sở hữu đọc" on public.page_contents
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "contents: trang công khai" on public.page_contents
  for select to anon, authenticated using (public.is_public_page(id));
create policy "contents: chủ sở hữu thêm" on public.page_contents
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "contents: chủ sở hữu sửa" on public.page_contents
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "contents: chủ sở hữu xoá" on public.page_contents
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "files: chủ sở hữu" on public.files
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------- Storage ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 104857600) -- 100 MB mỗi tệp
on conflict (id) do nothing;

-- Tệp PDF đang làm nền cho một sổ đã chia sẻ công khai
create function public.is_public_file(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.page_contents c
    join public.pages p on p.id = c.id
    where p.is_public and not p.trashed and not p.deleted
      and p.user_id::text = split_part(object_name, '/', 1)
      and c.notebook ->> 'pdfId' = split_part(object_name, '/', 2)
  );
$$;

create policy "storage: chủ sở hữu đọc" on storage.objects
  for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: tệp của trang công khai" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'files' and public.is_public_file(name));
create policy "storage: chủ sở hữu tải lên" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: chủ sở hữu ghi đè" on storage.objects
  for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: chủ sở hữu xoá" on storage.objects
  for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- Thời gian thực: báo cho các thiết bị khác kéo thay đổi ----------
alter publication supabase_realtime add table public.pages;

-- ---------- Xoá tài khoản (người dùng tự làm) ----------
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- Thống kê dung lượng ----------
create function public.my_usage() returns json
language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'pages', (select count(*) from public.pages where user_id = auth.uid() and not deleted),
    'files', (select count(*) from public.files where user_id = auth.uid()),
    'file_bytes', (select coalesce(sum(size), 0) from public.files where user_id = auth.uid()),
    'content_bytes', (select coalesce(sum(pg_column_size(doc) + pg_column_size(notebook)), 0) from public.page_contents where user_id = auth.uid())
  );
$$;
