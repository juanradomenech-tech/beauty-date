-- Glam Date · 20 · Señal al reservar (pago con tarjeta por Stripe)
-- Decidido por Juanra (18-12-2026): tarjeta con Stripe (cada centro conecta su cuenta y el dinero le llega a él),
-- un % para todas las reservas (10, 20, 30, 50 o 100), sin comisión para Glam Date, y se devuelve entera si la clienta
-- cancela a tiempo o si el centro rechaza o anula la cita. Si no se presenta, el centro se la queda.
--
-- Cómo funciona:
--   1. La clienta reserva: si el centro pide señal, la cita queda «pending_payment» y el hueco guardado 35 minutos.
--   2. La app pide a la función «pagos» una página de pago de Stripe (Checkout) en la cuenta del centro.
--   3. Stripe avisa a «pagos» del pago: la cita pasa a confirmada (_deposit_paid) y le llega el aviso al centro.
--      Si no paga a tiempo, la cita se anula sola y el hueco queda libre (_release_holds).
--   4. Si después se anula con derecho a devolución, la devolución se apunta (deposit_refunds) y «pagos» la hace.

-- ───────── Datos ─────────
alter table public.salons add column deposit_pct int not null default 0 check (deposit_pct in (0, 10, 20, 30, 50, 100));

create table public.salon_payments (
  salon_id          uuid primary key references public.salons(id) on delete cascade,
  stripe_account_id text unique,
  charges_enabled   boolean not null default false,
  details_submitted boolean not null default false,
  updated_at        timestamptz not null default now()
);
alter table public.salon_payments enable row level security;
revoke all on public.salon_payments from public, anon, authenticated;

alter table public.appointments
  add column deposit_cents         int check (deposit_cents is null or deposit_cents > 0),
  add column deposit_status        text check (deposit_status in ('pending', 'paid', 'expired', 'refund_pending', 'refunded', 'refund_failed')),
  add column deposit_paid_at       timestamptz,
  add column hold_until            timestamptz,
  add column stripe_session_id     text,
  add column stripe_payment_intent text;

alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('pending_payment', 'confirmed', 'change_pending', 'rejected', 'cancelled', 'done', 'no_show'));
-- El hueco que se está pagando también ocupa la agenda (mientras no caduque: _release_holds lo libera)
alter table public.appointments drop constraint sin_solapes;
alter table public.appointments add constraint sin_solapes exclude using gist (salon_id with =, tstzrange(starts_at, block_until, '[)') with &&)
  where (status in ('pending_payment', 'confirmed', 'change_pending', 'done', 'no_show'));

-- Devoluciones pendientes (la cita puede haberse borrado: se guarda todo lo necesario)
create table public.deposit_refunds (
  id               bigserial primary key,
  appointment_id   uuid,
  salon_id         uuid references public.salons(id) on delete set null,
  stripe_account   text not null,
  payment_intent   text not null,
  amount_cents     int not null,
  status           text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts         int not null default 0,
  last_error       text,
  stripe_refund_id text,
  created_at       timestamptz not null default now(),
  done_at          timestamptz
);
create unique index on public.deposit_refunds (payment_intent);
alter table public.deposit_refunds enable row level security;
revoke all on public.deposit_refunds from public, anon, authenticated;
revoke all on sequence public.deposit_refunds_id_seq from public, anon, authenticated;

-- ───────── Reglas ─────────
-- Importe de la señal: el % del total, redondeado al céntimo; por debajo de 0,50 € (mínimo de Stripe) no se pide.
-- COPIA en src/lib/precios.ts (senal).
create or replace function public._deposit_for(p_total int, p_pct int) returns int
language sql immutable set search_path = public as $$
  select case when coalesce(p_pct, 0) <= 0 then null
              when round(p_total * p_pct / 100.0)::int < 50 then null
              else round(p_total * p_pct / 100.0)::int end
$$;

