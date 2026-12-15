-- Beauty Date · «Destacado»: una tarjeta de Inicio sin descuento (p. ej. «Peinados de fiesta»), con el mismo trato que las promociones
-- (fechas, pausar, borrar, orden en el carrusel). Todas las promociones pueden llevar foto y antetítulo.
-- El destacado que estaba en Ajustes (salons.banner_*) pasa a ser una promoción «highlight».

alter table public.promotions
  add column eyebrow   text check (eyebrow is null or char_length(eyebrow) <= 40),
  add column image_url text check (image_url is null or (char_length(image_url) <= 500 and image_url ~ '^https://'));

-- Tipos y reglas de importes: se rehacen con el nuevo tipo
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.promotions'::regclass and contype = 'c'
            and (pg_get_constraintdef(oid) like '%kind = ANY%' or pg_get_constraintdef(oid) like '%pack_price_cents IS NOT NULL%') loop
    execute format('alter table public.promotions drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.promotions
  add constraint promotions_kind_check check (kind in ('discount', 'pack', 'coupon', 'highlight')),
  add constraint promotions_importes_check check (case
    when kind = 'pack' then pack_price_cents is not null and percent is null and amount_cents is null
    when kind = 'highlight' then pack_price_cents is null and percent is null and amount_cents is null
    else pack_price_cents is null and num_nonnulls(percent, amount_cents) = 1 end);

create or replace function public.salon_save_promotion(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := (p->>'salon_id')::uuid; pid uuid := nullif(p->>'id', '')::uuid; k text := p->>'kind';
  items jsonb := coalesce(p->'items', '[]'::jsonb); ncode text; nitems int; img text := nullif(trim(coalesce(p->>'image_url', '')), '');
begin
  if sid is null or not is_salon_admin(sid) then raise exception 'Sin permiso'; end if;
  if pid is not null and not exists (select 1 from promotions where id = pid and salon_id = sid) then raise exception 'Promoción no encontrada'; end if;
  if k not in ('discount', 'pack', 'coupon', 'highlight') then raise exception 'Tipo de promoción no válido'; end if;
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
  elsif k <> 'highlight' and num_nonnulls(p->>'percent', p->>'amount_cents') <> 1 then
    raise exception 'Elige un descuento en %% o en euros';
  end if;
  if k = 'coupon' then
    ncode := upper(regexp_replace(coalesce(p->>'code', ''), '\s', '', 'g'));
    if ncode !~ '^[A-Z0-9-]{3,20}$' then raise exception 'El código lleva de 3 a 20 letras (sin acentos ni ñ), números o guiones'; end if;
  end if;
  if (p->>'starts_on') is not null and (p->>'ends_on') is not null and (p->>'starts_on')::date > (p->>'ends_on')::date then
    raise exception 'La fecha de fin es anterior a la de inicio';
  end if;
  if img is not null and img !~ '^https://' then raise exception 'Foto no válida'; end if;

  begin
    insert into promotions (id, salon_id, kind, name, description, code, percent, amount_cents, pack_price_cents,
                            starts_on, ends_on, max_uses, once_per_client, active, eyebrow, image_url)
    values (coalesce(pid, gen_random_uuid()), sid, k, trim(p->>'name'), nullif(trim(coalesce(p->>'description', '')), ''),
            case when k = 'coupon' then ncode end,
            case when k in ('discount', 'coupon') then (p->>'percent')::int end,
            case when k in ('discount', 'coupon') then (p->>'amount_cents')::int end,
            case when k = 'pack' then (p->>'pack_price_cents')::int end,
            (p->>'starts_on')::date, (p->>'ends_on')::date,
            case when k = 'coupon' then (p->>'max_uses')::int end,
            case when k = 'coupon' then coalesce((p->>'once_per_client')::boolean, true) else true end,
            coalesce((p->>'active')::boolean, true),
            case when k <> 'coupon' then nullif(trim(coalesce(p->>'eyebrow', '')), '') end,
            case when k <> 'coupon' then img end)
    on conflict (id) do update set
      kind = excluded.kind, name = excluded.name, description = excluded.description, code = excluded.code,
      percent = excluded.percent, amount_cents = excluded.amount_cents, pack_price_cents = excluded.pack_price_cents,
      starts_on = excluded.starts_on, ends_on = excluded.ends_on, max_uses = excluded.max_uses,
      once_per_client = excluded.once_per_client, active = excluded.active, eyebrow = excluded.eyebrow, image_url = excluded.image_url
    returning id into pid;
  exception when unique_violation then
    raise exception 'Ya hay un cupón con el código %', ncode;
  end;
  delete from promotion_items where promotion_id = pid;
  insert into promotion_items (promotion_id, service_id, product_id)
  select distinct pid, nullif(x->>'service_id', '')::uuid, nullif(x->>'product_id', '')::uuid from jsonb_array_elements(items) x;
  return pid;
end $$;
revoke execute on function public.salon_save_promotion(jsonb) from public, anon;
grant execute on function public.salon_save_promotion(jsonb) to authenticated;

-- El destacado de Ajustes pasa a Promociones (con los servicios de «Peinado» si los hay) y se vacía en Ajustes
with nuevo as (
  insert into promotions (salon_id, kind, name, eyebrow, description)
  select id, 'highlight', banner_title, banner_eyebrow, banner_text from salons where banner_title is not null
  returning id, salon_id
)
insert into promotion_items (promotion_id, service_id)
select n.id, s.id from nuevo n join services s on s.salon_id = n.salon_id and s.category = 'Peinado' and s.visible;
update salons set banner_eyebrow = null, banner_title = null, banner_text = null where banner_title is not null;
