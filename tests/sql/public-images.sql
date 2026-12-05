-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/sql/public-images.sql
-- against an EMPTY, disposable PostgreSQL database; not a Supabase project.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1]
$$;
create table storage.buckets (id text primary key, name text, public boolean, allowed_mime_types text[]);
create table storage.objects (bucket_id text references storage.buckets(id), name text, primary key (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema auth, storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

\ir ../../supabase/schema.sql
insert into auth.users values ('0153ceae-17a0-48d2-ad29-979d4f766601'), ('0153ceae-17a0-48d2-ad29-979d4f766602');
insert into public.assets (id, owner_id, kind, name, mime_type, storage_path) values
  ('photo', '0153ceae-17a0-48d2-ad29-979d4f766601', 'image', 'example.png', 'image/png', '0153ceae-17a0-48d2-ad29-979d4f766601/images/photo/image.png'),
  ('vector', '0153ceae-17a0-48d2-ad29-979d4f766601', 'image', 'vector.svg', 'image/svg+xml', '0153ceae-17a0-48d2-ad29-979d4f766601/images/vector/vector.svg'),
  ('doc', '0153ceae-17a0-48d2-ad29-979d4f766601', 'document', 'notes.pdf', 'application/pdf', '0153ceae-17a0-48d2-ad29-979d4f766601/documents/doc/notes.pdf');
\ir ../../supabase/migrations/20261205000000_public_images.sql
\ir ../../supabase/migrations/20261205000000_public_images.sql

do $$ begin
  assert (select count(*) = 3 and count(public_path) = 0 from public.assets), 'existing rows must remain private';
  assert (select not public from storage.buckets where id = 'invisible-support-assets'), 'originals bucket must remain private';
  assert (select public and not 'image/svg+xml' = any(allowed_mime_types)
    from storage.buckets where id = 'invisible-support-public-images'), 'public bucket must allow only shareable raster formats';
  assert not has_table_privilege('anon', 'public.assets', 'select'), 'anonymous users must not be able to list metadata';
  assert has_table_privilege('authenticated', 'public.assets', 'insert'), 'fresh projects must opt in to the Data API';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '0153ceae-17a0-48d2-ad29-979d4f766601', false);
insert into storage.objects values ('invisible-support-public-images', '0153ceae-17a0-48d2-ad29-979d4f766601/images/photo/0153ceae-17a0-48d2-ad29-979d4f766603.png');
update public.assets set public_path = '0153ceae-17a0-48d2-ad29-979d4f766601/images/photo/0153ceae-17a0-48d2-ad29-979d4f766603.png' where id = 'photo';

do $$ declare invalid_name text; begin
  assert (select count(*) = 1 from storage.objects), 'owners can manage their public copies';
  foreach invalid_name in array array[
    '0153ceae-17a0-48d2-ad29-979d4f766602/images/photo/0153ceae-17a0-48d2-ad29-979d4f766603.png',
    '0153ceae-17a0-48d2-ad29-979d4f766601/images/photo/0153ceae-17a0-48d2-ad29-979d4f766603.jpg',
    '0153ceae-17a0-48d2-ad29-979d4f766601/images/doc/0153ceae-17a0-48d2-ad29-979d4f766603.png',
    '0153ceae-17a0-48d2-ad29-979d4f766601/images/vector/0153ceae-17a0-48d2-ad29-979d4f766603.svg'
  ] loop
    begin
      insert into storage.objects values ('invisible-support-public-images', invalid_name);
      raise exception 'bad public object accepted: %', invalid_name;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    update public.assets set public_path = '0153ceae-17a0-48d2-ad29-979d4f766601/images/doc/0153ceae-17a0-48d2-ad29-979d4f766603.png' where id = 'doc';
    raise exception 'documents must not become public';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '0153ceae-17a0-48d2-ad29-979d4f766602', false);
do $$ begin
  assert (select count(*) = 0 from storage.objects), 'other users cannot list public bucket objects through RLS';
  assert (select count(*) = 0 from public.assets), 'other users cannot see asset metadata';
  delete from storage.objects;
  assert not found, 'other users cannot delete public copies';
end $$;

select set_config('request.jwt.claim.sub', '0153ceae-17a0-48d2-ad29-979d4f766601', false);
do $$ begin
  delete from storage.objects;
  assert found, 'owners can remove their public copies';
end $$;
reset role;

\ir ../../supabase/migrations/20261205010000_production_health.sql
\ir ../../supabase/migrations/20261205010000_production_health.sql

do $$ begin
  assert not has_table_privilege('anon', 'public.assets', 'select'), 'private asset permissions must not change';
  assert not has_table_privilege('authenticated', 'public.invisible_support_health', 'update'), 'signed-in users must not change the health row';
  assert not has_table_privilege('anon', 'public.invisible_support_health', 'insert'), 'anonymous writes must be denied';
end $$;

set role anon;
do $$ begin
  assert (select count(*) = 1 and min(status) = 'ok' and min(schema_version) = 1 from public.invisible_support_health), 'the anonymous check must read exactly one row';
  begin
    update public.invisible_support_health set schema_version = 2;
    raise exception 'anonymous health update was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