-- % que pide de verdad el centro: solo si su cuenta de Stripe puede cobrar
create or replace function public._deposit_pct(p_salon uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when coalesce(sp.charges_enabled, false) then s.deposit_pct else 0 end
    from salons s left join salon_payments sp on sp.salon_id = s.id where s.id = p_salon
$$;
revoke execute on function public._deposit_pct(uuid) from public, anon, authenticated;

-- Las citas sin pagar que han caducado se anulan y dejan el hueco libre
create or replace function public._release_holds() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update appointments set status = 'cancelled', deposit_status = 'expired', updated_at = now()
   where status = 'pending_payment' and hold_until < now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public._release_holds() from public, anon, authenticated;

-- Antes de ocupar un hueco, se liberan los que han caducado (si no, la regla sin_solapes los vería ocupados)
create or replace function public._release_holds_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update appointments set status = 'cancelled', deposit_status = 'expired', updated_at = now()
   where salon_id = new.salon_id and status = 'pending_payment' and hold_until < now() and id <> new.id
     and tstzrange(starts_at, block_until, '[)') && tstzrange(new.starts_at, new.block_until, '[)');
  return new;
end $$;
revoke execute on function public._release_holds_trigger() from public, anon, authenticated;
create trigger appointments_release_holds before insert or update of starts_at, block_until on public.appointments
  for each row execute function public._release_holds_trigger();

-- ¿Está libre? Una cita sin pagar ocupa el hueco solo mientras no caduque
create or replace function public._slot_ok(p_salon uuid, p_start timestamp with time zone, p_minutes integer, p_exclude uuid, p_strict boolean)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  s salons;
  loc timestamp; loc_end timestamp;
begin
  select * into s from salons where id = p_salon;
  if not found then return false; end if;
  if exists (select 1 from appointments a
              where a.salon_id = p_salon
                and (a.status in ('confirmed', 'change_pending', 'done', 'no_show')
                     or (a.status = 'pending_payment' and a.hold_until > now()))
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
end $function$;

-- Reservar. p_deposit_ok: la app sabe pagar la señal (la 1.0 no: si el centro la pide, se le dice que actualice).
drop function public.book_appointment(uuid, uuid[], timestamp with time zone, text, jsonb, text);
create or replace function public.book_appointment(p_salon uuid, p_services uuid[], p_start timestamp with time zone,
  p_note text default null, p_products jsonb default '[]'::jsonb, p_code text default null, p_deposit_ok boolean default false)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  me uuid := auth.uid();
  p profiles; s salons; t record; cid uuid; aid uuid; q jsonb; pct int; dep int;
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
        and (status in ('confirmed', 'change_pending') or (status = 'pending_payment' and hold_until > now()))) >= 3 then
    raise exception 'Ya tienes 3 citas pendientes. Para más, llama al centro.';
  end if;
  if not _slot_ok(p_salon, p_start, t.minutes, null, true) then raise exception 'Ese hueco ya no está libre'; end if;

  perform 1 from promotions where salon_id = p_salon and kind = 'coupon' and code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) for update;
  q := _price(p_salon, p_services, p_products, (p_start at time zone s.timezone)::date, p_code, cid, null, false);
  if q->>'coupon_error' is not null then raise exception '%', q->>'coupon_error'; end if;

  pct := _deposit_pct(p_salon);
  dep := _deposit_for((q->>'total_cents')::int, pct);
  if dep is not null and not coalesce(p_deposit_ok, false) then
    raise exception 'Este centro pide una señal al reservar. Actualiza Glam Date para reservar desde la app.';
  end if;

  begin
    insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents, note, created_by,
                              status, deposit_cents, deposit_status, hold_until)
    values (p_salon, cid, p_start, p_start + make_interval(mins => t.minutes),
            p_start + make_interval(mins => t.minutes + s.buffer_minutes), t.minutes, (q->>'total_cents')::int,
            nullif(trim(p_note), ''), 'client',
            case when dep is null then 'confirmed' else 'pending_payment' end,
            dep, case when dep is null then null else 'pending' end,
            case when dep is null then null else now() + interval '35 minutes' end)
    returning id into aid;
  exception when exclusion_violation then
    raise exception 'Ese hueco ya no está libre';
  end;
  perform _set_services(aid, p_salon, p_services);
  perform _apply_price(aid, q);
  if dep is null then
    perform _notify(aid, 'salon', 'booked', 'Reserva nueva',
                    p.name || ' · ' || fmt_es(p_start, s.timezone) || ' · ' || _services_text(aid), false);
  end if;
  return aid;
end $function$;
revoke execute on function public.book_appointment(uuid, uuid[], timestamptz, text, jsonb, text, boolean) from public, anon;
grant execute on function public.book_appointment(uuid, uuid[], timestamptz, text, jsonb, text, boolean) to authenticated;

