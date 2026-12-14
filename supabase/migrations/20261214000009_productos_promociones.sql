-- Beauty Date · catálogo de productos y promociones
-- · Productos: los vende la peluquería; la clienta los añade a su cita y los paga allí (sin pagos en la app).
-- · Promociones: descuento directo (% o €), pack (varios servicios o productos por un precio) y cupón con código.
-- · El precio final siempre se calcula aquí (_price); la app usa una copia del mismo cálculo (src/lib/precios.ts)
--   solo para enseñar una estimación mientras la clienta elige.
--
-- Reglas del cálculo (iguales en src/lib/precios.ts):
--   1. Packs válidos para el día de la cita, de más a menos ahorro (empate: el más antiguo). Un pack se aplica
--      si están todos sus elementos y sale más barato; puede repetirse si hay unidades de sobra.
--   2. A cada unidad que no esté en un pack, el mejor descuento directo que le toque (no se suman entre sí).
--   3. El cupón va al final, sobre lo que quede de las unidades a las que se aplica (nunca sobre las de un pack).
--   Porcentajes redondeados al céntimo: (precio × % + 50) / 100, en enteros.

-- ───────────────────────── tablas ─────────────────────────

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  salon_id    uuid not null references public.salons(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  brand       text check (brand is null or char_length(brand) <= 40),
  category    text not null check (char_length(category) between 1 and 30),
  description text check (description is null or char_length(description) <= 200),
  price_cents int  not null check (price_cents between 0 and 100000),
  in_stock    boolean not null default true,       -- «Agotado» si es false: no se puede añadir
  visible     boolean not null default true,
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);
create index on public.products (salon_id, position);

create table public.promotions (
  id               uuid primary key default gen_random_uuid(),
  salon_id         uuid not null references public.salons(id) on delete cascade,
  kind             text not null check (kind in ('discount', 'pack', 'coupon')),
  name             text not null check (char_length(name) between 1 and 60),
  description      text check (description is null or char_length(description) <= 140),
  code             text check (code is null or code ~ '^[A-Z0-9-]{3,20}$'),
  percent          int  check (percent is null or percent between 1 and 100),
  amount_cents     int  check (amount_cents is null or amount_cents between 1 and 100000),
  pack_price_cents int  check (pack_price_cents is null or pack_price_cents between 0 and 100000),
  starts_on        date,                            -- día de la cita desde el que vale (incluido)
  ends_on          date,                            -- y hasta el que vale (incluido)
  max_uses         int  check (max_uses is null or max_uses between 1 and 100000),
  once_per_client  boolean not null default true,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  check (starts_on is null or ends_on is null or starts_on <= ends_on),
  check ((kind = 'coupon') = (code is not null)),
  check (case when kind = 'pack' then pack_price_cents is not null and percent is null and amount_cents is null
              else pack_price_cents is null and num_nonnulls(percent, amount_cents) = 1 end),
  unique (salon_id, code)
);
create index on public.promotions (salon_id, kind);

-- A qué se aplica: un pack lleva 2 o más elementos; un descuento o un cupón sin elementos vale para todo
create table public.promotion_items (
  id           bigint generated always as identity primary key,
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  service_id   uuid references public.services(id) on delete cascade,
  product_id   uuid references public.products(id) on delete cascade,
  check (num_nonnulls(service_id, product_id) = 1),
  unique (promotion_id, service_id),
  unique (promotion_id, product_id)
);
create index on public.promotion_items (promotion_id);

-- Productos de cada cita, copiados al reservar
create table public.appointment_products (
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  position       int  not null,
  product_id     uuid references public.products(id) on delete set null,
  name           text not null,
  price_cents    int  not null,
  qty            int  not null check (qty between 1 and 10),
  primary key (appointment_id, position)
);

-- Descuentos aplicados a cada cita (lo que ven la clienta y la peluquera)
create table public.appointment_discounts (
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  position       int  not null,
  promotion_id   uuid references public.promotions(id) on delete set null,
  kind           text not null check (kind in ('discount', 'pack', 'coupon')),
  label          text not null,
  cents          int  not null check (cents >= 0),
  primary key (appointment_id, position)
);

