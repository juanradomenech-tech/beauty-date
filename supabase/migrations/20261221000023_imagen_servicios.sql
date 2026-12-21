-- Glam Date 1.2 · imagen de cada servicio (21-12-2026)
-- services.image_url: una foto del centro (https://…, la sube a Storage como las de productos) o una ilustración de la app («ilu:<clave>»,
-- dibujo en public/servicios/<clave>.svg). Null = sin imagen (sale el icono de la categoría).
-- Por defecto, al crear un servicio sin imagen se le pone la ilustración que toca por su nombre y categoría (_ilu_servicio).
-- COPIA de las reglas en src/lib/ilustraciones.ts (la prueba imagen_test.sql y ilustraciones.test.ts comprueban los mismos casos).

alter table public.services add column if not exists image_url text;
alter table public.services drop constraint if exists services_image_url_check;
alter table public.services add constraint services_image_url_check
  check (image_url is null or image_url ~ '^ilu:[a-z]+$' or image_url ~ '^https://');

create or replace function public._ilu_servicio(p_name text, p_category text)
returns text language sql immutable set search_path = public as $$
  select case
    when n ~ 'pedicura' or c = 'pies' then 'ilu:pedicura'
    when n ~ 'manicura|esmalt|uñas|gel' or c in ('manos', 'uñas') then 'ilu:manicura'
    when n ~ 'pestaña|extensiones' or c = 'pestañas' then 'ilu:pestanas'
    when n ~ 'ceja' or c = 'cejas' then 'ilu:cejas'
    when n ~ 'láser|laser' or c = 'láser' then 'ilu:laser'
    when n ~ 'depila|cera|ingles|axilas|piernas|labio' or c in ('cera', 'depilación') then 'ilu:cera'
    when n ~ 'afeitado' then 'ilu:navaja'
    when n ~ 'barba' or c = 'barba' then 'ilu:barba'
    when n ~ 'mechas|balayage' then 'ilu:mechas'
    when n ~ 'tinte|matiz|color' or c = 'color' then 'ilu:tinte'
    when n ~ 'recogido' then 'ilu:recogido'
    when n ~ 'peina|secado|lavar|brushing' or c = 'peinado' then 'ilu:secador'
    when n ~ 'keratina|hidrata|tratamiento' or c = 'tratamiento' then 'ilu:tratamiento'
    when n ~ 'facial' or c = 'facial' then 'ilu:facial'
    when n ~ 'novia' or c = 'novias' then 'ilu:novia'
    when n ~ 'maquilla' or c in ('maquillaje', 'clases') then 'ilu:maquillaje'
    when n ~ 'spa|ritual|circuito' or c = 'spa' then 'ilu:spa'
    when n ~ 'masaje|drenaje' or c in ('masajes', 'corporal') then 'ilu:masaje'
    when n ~ 'corte|flequillo' or c = 'corte' then 'ilu:corte'
  end
  from (select lower(coalesce(p_name, '')) as n, lower(trim(coalesce(p_category, ''))) as c) x
$$;
revoke all on function public._ilu_servicio(text, text) from public, anon, authenticated;

-- Al crear un servicio sin imagen (servicios de partida o uno nuevo del centro), la ilustración que toca
create or replace function public._servicio_ilustracion() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.image_url is null then new.image_url := _ilu_servicio(new.name, new.category); end if;
  return new;
end $$;
revoke all on function public._servicio_ilustracion() from public, anon, authenticated;
drop trigger if exists services_ilustracion on public.services;
create trigger services_ilustracion before insert on public.services for each row execute function public._servicio_ilustracion();

-- Los servicios que ya existen también reciben la suya
update public.services set image_url = _ilu_servicio(name, category) where image_url is null;
