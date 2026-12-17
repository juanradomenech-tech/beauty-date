-- Glam Date · 18 · Suscripción de las peluquerías (versión 1.1)
-- Decidido por Juanra (17-12-2026): 14,99 €/mes con el pago de Apple dentro de la app; 3 meses gratis desde el alta;
-- si deja de pagar, la peluquería no admite reservas nuevas de clientas (sus citas se mantienen, no se borra nada).
-- El cobro no se aplica hasta que se encienda el interruptor billing_settings.enforced (cuando la 1.1 esté en la tienda).

create table public.salon_billing (
  salon_id                uuid primary key references public.salons(id) on delete cascade,
  free_until              timestamptz not null,          -- fin del periodo gratis (3 meses desde el alta)
  paid_until              timestamptz,                   -- hasta cuándo está pagada (lo pone el servidor con lo que dice Apple)
  product_id              text,
  original_transaction_id text unique,                   -- la suscripción de Apple (una por peluquería)
  environment             text check (environment is null or environment in ('Production', 'Sandbox')),
  auto_renew              boolean,
  updated_at              timestamptz not null default now()
);
alter table public.salon_billing enable row level security;
revoke all on public.salon_billing from anon, authenticated;
grant select on public.salon_billing to authenticated;
create policy "suscripción: la ve su peluquera y Glam Date" on public.salon_billing for select
  using (is_salon_admin(salon_id) or is_platform_admin());

-- Las que ya existen: 3 meses desde su alta
insert into public.salon_billing (salon_id, free_until)
select id, created_at + interval '3 months' from public.salons on conflict do nothing;

-- Las nuevas: 3 meses desde ahora
create or replace function public._salon_billing_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into salon_billing (salon_id, free_until) values (new.id, now() + interval '3 months') on conflict do nothing;
  return new;
end $$;
create trigger salons_billing after insert on public.salons for each row execute function public._salon_billing_new();

-- Interruptor general (una sola fila). Apagado: nadie se queda sin reservas por no pagar.
create table public.billing_settings (
  id       int primary key default 1 check (id = 1),
  enforced boolean not null default false
);
insert into public.billing_settings default values;
alter table public.billing_settings enable row level security;
revoke all on public.billing_settings from anon, authenticated;

-- ¿Puede la peluquería recibir reservas de clientas? (aprobada y, si el cobro está encendido, gratis o pagada)
create or replace function public.salon_takes_bookings(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select salon_is_active(s) and (
    not coalesce((select enforced from billing_settings where id = 1), false)
    or exists (select 1 from salon_billing b where b.salon_id = s and (b.free_until > now() or coalesce(b.paid_until > now(), false))))
$$;

create or replace function public._salon_open_for_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by = 'client' and not salon_is_active(new.salon_id) then
    raise exception 'Esta peluquería aún no admite reservas';
  end if;
  if new.created_by = 'client' and not salon_takes_bookings(new.salon_id) then
    raise exception 'Esta peluquería no admite reservas ahora mismo';
  end if;
  return new;
end $$;

-- Para la peluquera (y Juanra): estado de su suscripción
create or replace function public.salon_billing_status(p_salon uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b salon_billing; enf boolean;
begin
  if not (is_salon_admin(p_salon) or is_platform_admin()) then raise exception 'Sin permiso'; end if;
  select * into b from salon_billing where salon_id = p_salon;
  select enforced into enf from billing_settings where id = 1;
  return jsonb_build_object(
    'free_until', b.free_until, 'paid_until', b.paid_until, 'auto_renew', b.auto_renew, 'environment', b.environment,
    'enforced', coalesce(enf, false),
    'state', case when b.paid_until > now() then 'paid' when b.free_until > now() then 'free' else 'expired' end);
end $$;

-- Lo llama solo el servidor (función iap) con un pago ya comprobado con la firma de Apple
create or replace function public._iap_apply(p_salon uuid, p_user uuid, p_original text, p_product text,
                                              p_expires timestamptz, p_env text, p_auto boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b salon_billing;
begin
  if p_user is not null and not exists (select 1 from salon_admins where salon_id = p_salon and user_id = p_user) then
    raise exception 'Solo la peluquera puede activar la suscripción de su peluquería';
  end if;
  if exists (select 1 from salon_billing where original_transaction_id = p_original and salon_id <> p_salon) then
    raise exception 'Esa suscripción ya está en otra peluquería';
  end if;
  update salon_billing set original_transaction_id = p_original, product_id = p_product,
         -- nunca se acorta por una transacción antigua que llegue tarde, salvo que Apple diga que venció (p_auto null = reembolso)
         paid_until = case when p_auto is null then p_expires else greatest(coalesce(paid_until, p_expires), p_expires) end,
         environment = p_env, auto_renew = coalesce(p_auto, false), updated_at = now()
   where salon_id = p_salon returning * into b;
  if b.salon_id is null then raise exception 'Peluquería no encontrada'; end if;
  return jsonb_build_object('paid_until', b.paid_until);
end $$;

-- Juanra: en su lista, también la suscripción
drop function public.platform_salons();
create or replace function public.platform_salons()
returns table (id uuid, slug text, name text, kind text, town text, address text, phone text, status text, created_at timestamptz,
               owner_name text, owner_phone text, clients bigint, appointments bigint, free_until timestamptz, paid_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Sin permiso'; end if;
  return query
  select s.id, s.slug, s.name, s.kind, s.town, s.address, s.phone, s.status, s.created_at, p.name, p.phone,
         (select count(*) from clients c where c.salon_id = s.id), (select count(*) from appointments a where a.salon_id = s.id),
         b.free_until, b.paid_until
    from salons s left join profiles p on p.id = s.created_by left join salon_billing b on b.salon_id = s.id
   order by (s.status = 'pending') desc, s.created_at desc;
end $$;

revoke execute on function public._salon_billing_new(), public.salon_takes_bookings(uuid), public.salon_billing_status(uuid),
  public._iap_apply(uuid, uuid, text, text, timestamptz, text, boolean), public.platform_salons() from public, anon, authenticated;
grant execute on function public.salon_takes_bookings(uuid) to anon, authenticated;
grant execute on function public.salon_billing_status(uuid), public.platform_salons() to authenticated;
-- _iap_apply: solo el servidor (service_role)
grant execute on function public._iap_apply(uuid, uuid, text, text, timestamptz, text, boolean) to service_role;