-- Cancelar: también una cita que aún no ha pagado (deja el hueco libre al momento)
create or replace function public.cancel_appointment(p_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare a appointments; s salons; c clients;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  a := _my_appt(p_id);
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  if a.status = 'pending_payment' then
    update appointments set status = 'cancelled', deposit_status = 'expired', updated_at = now() where id = a.id;
    return;
  end if;
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede cancelar'; end if;
  if a.status = 'confirmed' and a.starts_at < now() + make_interval(hours => s.cancel_hours) then
    raise exception 'Faltan menos de % h: para cancelarla, llama al centro', s.cancel_hours;
  end if;
  update appointments set status = 'cancelled', updated_at = now() where id = a.id;
  perform _notify(a.id, 'salon', 'cancelled',
                  case when a.status = 'change_pending' then 'No acepta el cambio y cancela' else 'Cita cancelada' end,
                  c.name || ' · ' || fmt_es(a.starts_at, s.timezone)
                  || case when a.deposit_status = 'paid' then ' · se le devuelve la señal' else '' end, false);
end $function$;

-- ───────── Devoluciones ─────────
-- Llama a la función «pagos» para que haga las devoluciones pendientes (misma configuración que los SMS, en Vault)
create or replace function public._call_pagos() returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare u text; k text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'bd_functions_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'bd_webhook_secret';
  if u is null or k is null then return; end if;
  perform net.http_post(url := regexp_replace(u, '/avisos$', '/pagos'), body := jsonb_build_object('action', 'devolver'),
                        headers := jsonb_build_object('Content-Type', 'application/json', 'x-bd-secret', k));
end $$;
revoke execute on function public._call_pagos() from public, anon, authenticated;

create or replace function public._queue_refund(a appointments) returns void
language plpgsql security definer set search_path = public as $$
declare acct text;
begin
  select stripe_account_id into acct from salon_payments where salon_id = a.salon_id;
  if acct is null or a.stripe_payment_intent is null then return; end if;
  insert into deposit_refunds (appointment_id, salon_id, stripe_account, payment_intent, amount_cents)
  values (a.id, a.salon_id, acct, a.stripe_payment_intent, a.deposit_cents)
  on conflict (payment_intent) do nothing;
  perform _call_pagos();
end $$;
revoke execute on function public._queue_refund(appointments) from public, anon, authenticated;

-- Señal pagada y cita anulada por la clienta (a tiempo) o por el centro: se devuelve. «No se presentó»: se la queda el centro.
create or replace function public._deposit_refund_on_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.deposit_status = 'paid' and new.status in ('cancelled', 'rejected') and old.status <> new.status then
    new.deposit_status := 'refund_pending';
  end if;
  return new;
end $$;
revoke execute on function public._deposit_refund_on_update() from public, anon, authenticated;
create trigger appointments_deposit_refund before update of status on public.appointments
  for each row execute function public._deposit_refund_on_update();

create or replace function public._deposit_refund_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.deposit_status = 'paid' then perform _queue_refund(old); end if;
    return old;
  end if;
  if new.deposit_status = 'refund_pending' and old.deposit_status is distinct from 'refund_pending' then
    perform _queue_refund(new);
  end if;
  return new;
end $$;
revoke execute on function public._deposit_refund_queue() from public, anon, authenticated;
-- Sin lista de columnas: el cambio de deposit_status lo hace a veces el disparador de antes, no el UPDATE
create trigger appointments_deposit_refund_queue after update on public.appointments
  for each row when (new.deposit_status = 'refund_pending' and old.deposit_status is distinct from 'refund_pending')
  execute function public._deposit_refund_queue();
create trigger appointments_deposit_refund_delete before delete on public.appointments
  for each row execute function public._deposit_refund_queue();

-- ───────── Lo que llama la función «pagos» (solo con la clave de servicio) ─────────
-- Stripe confirma el pago
create or replace function public._deposit_paid(p_appt uuid, p_session text, p_intent text, p_amount int) returns text
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients;
begin
  select * into a from appointments where id = p_appt for update;
  if not found then return 'no_existe'; end if;
  if a.deposit_status in ('paid', 'refund_pending', 'refunded', 'refund_failed') then
    -- Pagó dos veces (dos páginas de pago abiertas): el segundo pago se devuelve
    if p_intent is not null and p_intent is distinct from a.stripe_payment_intent then
      insert into deposit_refunds (appointment_id, salon_id, stripe_account, payment_intent, amount_cents)
      select a.id, a.salon_id, sp.stripe_account_id, p_intent, coalesce(p_amount, a.deposit_cents)
        from salon_payments sp where sp.salon_id = a.salon_id and sp.stripe_account_id is not null
      on conflict (payment_intent) do nothing;
      perform _call_pagos();
      return 'duplicado';
    end if;
    return 'ya';
  end if;
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  if a.status = 'pending_payment' then
    update appointments set status = 'confirmed', deposit_status = 'paid', deposit_paid_at = now(), hold_until = null,
           stripe_session_id = p_session, stripe_payment_intent = p_intent,
           deposit_cents = coalesce(p_amount, deposit_cents), updated_at = now()
     where id = a.id;
    perform _notify(a.id, 'salon', 'booked', 'Reserva nueva · señal pagada',
                    c.name || ' · ' || fmt_es(a.starts_at, s.timezone) || ' · ' || _services_text(a.id)
                    || ' · señal ' || to_char(coalesce(p_amount, a.deposit_cents) / 100.0, 'FM999990D00') || ' €', false);
    return 'confirmada';
  end if;
  -- Pagó tarde (la cita ya se había anulado): se le devuelve
  update appointments set deposit_status = 'paid', deposit_paid_at = now(), stripe_session_id = p_session,
         stripe_payment_intent = p_intent, deposit_cents = coalesce(p_amount, deposit_cents) where id = a.id;
  update appointments set deposit_status = 'refund_pending' where id = a.id;
  return 'devolver';
end $$;
revoke execute on function public._deposit_paid(uuid, text, text, int) from public, anon, authenticated;

-- La página de pago caducó sin pagar
-- (solo si es la última página que se abrió: si la clienta abrió otra, esa sigue valiendo)
create or replace function public._deposit_expired(p_appt uuid, p_session text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update appointments set status = 'cancelled', deposit_status = 'expired', updated_at = now()
   where id = p_appt and status = 'pending_payment' and stripe_session_id is not distinct from p_session;
end $$;
revoke execute on function public._deposit_expired(uuid, text) from public, anon, authenticated;

-- ───────── El centro ─────────
-- Estado del cobro con tarjeta (solo su admin)
create or replace function public.salon_payments_status(p_salon uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sp salon_payments; s salons;
begin
  if not is_salon_admin(p_salon) then raise exception 'Sin permiso'; end if;
  select * into s from salons where id = p_salon;
  select * into sp from salon_payments where salon_id = p_salon;
  return jsonb_build_object('connected', sp.stripe_account_id is not null, 'charges_enabled', coalesce(sp.charges_enabled, false),
                            'details_submitted', coalesce(sp.details_submitted, false), 'deposit_pct', s.deposit_pct);
end $$;
revoke execute on function public.salon_payments_status(uuid) from public, anon;
grant execute on function public.salon_payments_status(uuid) to authenticated;

-- Poner o quitar la señal (para ponerla hace falta poder cobrar)
create or replace function public.salon_set_deposit(p_salon uuid, p_pct int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_salon_admin(p_salon) then raise exception 'Sin permiso'; end if;
  if p_pct not in (0, 10, 20, 30, 50, 100) then raise exception 'Elige 10, 20, 30, 50 o 100 %%'; end if;
  if p_pct > 0 and not exists (select 1 from salon_payments where salon_id = p_salon and charges_enabled) then
    raise exception 'Primero conecta tu cuenta de Stripe para poder cobrar';
  end if;
  update salons set deposit_pct = p_pct where id = p_salon;
end $$;
revoke execute on function public.salon_set_deposit(uuid, int) from public, anon;
grant execute on function public.salon_set_deposit(uuid, int) to authenticated;

-- Cada 5 minutos: liberar huecos sin pagar y reintentar devoluciones
do $$ begin
  perform cron.schedule('bd-senales', '*/5 * * * *',
    $c$select public._release_holds(); select public._call_pagos() where exists (select 1 from public.deposit_refunds where status = 'pending' and attempts < 6)$c$);
exception when others then raise notice 'pg_cron no disponible (solo en pruebas locales)';
end $$;
