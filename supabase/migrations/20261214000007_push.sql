-- Beauty Date · avisos push al iPhone (APNs)
-- La función «avisos» se llama con cada aviso nuevo y decide: push si la persona tiene la app con avisos
-- activados; si no, SMS (solo para clientas y solo en cambios, rechazos y recordatorios).

create table public.push_tokens (
  token      text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
grant select, delete on public.push_tokens to authenticated;
create policy "push: ver los míos"    on public.push_tokens for select using (user_id = auth.uid());
create policy "push: borrar los míos" on public.push_tokens for delete using (user_id = auth.uid());

-- Guardar el identificador del iPhone. Si estaba con otra cuenta (cambio de sesión en el mismo móvil), pasa a la actual.
create or replace function public.save_push_token(tok text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if tok is null or char_length(tok) not between 32 and 200 or tok !~ '^[0-9a-fA-F]+$' then raise exception 'Token no válido'; end if;
  insert into push_tokens (token, user_id, updated_at) values (lower(tok), auth.uid(), now())
    on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
end $$;
revoke execute on function public.save_push_token(text) from public, anon, authenticated;
grant execute on function public.save_push_token(text) to authenticated;

-- Cada aviso se entrega una sola vez (push o SMS): la función lo reclama poniendo delivered_at
alter table public.notifications add column delivered_at timestamptz;

drop trigger if exists notifications_sms on public.notifications;
create trigger notifications_avisos after insert on public.notifications
  for each row execute function public._call_avisos();
