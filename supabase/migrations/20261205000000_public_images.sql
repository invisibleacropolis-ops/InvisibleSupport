-- Apply after supabase/schema.sql. No existing objects are made public.
begin;

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('invisible-support-public-images', 'invisible-support-public-images', true,
        array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'])
on conflict (id) do update set public = true, allowed_mime_types = excluded.allowed_mime_types;

revoke all on table public.assets from public, anon, authenticated;
grant select, insert, update, delete on table public.assets to authenticated, service_role;

alter table public.assets add column if not exists public_path text;
alter table public.assets drop constraint if exists assets_public_image_path;
alter table public.assets add constraint assets_public_image_path check (
  public_path is null or (
    kind = 'image'
    and id ~ '^[A-Za-z0-9_-]+$'
    and split_part(public_path, '/', 1) = owner_id::text
    and split_part(public_path, '/', 3) = id
    and public_path ~ '^[^/]+/images/[^/]+/[a-f0-9-]{36}\.(jpg|png|gif|webp|avif)$'
    and case mime_type
      when 'image/jpeg' then right(public_path, 4) = '.jpg'
      when 'image/png'  then right(public_path, 4) = '.png'
      when 'image/gif'  then right(public_path, 4) = '.gif'
      when 'image/webp' then right(public_path, 5) = '.webp'
      when 'image/avif' then right(public_path, 5) = '.avif'
      else false
    end
  )
);

-- The public object URL bypasses RLS for retrieval; management/listing does not.
-- New keys are immutable (no UPDATE policy) and can be removed by their owner.
drop policy if exists "invisible_support_public_images_select_own" on storage.objects;
drop policy if exists "invisible_support_public_images_insert_own" on storage.objects;
drop policy if exists "invisible_support_public_images_delete_own" on storage.objects;

create policy "invisible_support_public_images_select_own"
on storage.objects for select to authenticated
using (bucket_id = 'invisible-support-public-images' and split_part(name, '/', 1) = (select auth.uid())::text);

create policy "invisible_support_public_images_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'invisible-support-public-images'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and name ~ '^[^/]+/images/[A-Za-z0-9_-]+/[a-f0-9-]{36}\.(jpg|png|gif|webp|avif)$'
  and exists (
    select 1 from public.assets a
    where a.owner_id = (select auth.uid()) and a.id = split_part(objects.name, '/', 3) and a.kind = 'image'
    and case a.mime_type
      when 'image/jpeg' then right(objects.name, 4) = '.jpg'
      when 'image/png'  then right(objects.name, 4) = '.png'
      when 'image/gif'  then right(objects.name, 4) = '.gif'
      when 'image/webp' then right(objects.name, 5) = '.webp'
      when 'image/avif' then right(objects.name, 5) = '.avif'
      else false
    end
  )
);

create policy "invisible_support_public_images_delete_own"
on storage.objects for delete to authenticated
using (bucket_id = 'invisible-support-public-images' and split_part(name, '/', 1) = (select auth.uid())::text);

notify pgrst, 'reload schema';
commit;