-- price_cents pasa a ser lo que se paga (con descuentos); subtotal_cents, el precio sin ellos
alter table public.appointments
  add column subtotal_cents int not null default 0 check (subtotal_cents >= 0),
  add column discount_cents int not null default 0 check (discount_cents >= 0),
  add column coupon_id      uuid references public.promotions(id) on delete set null,
  add column coupon_code    text;
update public.appointments set subtotal_cents = price_cents;
create index on public.appointments (coupon_id) where coupon_id is not null;

-- ───────────────────────── cálculo del precio ─────────────────────────

create or replace function public._price(p_salon uuid, p_services uuid[], p_products jsonb, p_day date,
                                         p_code text, p_client uuid, p_exclude uuid, p_admin boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u_kind text[] := '{}'; u_id uuid[] := '{}'; u_price int[] := '{}'; u_state int[] := '{}'; u_disc int[] := '{}';
  l_promo uuid[] := '{}'; l_label text[] := '{}'; l_cents int[] := '{}'; l_kind text[] := '{}';
  prods jsonb := '[]'; r record; it record; cp promotions;
  n int; i int; j int; k int; idx int; picked int[]; ok boolean; sav int; v int; base int; sub int; dsum int;
  ccode text; cerr text; cid uuid;
begin
  -- Servicios (ya comprobados con _totals), en el orden elegido
  for r in select s.id, s.price_cents from unnest(p_services) with ordinality x(id, ord) join services s on s.id = x.id and s.salon_id = p_salon order by x.ord loop
    u_kind := u_kind || 's'::text; u_id := u_id || r.id; u_price := u_price || r.price_cents; u_state := u_state || 0; u_disc := u_disc || 0;
  end loop;

  -- Productos: [{"id": …, "qty": …}]
  p_products := coalesce(p_products, '[]'::jsonb);
  if jsonb_typeof(p_products) <> 'array' then raise exception 'Productos no válidos'; end if;
  if jsonb_array_length(p_products) > 10 then raise exception 'Como máximo 10 productos distintos por cita'; end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(p_products) x) <> jsonb_array_length(p_products) then
    raise exception 'Producto repetido';
  end if;
  for r in select p.id, p.name, p.price_cents, (x->>'qty')::int as qty
             from jsonb_array_elements(p_products) with ordinality t(x, ord)
             left join products p on p.id = (x->>'id')::uuid and p.salon_id = p_salon and ((p.visible and p.in_stock) or p_admin)
            order by t.ord loop
    if r.id is null then raise exception 'Algún producto ya no está disponible'; end if;
    if r.qty is null or r.qty not between 1 and 10 then raise exception 'De cada producto, entre 1 y 10 unidades'; end if;
    prods := prods || jsonb_build_object('product_id', r.id, 'name', r.name, 'price_cents', r.price_cents, 'qty', r.qty);
    for k in 1..r.qty loop
      u_kind := u_kind || 'p'::text; u_id := u_id || r.id; u_price := u_price || r.price_cents; u_state := u_state || 0; u_disc := u_disc || 0;
    end loop;
  end loop;
  n := coalesce(array_length(u_id, 1), 0);

  -- 1 · Packs (de más a menos ahorro)
  for r in
    select p.id, p.name, p.pack_price_cents
      from promotions p
      cross join lateral (
        select count(*) as cnt, case when bool_and(up.price is not null) then sum(up.price) end as total
          from promotion_items pi
          left join lateral (select u_price[g] as price from generate_subscripts(u_id, 1) g
                              where u_id[g] = coalesce(pi.service_id, pi.product_id)
                                and u_kind[g] = case when pi.service_id is null then 'p' else 's' end
                              order by g limit 1) up on true
         where pi.promotion_id = p.id) sv
     where p.salon_id = p_salon and p.kind = 'pack' and p.active
       and (p.starts_on is null or p.starts_on <= p_day) and (p.ends_on is null or p_day <= p.ends_on)
       and sv.cnt >= 2 and sv.total is not null and sv.total > p.pack_price_cents
     order by sv.total - p.pack_price_cents desc, p.created_at, p.id
  loop
    loop
      picked := '{}'; ok := true;
      for it in select coalesce(pi.service_id, pi.product_id) as iid, case when pi.service_id is null then 'p' else 's' end as ik
                  from promotion_items pi where pi.promotion_id = r.id order by pi.id loop
        j := null;
        for i in 1..n loop
          if u_state[i] = 0 and u_id[i] = it.iid and u_kind[i] = it.ik and not (i = any(picked)) then j := i; exit; end if;
        end loop;
        if j is null then ok := false; exit; end if;
        picked := picked || j;
      end loop;
      exit when not ok;
      sav := (select sum(u_price[x]) from unnest(picked) x) - r.pack_price_cents;
      exit when sav <= 0;
      foreach j in array picked loop u_state[j] := 1; end loop;
      idx := array_position(l_promo, r.id);
      if idx is null then
        l_promo := l_promo || r.id; l_label := l_label || r.name; l_cents := l_cents || sav; l_kind := l_kind || 'pack'::text;
      else
        l_cents[idx] := l_cents[idx] + sav;
      end if;
    end loop;
  end loop;

  -- 2 · Descuentos directos: el mejor para cada unidad fuera de un pack
  for i in 1..n loop
    continue when u_state[i] <> 0;
    select p.id, p.name,
           case when p.percent is not null then (u_price[i] * p.percent + 50) / 100 else least(p.amount_cents, u_price[i]) end as val
      into r
      from promotions p
     where p.salon_id = p_salon and p.kind = 'discount' and p.active
       and (p.starts_on is null or p.starts_on <= p_day) and (p.ends_on is null or p_day <= p.ends_on)
       and (not exists (select 1 from promotion_items pi where pi.promotion_id = p.id)
            or exists (select 1 from promotion_items pi where pi.promotion_id = p.id
                        and case when u_kind[i] = 's' then pi.service_id = u_id[i] else pi.product_id = u_id[i] end))
     order by 3 desc, p.created_at, p.id
     limit 1;
    if found and r.val > 0 then
      u_disc[i] := r.val;
      idx := array_position(l_promo, r.id);
      if idx is null then
        l_promo := l_promo || r.id; l_label := l_label || r.name; l_cents := l_cents || r.val; l_kind := l_kind || 'discount'::text;
      else
        l_cents[idx] := l_cents[idx] + r.val;
      end if;
    end if;
  end loop;

  -- 3 · Cupón
  ccode := nullif(upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')), '');
  if ccode is not null then
    select * into cp from promotions where salon_id = p_salon and kind = 'coupon' and code = ccode;
    if not found or not cp.active then
      cerr := 'Ese cupón no existe o ya no está activo';
    elsif (cp.starts_on is not null and p_day < cp.starts_on) or (cp.ends_on is not null and p_day > cp.ends_on) then
      cerr := 'Ese cupón no vale para el día de tu cita';
    elsif cp.max_uses is not null and (select count(*) from appointments a where a.coupon_id = cp.id
             and a.status in ('confirmed', 'change_pending', 'done', 'no_show') and a.id is distinct from p_exclude) >= cp.max_uses then
      cerr := 'Ese cupón ya se ha agotado';
    elsif cp.once_per_client and p_client is not null and exists (select 1 from appointments a where a.coupon_id = cp.id
             and a.client_id = p_client and a.status in ('confirmed', 'change_pending', 'done', 'no_show') and a.id is distinct from p_exclude) then
      cerr := 'Ya has usado ese cupón';
    else
      base := 0;
      for i in 1..n loop
        if u_state[i] = 0 and (not exists (select 1 from promotion_items pi where pi.promotion_id = cp.id)
              or exists (select 1 from promotion_items pi where pi.promotion_id = cp.id
                          and case when u_kind[i] = 's' then pi.service_id = u_id[i] else pi.product_id = u_id[i] end)) then
          base := base + u_price[i] - u_disc[i];
        end if;
      end loop;
      if base <= 0 then
        cerr := 'El cupón no se aplica a lo que has elegido';
      else
        v := case when cp.percent is not null then (base * cp.percent + 50) / 100 else least(cp.amount_cents, base) end;
        l_promo := l_promo || cp.id; l_label := l_label || ('Cupón ' || ccode); l_cents := l_cents || v; l_kind := l_kind || 'coupon'::text;
        cid := cp.id;
      end if;
    end if;
  end if;

  sub := coalesce((select sum(x) from unnest(u_price) x), 0);
  dsum := coalesce((select sum(x) from unnest(l_cents) x), 0);
  return jsonb_build_object(
    'subtotal_cents', sub, 'discount_cents', dsum, 'total_cents', greatest(sub - dsum, 0),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('promotion_id', l_promo[g], 'label', l_label[g], 'cents', l_cents[g], 'kind', l_kind[g]) order by g)
                         from generate_subscripts(l_promo, 1) g), '[]'::jsonb),
    'products', prods,
    'coupon_id', cid, 'coupon_code', case when cid is not null then ccode end, 'coupon_error', cerr);
