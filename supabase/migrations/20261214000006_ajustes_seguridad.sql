-- Beauty Date · ajustes que pide el revisor de seguridad de Supabase
alter function public.fmt_es(timestamptz, text) set search_path = pg_catalog;

-- Sin sesión se ven los servicios visibles sin preguntar si alguien es admin
drop policy "servicios: visibles para todos, todos para la admin" on public.services;
create policy "servicios: visibles sin sesión" on public.services for select to anon using (visible);
create policy "servicios: visibles, y todos para la admin" on public.services for select to authenticated using (visible or is_salon_admin(salon_id));
revoke execute on function public.is_salon_admin(uuid) from anon;

-- Extensiones fuera de «public»
create schema if not exists extensions;
alter extension btree_gist set schema extensions;
do $$ begin
  drop extension if exists pg_net;
  create extension pg_net schema extensions;
exception when others then raise notice 'pg_net no disponible (solo en pruebas locales)'; end $$;
