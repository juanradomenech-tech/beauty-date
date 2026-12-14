-- Beauty Date · esquema, seguridad por filas (RLS) y funciones
-- Todo lo importante se comprueba aquí, no solo en la pantalla:
--   · dos citas no pueden solaparse nunca (restricción de exclusión, aunque dos clientas reserven a la vez);
--   · una clienta solo ve sus citas; nunca ve las notas privadas de la peluquera;
--   · las citas solo se crean y cambian con las funciones de abajo (no hay permiso de escritura directa).
-- Preparado para varias peluquerías: cada dato lleva su salon_id.

create extension if not exists btree_gist;

-- ───────────────────────── tablas ─────────────────────────

create table public.salons (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name               text not null check (char_length(name) between 1 and 60),
  phone              text check (phone is null or char_length(phone) <= 20),
  address            text check (address is null or char_length(address) <= 120),
  timezone           text not null default 'Europe/Madrid',
  slot_minutes       int  not null default 15  check (slot_minutes in (5, 10, 15, 20, 30)),
  buffer_minutes     int  not null default 10  check (buffer_minutes between 0 and 60),
  min_notice_minutes int  not null default 120 check (min_notice_minutes between 0 and 10080),
  max_days           int  not null default 60  check (max_days between 1 and 365),
  cancel_hours       int  not null default 24  check (cancel_hours between 0 and 168),
  reminder_hours     int  not null default 24  check (reminder_hours between 1 and 168),
  sms_reminders      boolean not null default true,
  banner_eyebrow     text check (banner_eyebrow is null or char_length(banner_eyebrow) <= 40),
  banner_title       text check (banner_title is null or char_length(banner_title) <= 60),
  banner_text        text check (banner_text is null or char_length(banner_text) <= 140),
  created_at         timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  name       text not null default '' check (char_length(name) <= 60),
  email      text check (email is null or (char_length(email) <= 120 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone      text,
  created_at timestamptz not null default now()
);

-- Quién administra cada peluquería. Solo se da desde el SQL Editor (lo hace Juanra), nunca desde la app.
create table public.salon_admins (
  salon_id uuid not null references public.salons(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (salon_id, user_id)
);

create table public.services (
  id          uuid primary key default gen_random_uuid(),
  salon_id    uuid not null references public.salons(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  category    text not null check (char_length(category) between 1 and 30),
  minutes     int  not null check (minutes between 5 and 480),
  price_cents int  not null check (price_cents between 0 and 100000),
  price_from  boolean not null default false,   -- se muestra «desde»
  position    int  not null default 0,
  visible     boolean not null default true,
  created_at  timestamptz not null default now()
);
create index on public.services (salon_id, position);

-- Horario semanal: varias franjas por día (mañana y tarde). weekday: 1 = lunes … 7 = domingo.
create table public.opening_hours (
  id       bigint generated always as identity primary key,
  salon_id uuid not null references public.salons(id) on delete cascade,
  weekday  smallint not null check (weekday between 1 and 7),
  opens    time not null,
  closes   time not null,
  check (closes > opens)
);
create index on public.opening_hours (salon_id, weekday);

-- Festivos, vacaciones y bloqueos puntuales
create table public.closures (
  id        bigint generated always as identity primary key,
  salon_id  uuid not null references public.salons(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at   timestamptz not null,
  reason    text check (reason is null or char_length(reason) <= 80),
  check (ends_at > starts_at)
);
create index on public.closures (salon_id, starts_at);

-- Ficha de clienta en cada peluquería. user_id vacío = clienta sin app (cita creada a mano por la peluquera).
create table public.clients (
  id            uuid primary key default gen_random_uuid(),
  salon_id      uuid not null references public.salons(id) on delete cascade,
  user_id       uuid references public.profiles(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 60),
  phone         text check (phone is null or char_length(phone) <= 20),
  private_notes text not null default '' check (char_length(private_notes) <= 1000),
  no_shows      int  not null default 0 check (no_shows >= 0),
  created_at    timestamptz not null default now(),
  unique (salon_id, user_id)
);
create index on public.clients (salon_id, phone);

create table public.appointments (
  id               uuid primary key default gen_random_uuid(),
  salon_id         uuid not null references public.salons(id) on delete cascade,
  client_id        uuid not null references public.clients(id) on delete cascade,
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,           -- fin de los servicios
  block_until      timestamptz not null,           -- fin + margen entre citas (lo que ocupa en la agenda)
  minutes          int  not null check (minutes between 5 and 720),
  price_cents      int  not null check (price_cents >= 0),
  status           text not null default 'confirmed'
                   check (status in ('confirmed', 'change_pending', 'rejected', 'cancelled', 'done', 'no_show')),
  changed_by_salon boolean not null default false,
  prev_starts_at   timestamptz,                    -- hora anterior cuando la peluquera la cambia
  note             text check (note is null or char_length(note) <= 300),
  reject_reason    text check (reject_reason is null or char_length(reject_reason) <= 300),
  created_by       text not null default 'client' check (created_by in ('client', 'salon')),
  reminded_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (ends_at > starts_at and block_until >= ends_at),
  -- Nunca dos citas activas que se pisen en la misma peluquería
  constraint sin_solapes exclude using gist (salon_id with =, tstzrange(starts_at, block_until, '[)') with &&)
    where (status in ('confirmed', 'change_pending', 'done', 'no_show'))
);
create index on public.appointments (salon_id, starts_at);
create index on public.appointments (client_id, starts_at);

-- Servicios de cada cita, copiados en el momento de reservar (si luego cambia el precio, la cita no cambia)
create table public.appointment_services (
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  position       int  not null,
  service_id     uuid references public.services(id) on delete set null,
  name           text not null,
  minutes        int  not null,
  price_cents    int  not null,
  primary key (appointment_id, position)
);

-- Avisos: a la clienta (cambio, rechazo, recordatorio…) y a la peluquería (reserva nueva, cancelación…).
-- La función «avisos» los manda por SMS cuando toca (sms_status).
create table public.notifications (
  id             bigint generated always as identity primary key,
  salon_id       uuid not null references public.salons(id) on delete cascade,
  audience       text not null check (audience in ('client', 'salon')),
  client_id      uuid references public.clients(id) on delete cascade,
  user_id        uuid references public.profiles(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete cascade,
  kind           text not null check (kind in ('booked', 'booked_by_salon', 'rescheduled', 'changed', 'accepted',
                                               'rejected', 'cancelled', 'reminder')),
  title          text not null,
  body           text not null,
  sms_status     text check (sms_status in ('pending', 'sent', 'failed', 'skipped')),
  read_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
create index on public.notifications (salon_id, audience, created_at desc);

-- ───────────────────────── altas ─────────────────────────

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, phone) values (new.id, case when coalesce(new.phone, '') = '' then null else '+' || ltrim(new.phone, '+') end)
    on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── ayudas ─────────────────────────

create or replace function public.is_salon_admin(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from salon_admins where salon_id = s and user_id = auth.uid())
$$;

create or replace function public.my_client_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from clients where user_id = auth.uid()
$$;

-- «martes 15 de diciembre, 10:30» en la hora de la peluquería
create or replace function public.fmt_es(t timestamptz, tz text) returns text
language sql stable as $$
  select (array['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[extract(isodow from t at time zone tz)::int]
      || ' ' || extract(day from t at time zone tz)::int || ' de '
      || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from t at time zone tz)::int]
      || ', ' || to_char(t at time zone tz, 'FMHH24:MI')
$$;

-- Duración y precio de unos servicios. Falla si alguno no existe, no es de la peluquería o está oculto (salvo admin).
create or replace function public._totals(p_salon uuid, p_services uuid[], p_admin boolean, out minutes int, out price_cents int)
language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  if p_services is null or cardinality(p_services) = 0 then raise exception 'Elige al menos un servicio'; end if;
  if cardinality(p_services) > 10 then raise exception 'Como máximo 10 servicios por cita'; end if;
  select count(*), sum(s.minutes), sum(s.price_cents) into n, minutes, price_cents
    from services s where s.salon_id = p_salon and s.id = any(p_services) and (s.visible or p_admin);
  if n <> (select count(distinct x) from unnest(p_services) x) then raise exception 'Algún servicio ya no está disponible'; end if;
end $$;

-- ¿Cabe una cita que empieza en p_start y dura p_minutes?
-- strict (clientas): alineada a los huecos, con la antelación mínima y máxima, dentro del horario y sin cierres.
-- no strict (peluquera): solo que no se pise con otra cita (puede atender fuera de horario si quiere).
create or replace function public._slot_ok(p_salon uuid, p_start timestamptz, p_minutes int, p_exclude uuid, p_strict boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  s salons;
  loc timestamp; loc_end timestamp;
begin
  select * into s from salons where id = p_salon;
  if not found then return false; end if;
  if exists (select 1 from appointments a
              where a.salon_id = p_salon and a.status in ('confirmed', 'change_pending', 'done', 'no_show')
                and (p_exclude is null or a.id <> p_exclude)
                and tstzrange(a.starts_at, a.block_until, '[)')
                    && tstzrange(p_start, p_start + make_interval(mins => p_minutes + s.buffer_minutes), '[)')) then
    return false;
  end if;
  if not p_strict then return true; end if;

  if p_start < now() + make_interval(mins => s.min_notice_minutes) then return false; end if;
  if p_start > now() + make_interval(days => s.max_days) then return false; end if;
  loc := p_start at time zone s.timezone;
  loc_end := loc + make_interval(mins => p_minutes);
  if (extract(epoch from loc::time)::int / 60) % s.slot_minutes <> 0 then return false; end if;
  if loc_end::date <> loc::date and loc_end::time <> '00:00' then return false; end if;
  if not exists (select 1 from opening_hours h
                  where h.salon_id = p_salon and h.weekday = extract(isodow from loc)::int
                    and loc::time >= h.opens and loc_end <= loc::date + h.closes) then
    return false;
  end if;
  if exists (select 1 from closures c where c.salon_id = p_salon
              and tstzrange(c.starts_at, c.ends_at, '[)') && tstzrange(p_start, p_start + make_interval(mins => p_minutes), '[)')) then
    return false;
  end if;
  return true;
end $$;

create or replace function public._notify(p_appt uuid, p_audience text, p_kind text, p_title text, p_body text, p_sms boolean)
returns void language plpgsql security definer set search_path = public as $$
declare a appointments; c clients;
begin
  select * into a from appointments where id = p_appt;
  select * into c from clients where id = a.client_id;
  if p_audience = 'client' and c.user_id is null and c.phone is null then return; end if;
  insert into notifications (salon_id, audience, client_id, user_id, appointment_id, kind, title, body, sms_status)
  values (a.salon_id, p_audience, c.id, case when p_audience = 'client' then c.user_id end, a.id, p_kind, p_title, p_body,
          case when p_audience = 'client' and p_sms and c.phone is not null then 'pending' end);
end $$;

create or replace function public._set_services(p_appt uuid, p_salon uuid, p_services uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from appointment_services where appointment_id = p_appt;
  insert into appointment_services (appointment_id, position, service_id, name, minutes, price_cents)
  select p_appt, row_number() over (order by array_position(p_services, s.id)), s.id, s.name, s.minutes, s.price_cents
    from services s where s.salon_id = p_salon and s.id = any(p_services);
end $$;

create or replace function public._services_text(p_appt uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg(name, ', ' order by position), '') from appointment_services where appointment_id = p_appt
$$;

-- ───────────────────────── huecos libres ─────────────────────────

create or replace function public.available_slots(p_salon uuid, p_services uuid[], p_from date, p_days int, p_exclude uuid default null)
returns table (starts_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare s salons; t record;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  select * into s from salons where id = p_salon;
  if not found then raise exception 'Peluquería no encontrada'; end if;
  select * into t from _totals(p_salon, p_services, false);
  return query
    select x.ts from (
      select (d::date + h.opens + make_interval(mins => g * s.slot_minutes)) at time zone s.timezone as ts
        from generate_series(p_from, p_from + least(greatest(p_days, 1), 62) - 1, interval '1 day') d
        join opening_hours h on h.salon_id = p_salon and h.weekday = extract(isodow from d)::int
        cross join lateral generate_series(0, ((extract(epoch from (h.closes - h.opens))::int / 60 - t.minutes) / s.slot_minutes)) g
       where extract(epoch from (h.closes - h.opens))::int / 60 >= t.minutes
    ) x
    where _slot_ok(p_salon, x.ts, t.minutes, p_exclude, true)
    order by x.ts;
end $$;

-- ───────────────────────── clienta ─────────────────────────

create or replace function public.book_appointment(p_salon uuid, p_services uuid[], p_start timestamptz, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p profiles; s salons; t record; cid uuid; aid uuid;
begin
  if me is null then raise exception 'Inicia sesión'; end if;
  select * into p from profiles where id = me;
  if coalesce(trim(p.name), '') = '' then raise exception 'Dinos tu nombre antes de reservar'; end if;
  select * into s from salons where id = p_salon;
  if not found then raise exception 'Peluquería no encontrada'; end if;
  select * into t from _totals(p_salon, p_services, false);

  insert into clients (salon_id, user_id, name, phone) values (p_salon, me, p.name, p.phone)
    on conflict (salon_id, user_id) do update set name = excluded.name, phone = coalesce(clients.phone, excluded.phone)
    returning id into cid;

  if (select count(*) from appointments where client_id = cid and starts_at > now()
        and status in ('confirmed', 'change_pending')) >= 3 then
    raise exception 'Ya tienes 3 citas pendientes. Para más, llama a la peluquería.';
  end if;
  if not _slot_ok(p_salon, p_start, t.minutes, null, true) then raise exception 'Ese hueco ya no está libre'; end if;

  begin
    insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents, note, created_by)
    values (p_salon, cid, p_start, p_start + make_interval(mins => t.minutes),
            p_start + make_interval(mins => t.minutes + s.buffer_minutes), t.minutes, t.price_cents,
            nullif(trim(p_note), ''), 'client')
    returning id into aid;
  exception when exclusion_violation then
    raise exception 'Ese hueco ya no está libre';
  end;
  perform _set_services(aid, p_salon, p_services);
  perform _notify(aid, 'salon', 'booked', 'Reserva nueva',
                  p.name || ' · ' || fmt_es(p_start, s.timezone) || ' · ' || _services_text(aid), false);
  return aid;
end $$;

create or replace function public._my_appt(p_id uuid) returns appointments
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  select a2.* into a from appointments a2 join clients c on c.id = a2.client_id
   where a2.id = p_id and c.user_id = auth.uid() for update of a2;
  if not found then raise exception 'Cita no encontrada'; end if;
  return a;
end $$;

-- La clienta cambia su cita (día, hora o servicios) hasta cancel_hours antes
create or replace function public.reschedule_appointment(p_id uuid, p_services uuid[], p_start timestamptz, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; t record; c clients;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  a := _my_appt(p_id);
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede cambiar'; end if;
  if a.status = 'confirmed' and a.starts_at < now() + make_interval(hours => s.cancel_hours) then
    raise exception 'Faltan menos de % h: para cambiarla, llama a la peluquería', s.cancel_hours;
  end if;
  select * into t from _totals(a.salon_id, p_services, false);
  if not _slot_ok(a.salon_id, p_start, t.minutes, a.id, true) then raise exception 'Ese hueco ya no está libre'; end if;
  begin
    update appointments set starts_at = p_start, ends_at = p_start + make_interval(mins => t.minutes),
           block_until = p_start + make_interval(mins => t.minutes + s.buffer_minutes), minutes = t.minutes,
           price_cents = t.price_cents, status = 'confirmed', changed_by_salon = false, prev_starts_at = null,
           note = nullif(trim(p_note), ''), reminded_at = null, updated_at = now()
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'Ese hueco ya no está libre';
  end;
  perform _set_services(a.id, a.salon_id, p_services);
  perform _notify(a.id, 'salon', 'rescheduled', 'Cita cambiada por la clienta',
                  c.name || ' · antes ' || fmt_es(a.starts_at, s.timezone) || ' · ahora ' || fmt_es(p_start, s.timezone), false);
end $$;

-- Cancelar: hasta cancel_hours antes; un cambio propuesto por la peluquería se puede rechazar siempre
create or replace function public.cancel_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  a := _my_appt(p_id);
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede cancelar'; end if;
  if a.status = 'confirmed' and a.starts_at < now() + make_interval(hours => s.cancel_hours) then
    raise exception 'Faltan menos de % h: para cancelarla, llama a la peluquería', s.cancel_hours;
  end if;
  update appointments set status = 'cancelled', updated_at = now() where id = a.id;
  perform _notify(a.id, 'salon', 'cancelled',
                  case when a.status = 'change_pending' then 'No acepta el cambio y cancela' else 'Cita cancelada' end,
                  c.name || ' · ' || fmt_es(a.starts_at, s.timezone), false);
end $$;

create or replace function public.accept_change(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  a := _my_appt(p_id);
  if a.status <> 'change_pending' then raise exception 'No hay ningún cambio pendiente'; end if;
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  update appointments set status = 'confirmed', updated_at = now() where id = a.id;
  perform _notify(a.id, 'salon', 'accepted', 'Cambio aceptado', c.name || ' · ' || fmt_es(a.starts_at, s.timezone), false);
end $$;

create or replace function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and audience = 'client' and read_at is null
$$;

create or replace function public.salon_mark_read(p_salon uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_salon_admin(p_salon) then raise exception 'Sin permiso'; end if;
  update notifications set read_at = now() where salon_id = p_salon and audience = 'salon' and read_at is null;
end $$;

-- Borrar la cuenta: se van su perfil, sus fichas de clienta, sus citas y sus avisos
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Inicia sesión'; end if;
  delete from clients where user_id = me;
  delete from auth.users where id = me;
end $$;

-- ───────────────────────── peluquera ─────────────────────────

create or replace function public._admin_appt(p_id uuid) returns appointments
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  select * into a from appointments where id = p_id for update;
  if not found or not is_salon_admin(a.salon_id) then raise exception 'Cita no encontrada'; end if;
  return a;
end $$;

-- Cambiar día, hora o servicios. Si la clienta usa la app, queda «pendiente» hasta que acepta o cancela.
create or replace function public.salon_change(p_id uuid, p_start timestamptz, p_services uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients; t record; svc uuid[]; antes text;
begin
  a := _admin_appt(p_id);
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede cambiar'; end if;
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  svc := coalesce(p_services, (select array_agg(service_id order by position) from appointment_services where appointment_id = a.id and service_id is not null));
  select * into t from _totals(a.salon_id, svc, true);
  if not _slot_ok(a.salon_id, p_start, t.minutes, a.id, false) then raise exception 'Ese hueco está ocupado'; end if;
  antes := fmt_es(coalesce(a.prev_starts_at, a.starts_at), s.timezone);
  begin
    update appointments set starts_at = p_start, ends_at = p_start + make_interval(mins => t.minutes),
           block_until = p_start + make_interval(mins => t.minutes + s.buffer_minutes), minutes = t.minutes,
           price_cents = t.price_cents, changed_by_salon = true,
           prev_starts_at = coalesce(a.prev_starts_at, a.starts_at),
           status = case when c.user_id is null then 'confirmed' else 'change_pending' end,
           reminded_at = null, updated_at = now()
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'Ese hueco está ocupado';
  end;
  if p_services is not null then perform _set_services(a.id, a.salon_id, svc); end if;
  perform _notify(a.id, 'client', 'changed', s.name || ' ha cambiado tu cita',
                  'Antes: ' || antes || '. Ahora: ' || fmt_es(p_start, s.timezone) || ' (' || _services_text(a.id) || ').', true);
end $$;

create or replace function public.salon_reject(p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons;
begin
  a := _admin_appt(p_id);
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede rechazar'; end if;
  select * into s from salons where id = a.salon_id;
  update appointments set status = 'rejected', reject_reason = nullif(trim(p_reason), ''), updated_at = now() where id = a.id;
  perform _notify(a.id, 'client', 'rejected', s.name || ' no puede atenderte',
                  'Tu cita del ' || fmt_es(a.starts_at, s.timezone) || ' no se puede hacer.'
                  || coalesce(' Motivo: ' || nullif(trim(p_reason), '') || '.', '') || ' Puedes reservar otra hora en la app.', true);
end $$;

-- Atendida / no se presentó (y deshacerlo, volviendo a «confirmada»)
create or replace function public.salon_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  a := _admin_appt(p_id);
  if p_status not in ('done', 'no_show', 'confirmed') then raise exception 'Estado no válido'; end if;
  if a.status not in ('confirmed', 'change_pending', 'done', 'no_show') then raise exception 'Esta cita no está activa'; end if;
  update appointments set status = p_status, updated_at = now() where id = a.id;
  if a.status <> 'no_show' and p_status = 'no_show' then
    update clients set no_shows = no_shows + 1 where id = a.client_id;
  elsif a.status = 'no_show' and p_status <> 'no_show' then
    update clients set no_shows = greatest(no_shows - 1, 0) where id = a.client_id;
  end if;
end $$;

-- Cita creada a mano (clientas que llaman por teléfono). Usa una ficha existente o crea una nueva.
create or replace function public.salon_create(p_salon uuid, p_client uuid, p_name text, p_phone text,
                                               p_services uuid[], p_start timestamptz, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s salons; t record; cid uuid; aid uuid; ph text; c clients;
begin
  if not is_salon_admin(p_salon) then raise exception 'Sin permiso'; end if;
  select * into s from salons where id = p_salon;
  select * into t from _totals(p_salon, p_services, true);
  if p_client is not null then
    select id into cid from clients where id = p_client and salon_id = p_salon;
    if cid is null then raise exception 'Clienta no encontrada'; end if;
  else
    if coalesce(trim(p_name), '') = '' then raise exception 'Escribe el nombre de la clienta'; end if;
    ph := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
    if ph is not null and left(ph, 1) <> '+' then ph := '+34' || ph; end if;
    if ph is not null then select id into cid from clients where salon_id = p_salon and phone = ph limit 1; end if;
    if cid is null then
      insert into clients (salon_id, name, phone) values (p_salon, trim(p_name), ph) returning id into cid;
    end if;
  end if;
  if not _slot_ok(p_salon, p_start, t.minutes, null, false) then raise exception 'Ese hueco está ocupado'; end if;
  begin
    insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents, note, created_by)
    values (p_salon, cid, p_start, p_start + make_interval(mins => t.minutes),
            p_start + make_interval(mins => t.minutes + s.buffer_minutes), t.minutes, t.price_cents, nullif(trim(p_note), ''), 'salon')
    returning id into aid;
  exception when exclusion_violation then
    raise exception 'Ese hueco está ocupado';
  end;
  perform _set_services(aid, p_salon, p_services);
  select * into c from clients where id = cid;
  if c.user_id is not null then
    perform _notify(aid, 'client', 'booked_by_salon', s.name || ' te ha reservado una cita',
                    fmt_es(p_start, s.timezone) || ' · ' || _services_text(aid) || '.', false);
  end if;
  return aid;
end $$;

-- ───────────────────────── recordatorios ─────────────────────────

create or replace function public.queue_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select a.id, a.starts_at, s.name salon_name, s.timezone, s.sms_reminders
      from appointments a join salons s on s.id = a.salon_id
     where a.status in ('confirmed', 'change_pending') and a.reminded_at is null
       and a.starts_at > now() and a.starts_at <= now() + make_interval(hours => s.reminder_hours)
       and a.created_at < now() - interval '2 hours'
     for update of a skip locked
  loop
    update appointments set reminded_at = now() where id = r.id;
    perform _notify(r.id, 'client', 'reminder', 'Recordatorio de tu cita',
                    'Te esperamos en ' || r.salon_name || ' el ' || fmt_es(r.starts_at, r.timezone) || '. Si no puedes venir, avísanos.',
                    r.sms_reminders);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ───────────────────────── seguridad por filas ─────────────────────────

alter table public.salons               enable row level security;
alter table public.profiles             enable row level security;
alter table public.salon_admins         enable row level security;
alter table public.services             enable row level security;
alter table public.opening_hours        enable row level security;
alter table public.closures             enable row level security;
alter table public.clients              enable row level security;
alter table public.appointments         enable row level security;
alter table public.appointment_services enable row level security;
alter table public.notifications        enable row level security;

-- Supabase da por defecto todos los permisos a anon y authenticated sobre lo nuevo: se quitan y se dan solo los necesarios
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select on public.salons to anon, authenticated;
grant update (name, phone, address, slot_minutes, buffer_minutes, min_notice_minutes, max_days, cancel_hours,
              reminder_hours, sms_reminders, banner_eyebrow, banner_title, banner_text) on public.salons to authenticated;
create policy "peluquerías: todos las ven"       on public.salons for select using (true);
create policy "peluquerías: la admin las edita"  on public.salons for update using (is_salon_admin(id)) with check (is_salon_admin(id));

grant select on public.profiles to authenticated;
grant insert (id, name, email) on public.profiles to authenticated;
grant update (name, email) on public.profiles to authenticated;
create policy "perfil: el mío"          on public.profiles for select using (id = auth.uid());
create policy "perfil: crear el mío"    on public.profiles for insert with check (id = auth.uid());
create policy "perfil: editar el mío"   on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

grant select on public.salon_admins to authenticated;
create policy "admins: saber si lo soy" on public.salon_admins for select using (user_id = auth.uid());

grant select on public.services to anon, authenticated;
grant insert, update, delete on public.services to authenticated;
create policy "servicios: visibles para todos, todos para la admin" on public.services for select using (visible or is_salon_admin(salon_id));
create policy "servicios: la admin crea"   on public.services for insert with check (is_salon_admin(salon_id));
create policy "servicios: la admin edita"  on public.services for update using (is_salon_admin(salon_id)) with check (is_salon_admin(salon_id));
create policy "servicios: la admin borra"  on public.services for delete using (is_salon_admin(salon_id));

grant select on public.opening_hours to anon, authenticated;
grant insert, update, delete on public.opening_hours to authenticated;
create policy "horario: todos lo ven"      on public.opening_hours for select using (true);
create policy "horario: la admin crea"     on public.opening_hours for insert with check (is_salon_admin(salon_id));
create policy "horario: la admin edita"    on public.opening_hours for update using (is_salon_admin(salon_id)) with check (is_salon_admin(salon_id));
create policy "horario: la admin borra"    on public.opening_hours for delete using (is_salon_admin(salon_id));

grant select, insert, update, delete on public.closures to authenticated;
create policy "cierres: la admin los ve"   on public.closures for select using (is_salon_admin(salon_id));
create policy "cierres: la admin crea"     on public.closures for insert with check (is_salon_admin(salon_id));
create policy "cierres: la admin edita"    on public.closures for update using (is_salon_admin(salon_id)) with check (is_salon_admin(salon_id));
create policy "cierres: la admin borra"    on public.closures for delete using (is_salon_admin(salon_id));

-- Las fichas (con notas privadas) solo las ve la peluquera
grant select on public.clients to authenticated;
grant update (name, phone, private_notes) on public.clients to authenticated;
create policy "fichas: la admin las ve"    on public.clients for select using (is_salon_admin(salon_id));
create policy "fichas: la admin edita"     on public.clients for update using (is_salon_admin(salon_id)) with check (is_salon_admin(salon_id));

-- Citas: lectura (la clienta las suyas, la admin las de su peluquería); escritura solo con las funciones
grant select on public.appointments to authenticated;
create policy "citas: las mías o las de mi peluquería" on public.appointments for select
  using (client_id in (select my_client_ids()) or is_salon_admin(salon_id));

grant select on public.appointment_services to authenticated;
create policy "servicios de la cita: si veo la cita" on public.appointment_services for select
  using (exists (select 1 from appointments a where a.id = appointment_id));

grant select on public.notifications to authenticated;
create policy "avisos: los míos o los de mi peluquería" on public.notifications for select
  using ((audience = 'client' and user_id = auth.uid()) or (audience = 'salon' and is_salon_admin(salon_id)));

-- Funciones: ninguna para anónimos; las internas (_…, queue_reminders, handle_new_user) para nadie
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.available_slots(uuid, uuid[], date, int, uuid), public.book_appointment(uuid, uuid[], timestamptz, text),
  public.reschedule_appointment(uuid, uuid[], timestamptz, text), public.cancel_appointment(uuid), public.accept_change(uuid),
  public.mark_notifications_read(), public.salon_mark_read(uuid), public.delete_my_account(),
  public.salon_change(uuid, timestamptz, uuid[]), public.salon_reject(uuid, text), public.salon_set_status(uuid, text),
  public.salon_create(uuid, uuid, text, text, uuid[], timestamptz, text),
  public.is_salon_admin(uuid), public.my_client_ids(), public.fmt_es(timestamptz, text) to authenticated;
grant execute on function public.is_salon_admin(uuid) to anon;  -- lo usa la política de servicios (para anónimos da false)

-- Tiempo real (agenda de la peluquera y avisos de la clienta)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.appointments, public.notifications;
  end if;
end $$;
