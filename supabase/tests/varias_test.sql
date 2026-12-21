-- Beauty Date · pruebas de varias peluquerías (después de promociones_test.sql, con sus ayudas)
\set QUIET on
set client_min_messages = notice;
reset role;
select set_config('t.mar2', (select d::date::text from generate_series(current_date + 10, current_date + 17, interval '1 day') d where extract(isodow from d) = 2 limit 1), false);
-- Ana hace de Juanra (administradora de Beauty Date)
insert into platform_admins values ('00000000-0000-0000-0000-000000000004');
create function t_salon_of(sl text) returns uuid language sql stable security definer as $$ select id from salons where slug = sl $$;
grant execute on function t_salon_of(text) to authenticated;

-- ───────── la peluquería que ya existía sigue igual ─────────
select t_ok((select status = 'active' and kind = 'Peluquería' from salons where slug = 'hg'), 'H&G queda aprobada al cambiar a varias peluquerías');
select t_ok((select count(*) from services s join salons x on x.id = s.salon_id where x.slug = 'hg') = 10, 'y sus servicios no cambian (no recibe los de partida)');
select t_ok((select count(*) from _plantilla_servicios('Spa')) = 12, 'con un tipo que no está en la lista, los de peluquería');
select t_ok((select count(*) from _plantilla_servicios('Uñas')) = 7 and (select count(*) from _plantilla_servicios('Centro de estética')) = 9, 'uñas y estética tienen los suyos');
select t_ok((select count(*) from _plantilla_servicios('Pestañas y cejas')) = 7 and (select count(*) from _plantilla_servicios('Depilación')) = 7
        and (select count(*) from _plantilla_servicios('Masajes y spa')) = 6 and (select count(*) from _plantilla_servicios('Maquillaje')) = 5,
            'pestañas y cejas, depilación, masajes y spa y maquillaje tienen los suyos');
select t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'public' and p.prokind = 'f' and p.proname not in ('_plantilla_servicios', 'create_salon')
                           and replace(pg_get_functiondef(p.oid), 'Peluquería no encontrada', '') ~ 'eluquer'),
            'ningún mensaje dice ya «peluquería» (solo el tipo por defecto)');
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from my_salons() where slug = 'hg' and not is_admin) = 1, 'Lucía tiene H&G entre sus peluquerías (por sus citas)');
reset role;
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((select is_admin from my_salons() where slug = 'hg'), 'y Helena la tiene como suya');
reset role;

-- ───────── Marta da de alta su peluquería ─────────
select t_as('00000000-0000-0000-0000-000000000005');
select t_err($$select create_salon('', 'Peluquería', 'Alcoy', null, '965000000')$$, 'nombre del centro', 'el nombre es obligatorio');
select t_err($$select create_salon('Salón Marta', 'Peluquería', '', null, '965000000')$$, 'pueblo', 'y el pueblo');
select t_err($$select create_salon('Salón Marta', 'Peluquería', 'Alcoy', null, '')$$, 'teléfono', 'y el teléfono');
select t_ok(create_salon('  Salón Marta ', 'Peluquería', 'Alcoy', 'C/ Mayor 3', '965 000 000') = 'salon-marta', 'Marta da de alta «Salón Marta» con el código salon-marta');
select t_ok((select status = 'pending' and is_admin from my_salons() where slug = 'salon-marta'), 'queda pendiente y ella es su administradora');
select t_ok((select count(*) from opening_hours where salon_id = t_salon_of('salon-marta')) = 9, 'con un horario de partida que puede cambiar');
select t_ok((select count(*) from services where salon_id = t_salon_of('salon-marta')) = 12, 'y los 12 servicios habituales de una peluquería');
select t_ok((select name || ' ' || minutes || ' ' || price_cents from services where salon_id = t_salon_of('salon-marta') and position = 1) = 'Corte mujer 30 1800', 'en orden, con duración y precio orientativos');
select t_ok((select count(*) from services where salon_id = t_salon_of('salon-marta') and price_from) = 3, 'los que dependen del pelo, con precio «desde»');
insert into services (salon_id, name, category, minutes, price_cents, position) values (t_salon_of('salon-marta'), 'Corte Marta', 'Corte', 30, 1500, 1);
select t_ok((select count(*) from services where salon_id = t_salon_of('salon-marta')) = 13, 'ya puede preparar sus servicios');
update salons set kind = 'Centro de estética', town = 'Alcoi' where slug = 'salon-marta';
select t_ok((select kind = 'Centro de estética' and town = 'Alcoi' from salons where slug = 'salon-marta'), 'y cambiar el tipo y el pueblo');
select t_err($$update salons set status = 'active' where slug = 'salon-marta'$$, 'permission denied', 'pero no se puede aprobar ella misma');
select t_err($$select platform_set_salon_status(t_salon_of('salon-marta'), 'active')$$, 'Sin permiso', 'ni con la función de Juanra');
select t_ok(create_salon('Salón Marta', 'Peluquería', 'Cocentaina', null, '965000001') = 'salon-marta-2', 'si el nombre se repite, el código lleva un número');
select create_salon('Tercera', 'Barbería', 'Muro', null, '965000002');
select t_ok((select count(*) from services where salon_id = t_salon_of('tercera') and category = 'Barba') = 3 and (select count(*) from services where salon_id = t_salon_of('tercera')) = 7,
            'una barbería recibe los servicios de barbería');
