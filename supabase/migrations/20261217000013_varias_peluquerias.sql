-- Beauty Date · 13 · Cualquier peluquería con sus clientas
--   · La peluquera da de alta su peluquería desde la app: queda «pendiente» y solo la ve ella.
--   · Juanra (administrador de Beauty Date, tabla platform_admins) la aprueba; entonces la ven las clientas.
--   · La clienta busca su peluquería (por nombre, pueblo o código) o entra con su enlace/QR, y puede tener varias.
--   · Mientras no está aprobada no se ven sus servicios, productos, promociones ni horario, y no admite reservas de clientas.

-- ───────── peluquería: estado, tipo y pueblo ─────────
alter table public.salons
  add column status     text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  add column kind       text not null default 'Peluquería' check (char_length(kind) between 2 and 30),
  add column town       text check (town is null or char_length(town) <= 60),
  add column created_by uuid references public.profiles(id) on delete set null;
-- Las que ya existían (H&G) siguen funcionando
update public.salons set status = 'active';

-- ───────── administradores de Beauty Date (aprueban peluquerías) ─────────
create table public.platform_admins (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.platform_admins enable row level security;
-- Juanra (si ya tiene cuenta). Nadie se puede añadir desde la app.
insert into public.platform_admins (user_id) select id from public.profiles where phone = '+34624737735' on conflict do nothing;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;

-- Peluquería abierta al público (aprobada)
create or replace function public.salon_is_active(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from salons where id = s and status = 'active')
$$;

-- ───────── quién ve cada peluquería y su catálogo ─────────
drop policy "peluquerías: todos las ven" on public.salons;
create policy "peluquerías: las aprobadas, y las mías" on public.salons for select
  using (status = 'active' or is_salon_admin(id) or is_platform_admin());

drop policy "servicios: visibles sin sesión" on public.services;
drop policy "servicios: visibles, y todos para la admin" on public.services;
create policy "servicios: visibles de las aprobadas, sin sesión" on public.services for select to anon
  using (visible and salon_is_active(salon_id));
create policy "servicios: visibles de las aprobadas, todos para la admin" on public.services for select to authenticated
  using ((visible and salon_is_active(salon_id)) or is_salon_admin(salon_id));
drop policy "horario: todos lo ven" on public.opening_hours;
create policy "horario: el de las aprobadas, y el mío" on public.opening_hours for select
  using (salon_is_active(salon_id) or is_salon_admin(salon_id));
drop policy "productos: visibles, y todos para la admin" on public.products;
create policy "productos: visibles de las aprobadas, todos para la admin" on public.products for select
  using ((visible and salon_is_active(salon_id)) or is_salon_admin(salon_id));
drop policy "promociones: las públicas, y todas para la admin" on public.promotions;
create policy "promociones: las públicas de las aprobadas, todas para la admin" on public.promotions for select
  using ((active and kind <> 'coupon' and salon_is_active(salon_id)) or is_salon_admin(salon_id));

-- La peluquera puede cambiar también el tipo y el pueblo (el estado, no: eso lo hace Juanra)
grant update (kind, town) on public.salons to authenticated;

-- Una clienta no puede reservar en una peluquería sin aprobar (la peluquera sí, para probar)
create or replace function public._salon_open_for_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by = 'client' and not salon_is_active(new.salon_id) then
    raise exception 'Esta peluquería aún no admite reservas';
  end if;
  return new;
end $$;
create trigger appointments_salon_open before insert on public.appointments
  for each row execute function public._salon_open_for_booking();

-- ───────── las peluquerías de cada clienta ─────────
create table public.client_salons (
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  salon_id uuid not null references public.salons(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, salon_id)
);
alter table public.client_salons enable row level security;
revoke all on public.client_salons from anon, authenticated;
grant select, insert, delete on public.client_salons to authenticated;
create policy "mis peluquerías: las veo"   on public.client_salons for select using (user_id = auth.uid());
create policy "mis peluquerías: añado una aprobada" on public.client_salons for insert
  with check (user_id = auth.uid() and salon_is_active(salon_id));
create policy "mis peluquerías: quito una" on public.client_salons for delete using (user_id = auth.uid());
-- Las clientas que ya tenían citas
insert into public.client_salons (user_id, salon_id)
select distinct user_id, salon_id from public.clients where user_id is not null on conflict do nothing;
revoke all on public.platform_admins from anon, authenticated;

-- Mis peluquerías: las que añadí, en las que tengo citas y las que administro (las pendientes, solo si soy su admin)
create or replace function public.my_salons()
returns table (id uuid, slug text, name text, kind text, town text, address text, phone text, status text, is_admin boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.slug, s.name, s.kind, s.town, s.address, s.phone, s.status,
         exists (select 1 from salon_admins a where a.salon_id = s.id and a.user_id = auth.uid())
    from salons s
   where (s.id in (select salon_id from client_salons where user_id = auth.uid())
          or s.id in (select salon_id from clients where user_id = auth.uid())
          or s.id in (select salon_id from salon_admins where user_id = auth.uid()))
     and (s.status = 'active' or exists (select 1 from salon_admins a where a.salon_id = s.id and a.user_id = auth.uid()))
   order by s.name
$$;

-- ───────── buscador (sin acentos ni mayúsculas) ─────────
create or replace function public._plain(t text) returns text language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc')
$$;
create or replace function public.search_salons(q text)
returns table (id uuid, slug text, name text, kind text, town text, address text)
language sql stable security definer set search_path = public as $$
  select s.id, s.slug, s.name, s.kind, s.town, s.address
    from salons s
   where s.status = 'active'
     and char_length(trim(coalesce(q, ''))) >= 2
     and (_plain(s.name) like '%' || _plain(trim(q)) || '%'
          or _plain(s.town) like '%' || _plain(trim(q)) || '%'
          or _plain(s.address) like '%' || _plain(trim(q)) || '%'
          or s.slug = _plain(trim(q)))
   order by (s.slug = _plain(trim(q))) desc, (_plain(s.name) like _plain(trim(q)) || '%') desc, s.name
   limit 20
$$;

-- ───────── avisos nuevos: peluquería pendiente (a Juanra) y aprobada (a la peluquera) ─────────
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('booked', 'booked_by_salon', 'rescheduled', 'changed', 'accepted',
  'rejected', 'cancelled', 'reminder', 'salon_new', 'salon_approved', 'salon_suspended'));

-- ───────── alta de una peluquería ─────────
create or replace function public.create_salon(p_name text, p_kind text, p_town text, p_address text, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; base text; sl text; n int := 1; sid uuid; pa record;
begin
  select * into pr from profiles where id = me;
  if pr.id is null then raise exception 'Entra con tu móvil para dar de alta tu peluquería'; end if;
  if coalesce(trim(pr.name), '') = '' then raise exception 'Dinos tu nombre antes de dar de alta tu peluquería'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Escribe el nombre de la peluquería'; end if;
  if char_length(trim(p_name)) > 60 then raise exception 'El nombre es demasiado largo (máximo 60)'; end if;
  if char_length(trim(coalesce(p_town, ''))) < 2 then raise exception 'Escribe el pueblo o la ciudad'; end if;
  if char_length(trim(coalesce(p_phone, ''))) < 9 then raise exception 'Escribe el teléfono de la peluquería'; end if;
  if (select count(*) from salons where created_by = me) >= 3 then raise exception 'Ya has dado de alta 3 peluquerías. Para más, escribe a Beauty Date.'; end if;

  -- Código corto y único para el enlace (p. ej. «salon-marta»)
  base := trim(both '-' from regexp_replace(_plain(trim(p_name)), '[^a-z0-9]+', '-', 'g'));
  base := trim(both '-' from left(base, 30));
  if char_length(base) < 2 then base := 'peluqueria'; end if;
  sl := base;
  while exists (select 1 from salons where slug = sl) loop n := n + 1; sl := base || '-' || n; end loop;

  insert into salons (slug, name, kind, town, address, phone, status, created_by)
  values (sl, trim(p_name), coalesce(nullif(trim(p_kind), ''), 'Peluquería'), trim(p_town), nullif(trim(p_address), ''), trim(p_phone), 'pending', me)
  returning id into sid;
  insert into salon_admins (salon_id, user_id) values (sid, me);
  -- Horario de partida (lo cambia en el panel)
  insert into opening_hours (salon_id, weekday, opens, closes)
  select sid, d, o::time, c::time from (values (2,'09:30','14:00'),(2,'16:00','20:00'),(3,'09:30','14:00'),(3,'16:00','20:00'),
    (4,'09:30','14:00'),(4,'16:00','20:00'),(5,'09:30','14:00'),(5,'16:00','20:00'),(6,'09:00','14:00')) v(d, o, c);

  -- Aviso a los administradores de Beauty Date
  for pa in select user_id from platform_admins loop
    insert into notifications (salon_id, audience, user_id, kind, title, body)
    values (sid, 'client', pa.user_id, 'salon_new', 'Peluquería nueva por aprobar',
            trim(p_name) || ' · ' || trim(p_town) || ' · alta de ' || pr.name || ' (' || coalesce(pr.phone, 'sin móvil') || ')');
  end loop;
  return sl;
end $$;

-- ───────── Juanra: lista y aprobación ─────────
create or replace function public.platform_salons()
returns table (id uuid, slug text, name text, kind text, town text, address text, phone text, status text, created_at timestamptz,
               owner_name text, owner_phone text, clients bigint, appointments bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Sin permiso'; end if;
  return query
  select s.id, s.slug, s.name, s.kind, s.town, s.address, s.phone, s.status, s.created_at, p.name, p.phone,
         (select count(*) from clients c where c.salon_id = s.id), (select count(*) from appointments a where a.salon_id = s.id)
    from salons s left join profiles p on p.id = s.created_by
   order by (s.status = 'pending') desc, s.created_at desc;
end $$;

create or replace function public.platform_set_salon_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare s salons;
begin
  if not is_platform_admin() then raise exception 'Sin permiso'; end if;
  if p_status not in ('pending', 'active', 'suspended') then raise exception 'Estado no válido'; end if;
  select * into s from salons where id = p_id for update;
  if s.id is null then raise exception 'Peluquería no encontrada'; end if;
  if s.status = p_status then return; end if;
  update salons set status = p_status where id = p_id;
  if p_status = 'active' then
    insert into notifications (salon_id, audience, kind, title, body)
    values (p_id, 'salon', 'salon_approved', 'Tu peluquería ya está en Beauty Date',
            s.name || ' ya aparece en el buscador y tus clientas pueden reservar. Comparte tu enlace o tu QR desde Ajustes.');
  elsif p_status = 'suspended' then
    insert into notifications (salon_id, audience, kind, title, body)
    values (p_id, 'salon', 'salon_suspended', 'Tu peluquería está en pausa',
            s.name || ' no aparece en el buscador y las clientas no pueden reservar. Escribe a Beauty Date si es un error.');
  end if;
end $$;

-- ───────── permisos de las funciones ─────────
revoke execute on function public.is_platform_admin(), public.salon_is_active(uuid), public._salon_open_for_booking(), public.my_salons(),
  public._plain(text), public.search_salons(text), public.create_salon(text, text, text, text, text), public.platform_salons(),
  public.platform_set_salon_status(uuid, text) from public, anon, authenticated;
grant execute on function public.is_platform_admin(), public.salon_is_active(uuid) to anon, authenticated;  -- las usan las políticas
grant execute on function public.search_salons(text) to anon, authenticated;
grant execute on function public.my_salons(), public.create_salon(text, text, text, text, text), public.platform_salons(),
  public.platform_set_salon_status(uuid, text) to authenticated;
