-- A synthetic row for a public, read-only PostgREST health check. No app data.
begin;

create table if not exists public.invisible_support_health (
  status text primary key check (status = 'ok'),
  schema_version smallint not null check (schema_version > 0)
);

insert into public.invisible_support_health (status, schema_version)
values ('ok', 1)
on conflict (status) do update set schema_version = greatest(invisible_support_health.schema_version, excluded.schema_version);

alter table public.invisible_support_health enable row level security;
revoke all on table public.invisible_support_health from public, anon, authenticated, service_role;
grant select on table public.invisible_support_health to anon;

drop policy if exists "invisible_support_health_anon_read" on public.invisible_support_health;
create policy "invisible_support_health_anon_read"
on public.invisible_support_health for select to anon using (status = 'ok');

notify pgrst, 'reload schema';
commit;