end $$;

-- Guarda en la cita los productos, los descuentos y el total calculados por _price
create or replace function public._apply_price(p_appt uuid, q jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from appointment_products where appointment_id = p_appt;
  insert into appointment_products (appointment_id, position, product_id, name, price_cents, qty)
  select p_appt, t.ord, (t.x->>'product_id')::uuid, t.x->>'name', (t.x->>'price_cents')::int, (t.x->>'qty')::int
    from jsonb_array_elements(q->'products') with ordinality t(x, ord);
  delete from appointment_discounts where appointment_id = p_appt;
  insert into appointment_discounts (appointment_id, position, promotion_id, kind, label, cents)
  select p_appt, t.ord, (t.x->>'promotion_id')::uuid, t.x->>'kind', t.x->>'label', (t.x->>'cents')::int
    from jsonb_array_elements(q->'lines') with ordinality t(x, ord);
  update appointments set subtotal_cents = (q->>'subtotal_cents')::int, discount_cents = (q->>'discount_cents')::int,
         price_cents = (q->>'total_cents')::int, coupon_id = (q->>'coupon_id')::uuid, coupon_code = q->>'coupon_code'
   where id = p_appt;
end $$;

create or replace function public._appt_products(p_appt uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', product_id, 'qty', qty) order by position), '[]'::jsonb)
    from appointment_products where appointment_id = p_appt and product_id is not null
$$;

-- Texto de la cita para los avisos: servicios y productos
create or replace function public._services_text(p_appt uuid) returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(' + ',
    nullif((select coalesce(string_agg(name, ', ' order by position), '') from appointment_services where appointment_id = p_appt), ''),
    nullif((select coalesce(string_agg(name || case when qty > 1 then ' ×' || qty else '' end, ', ' order by position), '')
              from appointment_products where appointment_id = p_appt), ''))
$$;

-- La clienta ve el precio antes de confirmar (con su cupón, si lo tiene)
create or replace function public.quote_appointment(p_salon uuid, p_services uuid[], p_products jsonb, p_start timestamptz,
                                                    p_code text default null, p_exclude uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s salons; cid uuid;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  select * into s from salons where id = p_salon;
  if not found then raise exception 'Peluquería no encontrada'; end if;
  perform _totals(p_salon, p_services, false);
  select id into cid from clients where salon_id = p_salon and user_id = auth.uid();
  if p_exclude is not null and not exists (select 1 from appointments where id = p_exclude and client_id = cid) then
    raise exception 'Cita no encontrada';
  end if;
  return _price(p_salon, p_services, p_products, (p_start at time zone s.timezone)::date, p_code, cid, p_exclude, false);
end $$;

-- ───────────────────────── reservas con productos y descuentos ─────────────────────────

drop function public.book_appointment(uuid, uuid[], timestamptz, text);
create function public.book_appointment(p_salon uuid, p_services uuid[], p_start timestamptz, p_note text default null,
                                        p_products jsonb default '[]', p_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p profiles; s salons; t record; cid uuid; aid uuid; q jsonb;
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

  -- El cupón se bloquea mientras se reserva: dos clientas no pueden gastar a la vez el último uso
  perform 1 from promotions where salon_id = p_salon and kind = 'coupon' and code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) for update;
  q := _price(p_salon, p_services, p_products, (p_start at time zone s.timezone)::date, p_code, cid, null, false);
  if q->>'coupon_error' is not null then raise exception '%', q->>'coupon_error'; end if;

  begin
    insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents, note, created_by)
    values (p_salon, cid, p_start, p_start + make_interval(mins => t.minutes),
            p_start + make_interval(mins => t.minutes + s.buffer_minutes), t.minutes, (q->>'total_cents')::int,
            nullif(trim(p_note), ''), 'client')
    returning id into aid;
  exception when exclusion_violation then
    raise exception 'Ese hueco ya no está libre';
  end;
  perform _set_services(aid, p_salon, p_services);
  perform _apply_price(aid, q);
  perform _notify(aid, 'salon', 'booked', 'Reserva nueva',
                  p.name || ' · ' || fmt_es(p_start, s.timezone) || ' · ' || _services_text(aid), false);
  return aid;
end $$;

-- p_products / p_code sin dar (null): se mantienen los de la cita. Un cupón que ya tenía y deja de valer se quita;
-- uno escrito ahora que no vale da error.
drop function public.reschedule_appointment(uuid, uuid[], timestamptz, text);
create function public.reschedule_appointment(p_id uuid, p_services uuid[], p_start timestamptz, p_note text default null,
                                              p_products jsonb default null, p_code text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; t record; c clients; q jsonb; day date;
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
  day := (p_start at time zone s.timezone)::date;
  perform 1 from promotions where salon_id = a.salon_id and kind = 'coupon'
     and code = upper(regexp_replace(coalesce(p_code, a.coupon_code, ''), '\s', '', 'g')) for update;
  q := _price(a.salon_id, p_services, coalesce(p_products, _appt_products(a.id)), day, coalesce(p_code, a.coupon_code), c.id, a.id, false);
  if q->>'coupon_error' is not null then
    if p_code is not null and nullif(trim(p_code), '') is not null then raise exception '%', q->>'coupon_error'; end if;
    q := _price(a.salon_id, p_services, coalesce(p_products, _appt_products(a.id)), day, null, c.id, a.id, false);
  end if;
  begin
    update appointments set starts_at = p_start, ends_at = p_start + make_interval(mins => t.minutes),
           block_until = p_start + make_interval(mins => t.minutes + s.buffer_minutes), minutes = t.minutes,
           status = 'confirmed', changed_by_salon = false, prev_starts_at = null,
           note = nullif(trim(p_note), ''), reminded_at = null, updated_at = now()
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'Ese hueco ya no está libre';
  end;
  perform _set_services(a.id, a.salon_id, p_services);
  perform _apply_price(a.id, q);
  perform _notify(a.id, 'salon', 'rescheduled', 'Cita cambiada por la clienta',
                  c.name || ' · antes ' || fmt_es(a.starts_at, s.timezone) || ' · ahora ' || fmt_es(p_start, s.timezone), false);
end $$;

-- La peluquera cambia día, hora, servicios o productos. El cupón de la clienta se mantiene si sigue valiendo.
drop function public.salon_change(uuid, timestamptz, uuid[]);
create function public.salon_change(p_id uuid, p_start timestamptz, p_services uuid[] default null, p_products jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients; t record; svc uuid[]; antes text; q jsonb; prods jsonb; day date;
begin
  a := _admin_appt(p_id);
  if a.status not in ('confirmed', 'change_pending') then raise exception 'Esta cita ya no se puede cambiar'; end if;
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  svc := coalesce(p_services, (select array_agg(service_id order by position) from appointment_services where appointment_id = a.id and service_id is not null));
  select * into t from _totals(a.salon_id, svc, true);
  if not _slot_ok(a.salon_id, p_start, t.minutes, a.id, false) then raise exception 'Ese hueco está ocupado'; end if;
  day := (p_start at time zone s.timezone)::date;
  prods := coalesce(p_products, _appt_products(a.id));
  q := _price(a.salon_id, svc, prods, day, a.coupon_code, c.id, a.id, true);
  if q->>'coupon_error' is not null then q := _price(a.salon_id, svc, prods, day, null, c.id, a.id, true); end if;
  antes := fmt_es(coalesce(a.prev_starts_at, a.starts_at), s.timezone);
  begin
    update appointments set starts_at = p_start, ends_at = p_start + make_interval(mins => t.minutes),
           block_until = p_start + make_interval(mins => t.minutes + s.buffer_minutes), minutes = t.minutes,
           changed_by_salon = true,
           prev_starts_at = coalesce(a.prev_starts_at, a.starts_at),
           status = case when c.user_id is null then 'confirmed' else 'change_pending' end,
           reminded_at = null, updated_at = now()
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'Ese hueco está ocupado';
  end;
  perform _set_services(a.id, a.salon_id, svc);
  perform _apply_price(a.id, q);
  perform _notify(a.id, 'client', 'changed', s.name || ' ha cambiado tu cita',
                  'Antes: ' || antes || '. Ahora: ' || fmt_es(p_start, s.timezone) || ' (' || _services_text(a.id) || ').', true);
end $$;

drop function public.salon_create(uuid, uuid, text, text, uuid[], timestamptz, text);
create function public.salon_create(p_salon uuid, p_client uuid, p_name text, p_phone text,
                                    p_services uuid[], p_start timestamptz, p_note text default null, p_products jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare s salons; t record; cid uuid; aid uuid; ph text; c clients; q jsonb;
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
  q := _price(p_salon, p_services, p_products, (p_start at time zone s.timezone)::date, null, cid, null, true);
  begin
    insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents, note, created_by)
    values (p_salon, cid, p_start, p_start + make_interval(mins => t.minutes),
            p_start + make_interval(mins => t.minutes + s.buffer_minutes), t.minutes, (q->>'total_cents')::int, nullif(trim(p_note), ''), 'salon')
    returning id into aid;
  exception when exclusion_violation then
    raise exception 'Ese hueco está ocupado';
  end;
  perform _set_services(aid, p_salon, p_services);
  perform _apply_price(aid, q);
  select * into c from clients where id = cid;
  if c.user_id is not null then
    perform _notify(aid, 'client', 'booked_by_salon', s.name || ' te ha reservado una cita',
                    fmt_es(p_start, s.timezone) || ' · ' || _services_text(aid) || '.', false);
  end if;
  return aid;
end $$;

-- ───────────────────────── la peluquera guarda una promoción ─────────────────────────
-- p: {id?, salon_id, kind, name, description, code, percent, amount_cents, pack_price_cents, starts_on, ends_on,
--     max_uses, once_per_client, active, items: [{service_id}|{product_id}]}
create or replace function public.salon_save_promotion(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := (p->>'salon_id')::uuid; pid uuid := nullif(p->>'id', '')::uuid; k text := p->>'kind';
  items jsonb := coalesce(p->'items', '[]'::jsonb); ncode text; nitems int;
begin
  if sid is null or not is_salon_admin(sid) then raise exception 'Sin permiso'; end if;
  if pid is not null and not exists (select 1 from promotions where id = pid and salon_id = sid) then raise exception 'Promoción no encontrada'; end if;
  if k not in ('discount', 'pack', 'coupon') then raise exception 'Tipo de promoción no válido'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Escribe el nombre de la promoción'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 40 then raise exception 'Elementos no válidos'; end if;
  nitems := jsonb_array_length(items);
  if exists (select 1 from jsonb_array_elements(items) x
              where num_nonnulls(nullif(x->>'service_id', ''), nullif(x->>'product_id', '')) <> 1
                 or (nullif(x->>'service_id', '') is not null and not exists (select 1 from services where id = (x->>'service_id')::uuid and salon_id = sid))
                 or (nullif(x->>'product_id', '') is not null and not exists (select 1 from products where id = (x->>'product_id')::uuid and salon_id = sid))) then
    raise exception 'Algún servicio o producto ya no existe';
  end if;
  if k = 'pack' then
    if nitems < 2 then raise exception 'Un pack lleva al menos 2 servicios o productos'; end if;
    if (p->>'pack_price_cents') is null then raise exception 'Escribe el precio del pack'; end if;
  elsif num_nonnulls(p->>'percent', p->>'amount_cents') <> 1 then
    raise exception 'Elige un descuento en %% o en euros';
  end if;
  if k = 'coupon' then
    ncode := upper(regexp_replace(coalesce(p->>'code', ''), '\s', '', 'g'));
    if ncode !~ '^[A-Z0-9-]{3,20}$' then raise exception 'El código lleva de 3 a 20 letras (sin acentos ni ñ), números o guiones'; end if;
  end if;
  if (p->>'starts_on') is not null and (p->>'ends_on') is not null and (p->>'starts_on')::date > (p->>'ends_on')::date then
    raise exception 'La fecha de fin es anterior a la de inicio';
  end if;

  begin
    insert into promotions (id, salon_id, kind, name, description, code, percent, amount_cents, pack_price_cents,
                            starts_on, ends_on, max_uses, once_per_client, active)
    values (coalesce(pid, gen_random_uuid()), sid, k, trim(p->>'name'), nullif(trim(coalesce(p->>'description', '')), ''),
            case when k = 'coupon' then ncode end,
            case when k = 'pack' then null else (p->>'percent')::int end,
            case when k = 'pack' then null else (p->>'amount_cents')::int end,
            case when k = 'pack' then (p->>'pack_price_cents')::int end,
            (p->>'starts_on')::date, (p->>'ends_on')::date,
            case when k = 'coupon' then (p->>'max_uses')::int end,
            case when k = 'coupon' then coalesce((p->>'once_per_client')::boolean, true) else true end,
            coalesce((p->>'active')::boolean, true))
    on conflict (id) do update set
      kind = excluded.kind, name = excluded.name, description = excluded.description, code = excluded.code,
      percent = excluded.percent, amount_cents = excluded.amount_cents, pack_price_cents = excluded.pack_price_cents,
      starts_on = excluded.starts_on, ends_on = excluded.ends_on, max_uses = excluded.max_uses,
      once_per_client = excluded.once_per_client, active = excluded.active
    returning id into pid;
  exception when unique_violation then
    raise exception 'Ya hay un cupón con el código %', ncode;
  end;
  delete from promotion_items where promotion_id = pid;
  insert into promotion_items (promotion_id, service_id, product_id)
  select distinct pid, nullif(x->>'service_id', '')::uuid, nullif(x->>'product_id', '')::uuid from jsonb_array_elements(items) x;
  return pid;
end $$;

-- ───────────────────────── seguridad ─────────────────────────

alter table public.products              enable row level security;
alter table public.promotions            enable row level security;
alter table public.promotion_items       enable row level security;
alter table public.appointment_products  enable row level security;
alter table public.appointment_discounts enable row level security;

revoke all on public.products, public.promotions, public.promotion_items, public.appointment_products, public.appointment_discounts from anon, authenticated;
revoke all on sequence public.promotion_items_id_seq from anon, authenticated;

grant select, insert, update, delete on public.products to authenticated;
create policy "productos: visibles, y todos para la admin" on public.products for select using (visible or is_salon_admin(salon_id));
create policy "productos: la admin crea"  on public.products for insert with check (is_salon_admin(salon_id));
create policy "productos: la admin edita" on public.products for update using (is_salon_admin(salon_id)) with check (is_salon_admin(salon_id));
create policy "productos: la admin borra" on public.products for delete using (is_salon_admin(salon_id));

-- Las clientas ven descuentos y packs activos; los cupones (sus códigos) solo la peluquera
grant select, delete on public.promotions to authenticated;
create policy "promociones: las públicas, y todas para la admin" on public.promotions for select
  using ((kind <> 'coupon' and active) or is_salon_admin(salon_id));
create policy "promociones: la admin borra" on public.promotions for delete using (is_salon_admin(salon_id));

grant select on public.promotion_items to authenticated;
create policy "elementos de promoción: si veo la promoción" on public.promotion_items for select
  using (exists (select 1 from promotions p where p.id = promotion_id));

grant select on public.appointment_products, public.appointment_discounts to authenticated;
create policy "productos de la cita: si veo la cita" on public.appointment_products for select
  using (exists (select 1 from appointments a where a.id = appointment_id));
create policy "descuentos de la cita: si veo la cita" on public.appointment_discounts for select
  using (exists (select 1 from appointments a where a.id = appointment_id));

revoke execute on function public._price(uuid, uuid[], jsonb, date, text, uuid, uuid, boolean), public._apply_price(uuid, jsonb),
  public._appt_products(uuid), public._services_text(uuid),
  public.quote_appointment(uuid, uuid[], jsonb, timestamptz, text, uuid),
  public.book_appointment(uuid, uuid[], timestamptz, text, jsonb, text),
  public.reschedule_appointment(uuid, uuid[], timestamptz, text, jsonb, text),
  public.salon_change(uuid, timestamptz, uuid[], jsonb),
  public.salon_create(uuid, uuid, text, text, uuid[], timestamptz, text, jsonb),
  public.salon_save_promotion(jsonb)
  from public, anon, authenticated;
grant execute on function public.quote_appointment(uuid, uuid[], jsonb, timestamptz, text, uuid),
  public.book_appointment(uuid, uuid[], timestamptz, text, jsonb, text),
  public.reschedule_appointment(uuid, uuid[], timestamptz, text, jsonb, text),
  public.salon_change(uuid, timestamptz, uuid[], jsonb),
  public.salon_create(uuid, uuid, text, text, uuid[], timestamptz, text, jsonb),
  public.salon_save_promotion(jsonb)
  to authenticated;
