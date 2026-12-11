-- Chia sẻ cả cây: bật chia sẻ một thư mục / môn học / bộ thẻ → mọi trang bên trong (kể cả trang thêm sau) đều xem được.
-- Một trang xem được công khai khi chính nó hoặc một thư mục / trang cha nào đó đang bật chia sẻ,
-- và không trang nào trên đường đi bị chuyển vào thùng rác / xoá. Chạy lại nhiều lần vẫn an toàn.

create or replace function public.is_shared_page(page_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select p.id, p.parent_id, p.user_id, p.is_public, (p.trashed or p.deleted) as gone, 0 as depth
    from public.pages p
    where p.id = page_id
    union all
    select p.id, p.parent_id, p.user_id, p.is_public, (p.trashed or p.deleted), up.depth + 1
    from public.pages p
    join up on p.id = up.parent_id and p.user_id = up.user_id
    where up.depth < 64 and not up.is_public
  )
  select coalesce(bool_or(is_public), false) and not coalesce(bool_or(gone), false) from up;
$$;
grant execute on function public.is_shared_page(text) to anon, authenticated;

-- Hàm cũ: giữ tên (các chính sách khác đang gọi), nay tính theo cả cây
create or replace function public.is_public_page(page_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_shared_page(page_id);
$$;

drop policy if exists "pages: trang công khai" on public.pages;
create policy "pages: trang công khai" on public.pages
  for select to anon, authenticated using (public.is_shared_page(id));

drop policy if exists "contents: trang công khai" on public.page_contents;
create policy "contents: trang công khai" on public.page_contents
  for select to anon, authenticated using (public.is_shared_page(id));

-- PDF nền và ảnh trong sổ của trang nằm trong cây đã chia sẻ
create or replace function public.is_public_file(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.page_contents c
    join public.pages p on p.id = c.id
    where p.user_id::text = split_part(object_name, '/', 1)
      and (
        c.notebook ->> 'pdfId' = split_part(object_name, '/', 2)
        or exists (
          select 1
          from jsonb_array_elements(coalesce(c.notebook -> 'sheets', '[]'::jsonb)) s,
               jsonb_array_elements(coalesce(s -> 'items', '[]'::jsonb)) it
          where it ->> 'fileId' = split_part(object_name, '/', 2)
        )
      )
      and public.is_shared_page(p.id)
  );
$$;
