-- Ảnh chèn trong sổ tay cũng đọc được khi sổ được chia sẻ công khai
create or replace function public.is_public_file(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.page_contents c
    join public.pages p on p.id = c.id
    where p.is_public and not p.trashed and not p.deleted
      and p.user_id::text = split_part(object_name, '/', 1)
      and (
        c.notebook ->> 'pdfId' = split_part(object_name, '/', 2)
        or exists (
          select 1
          from jsonb_array_elements(coalesce(c.notebook -> 'sheets', '[]'::jsonb)) s,
               jsonb_array_elements(coalesce(s -> 'items', '[]'::jsonb)) it
          where it ->> 'fileId' = split_part(object_name, '/', 2)
        )
      )
  );
$$;