select t_err($$select create_salon('Cuarta', 'Peluquería', 'Muro', null, '965000003')$$, '3 centros', 'como mucho 3 altas por persona');
reset role;

-- ───────── nadie más la ve mientras está pendiente ─────────
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from search_salons('marta')) = 0, 'el buscador no enseña peluquerías pendientes');
select t_ok((select count(*) from salons where slug = 'salon-marta') = 0, 'ni se puede abrir con su enlace');
select t_ok((select count(*) from services where name = 'Corte Marta') = 0, 'ni se ven sus servicios');
select t_err($$insert into client_salons (salon_id) values (t_salon_of('salon-marta'))$$, 'row-level security', 'ni se puede añadir a mis peluquerías');
select t_err($$select book_appointment(t_salon_of('salon-marta'), array[t_svc('Corte Marta')], t_ts('t.mar2', '10:00'), null, '[]', null)$$,
             'aún no admite reservas', 'ni se puede reservar en ella');
select t_err($$select platform_salons()$$, 'Sin permiso', 'la lista de Juanra no la ve nadie más');
reset role;

-- ───────── Juanra la aprueba ─────────
select t_as('00000000-0000-0000-0000-000000000004');
select t_ok((select count(*) from notifications where kind = 'salon_new' and user_id = '00000000-0000-0000-0000-000000000004') = 3, 'a Juanra le llega un aviso por cada alta');
select t_ok((select owner_name = 'Marta' and status = 'pending' from platform_salons() where slug = 'salon-marta'), 'y la ve en su lista con quién la ha dado de alta');
select platform_set_salon_status(t_salon_of('salon-marta'), 'active');
reset role;
select t_as('00000000-0000-0000-0000-000000000005');
select t_ok((select count(*) from notifications where kind = 'salon_approved' and audience = 'salon') = 1, 'Marta recibe el aviso de que ya está aprobada');
reset role;

-- ───────── la clienta la busca y la añade ─────────
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from search_salons('salon marta')) = 1, 'ya sale en el buscador (sin acentos)');
select t_ok((select count(*) from search_salons('ALCOI')) = 1, 'buscando por el pueblo');
select t_ok((select slug from search_salons('salon-marta') limit 1) = 'salon-marta', 'o por su código');
select t_ok((select count(*) from search_salons('m')) = 0, 'con una sola letra no busca');
select t_ok((select count(*) from search_salons('cocentaina')) = 0, 'las otras de Marta siguen sin verse');
insert into client_salons (salon_id) values (t_salon_of('salon-marta'));
select t_ok((select count(*) from my_salons()) = 2, 'Lucía tiene ahora dos peluquerías');
select t_ok((select count(*) from services where name = 'Corte Marta') = 1, 'y ve los servicios de la nueva');
select t_err($$insert into client_salons (user_id, salon_id) values ('00000000-0000-0000-0000-000000000003', t_salon_of('hg'))$$, 'row-level security', 'no puede añadir peluquerías a otra');
reset role;
select t_as('00000000-0000-0000-0000-000000000003');
select t_ok((select count(*) from client_salons) = 0, 'cada una ve solo las suyas');
reset role;

-- ───────── Juanra la pone en pausa ─────────
select t_as('00000000-0000-0000-0000-000000000004');
select platform_set_salon_status(t_salon_of('salon-marta'), 'suspended');
reset role;
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from search_salons('marta')) = 0, 'en pausa no sale en el buscador');
select t_ok((select count(*) from my_salons()) = 1, 'ni entre las peluquerías de la clienta');
delete from client_salons where salon_id = t_salon_of('salon-marta');
select t_ok((select count(*) from client_salons) = 0, 'la clienta puede quitar una peluquería de su lista');
reset role;
select t_as('00000000-0000-0000-0000-000000000005');
select t_ok((select count(*) from my_salons() where slug = 'salon-marta' and status = 'suspended') = 1, 'su peluquera la sigue viendo (en pausa)');
reset role;

set role anon;
select t_err($$select * from search_salons('marta')$$, 'permission denied', 'sin sesión no se puede usar el buscador');
reset role;
select t_ok((select count(*) from notifications where kind = 'salon_approved' and title = 'Tu centro ya está en Glam Date') = 1, 'los avisos llevan el nombre nuevo, Glam Date, y dicen «centro»');
select t_ok(position('Beauty Date' in pg_get_functiondef('create_salon(text,text,text,text,text)'::regprocedure)) = 0, 'y los mensajes del alta también');

-- Al cerrar sesión la app lee la peluquería sin sesión: no puede dar «permission denied»
reset role;
revoke execute on function is_salon_admin(uuid) from anon;  -- como en el servidor antes de la migración 17
grant execute on function is_salon_admin(uuid) to anon;      -- lo que hace la migración 17
set role anon;
select t_ok((select count(*) from salons where slug = 'hg') = 1, 'sin sesión se lee la peluquería (cerrar sesión no rompe la app)');
select t_ok((select count(*) from opening_hours h join salons s on s.id = h.salon_id where s.slug = 'hg') > 0, 'y su horario');
select t_ok((select count(*) from services s join salons x on x.id = s.salon_id where x.slug = 'hg') > 0, 'y sus servicios');
reset role;
