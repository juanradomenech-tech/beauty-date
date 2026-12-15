-- Beauty Date · pruebas de productos, promociones y cupones (después de reglas_test.sql, con sus ayudas)
-- Los mismos casos están en src/lib/__tests__/precios.test.ts: los dos cálculos tienen que dar lo mismo.
\set QUIET on
set client_min_messages = notice;
reset role;
-- Un martes a más de una semana vista (sin otras citas de las pruebas)
select set_config('t.mar2', (select d::date::text from generate_series(current_date + 10, current_date + 17, interval '1 day') d where extract(isodow from d) = 2 limit 1), false);

-- Carmen borró su cuenta en reglas_test: vuelve a darse de alta
insert into auth.users (id, phone) values ('00000000-0000-0000-0000-000000000003', '34600000003');
update profiles set name = 'Carmen' where id = '00000000-0000-0000-0000-000000000003';

create function t_prod(n text) returns uuid language sql stable security definer as $$ select id from products where name = n $$;
create function t_items(variadic x text[]) returns jsonb language sql stable security definer as $$
  select jsonb_agg(case when s.id is not null then jsonb_build_object('service_id', s.id) else jsonb_build_object('product_id', p.id) end)
    from unnest(x) n left join services s on s.name = n left join products p on p.name = n $$;
grant execute on function t_prod(text), t_items(text[]) to authenticated;

-- ───────── el destacado de Ajustes pasó a Promociones ─────────
select t_ok((select count(*) = 1 from promotions where kind = 'highlight' and name = 'Peinados de fiesta' and eyebrow = 'Navidad en H&G'),
            'el destacado de Ajustes («Peinados de fiesta») es ahora una promoción');
select t_ok((select count(*) from promotion_items pi join promotions p on p.id = pi.promotion_id where p.kind = 'highlight') = 2,
            'con los servicios de Peinado');
select t_ok((select banner_title is null from salons where slug = 'hg'), 'y ya no está en Ajustes');

-- ───────── la peluquera prepara el catálogo y las promociones ─────────
select t_as('00000000-0000-0000-0000-000000000001');
insert into products (salon_id, name, brand, category, price_cents, position) values
  (t_salon(), 'Champú hidratante', 'H&G', 'Cuidado', 1400, 1),
  (t_salon(), 'Mascarilla reparadora', 'H&G', 'Cuidado', 2000, 2);
insert into products (salon_id, name, category, price_cents, position, visible) values (t_salon(), 'Aceite de argán', 'Cuidado', 2500, 3, false);
insert into products (salon_id, name, category, price_cents, position, in_stock) values (t_salon(), 'Laca fuerte', 'Peinado', 900, 4, false);
select t_ok((select count(*) from products) = 4, 'la peluquera crea productos');
update products set image_url = 'https://okeaxhmypdevwqpyrrnn.supabase.co/storage/v1/object/public/productos/x/champu.jpg' where name = 'Champú hidratante';
select t_ok((select image_url like 'https://%' from products where name = 'Champú hidratante'), 'y les pone foto');
select t_err($$update products set image_url = 'javascript:alert(1)' where name = 'Champú hidratante'$$, 'check constraint', 'la foto solo puede ser una dirección https');

select set_config('t.d1', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Mechas −20 %', 'percent', 20, 'items', t_items('Mechas')))::text, false);
select set_config('t.d2', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Champú −3 €', 'amount_cents', 300, 'items', t_items('Champú hidratante')))::text, false);
select set_config('t.d3', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Todo −10 %', 'percent', 10))::text, false);
select set_config('t.pk', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'pack', 'name', 'Corte + hidratación', 'pack_price_cents', 2500, 'items', t_items('Corte mujer', 'Hidratación')))::text, false);
select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'pack', 'name', 'Pack caro', 'pack_price_cents', 9000, 'items', t_items('Matiz', 'Lavar y peinar')));
select set_config('t.h1', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'highlight', 'name', 'Novias 2027', 'eyebrow', 'Nuevo',
  'description', 'Prueba de peinado incluida.', 'percent', 50, 'image_url', 'https://x.supabase.co/storage/v1/object/public/productos/a.jpg'))::text, false);
select t_ok((select percent is null and eyebrow = 'Nuevo' and image_url like 'https://%' from promotions where id = current_setting('t.h1')::uuid),
            'un destacado no lleva descuento aunque se lo manden, y guarda antetítulo y foto');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'highlight', 'name', 'Mala', 'image_url', 'javascript:alert(1)'))$$,
             'Foto no válida', 'la foto de una promoción tiene que ser https');
select set_config('t.c1', salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Bienvenida', 'code', ' bienvenida ', 'percent', 10, 'max_uses', 2, 'once_per_client', true))::text, false);
select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Fiesta', 'code', 'FIESTA5', 'amount_cents', 500, 'ends_on', current_date, 'items', t_items('Recogido de fiesta')));
select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Matiz', 'code', 'MATIZ2', 'amount_cents', 200, 'items', t_items('Matiz')));
select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Pausado', 'code', 'PAUSA', 'percent', 50, 'active', false));
select t_ok((select code from promotions where id = current_setting('t.c1')::uuid) = 'BIENVENIDA', 'el código del cupón se guarda en mayúsculas y sin espacios');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Otro', 'code', 'BIENVENIDA', 'percent', 5))$$,
             'Ya hay un cupón', 'no puede haber dos cupones con el mismo código');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'pack', 'name', 'Solo uno', 'pack_price_cents', 100, 'items', t_items('Matiz')))$$,
             'al menos 2', 'un pack necesita al menos 2 elementos');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Doble', 'percent', 10, 'amount_cents', 100))$$,
             'en % o en euros', 'un descuento es en % o en euros, no las dos cosas');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'coupon', 'name', 'Ñ', 'code', 'AÑO', 'percent', 5))$$,
             'El código lleva', 'códigos con ñ o acentos no valen');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Fechas', 'percent', 5, 'starts_on', '2027-02-01', 'ends_on', '2027-01-01'))$$,
             'anterior', 'la fecha de fin no puede ir antes que la de inicio');
-- Editar: cambia el nombre y sigue siendo la misma promoción
select salon_save_promotion(jsonb_build_object('id', current_setting('t.d3'), 'salon_id', t_salon(), 'kind', 'discount', 'name', 'Todo −10 % (Navidad)', 'percent', 10));
select t_ok((select name from promotions where id = current_setting('t.d3')::uuid) = 'Todo −10 % (Navidad)', 'la peluquera edita una promoción');
reset role;

-- ───────── lo que ve una clienta ─────────
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from products) = 3, 'la clienta ve los productos visibles (también los agotados), no los ocultos');
select t_ok((select count(*) from promotions where kind = 'coupon') = 0, 'la clienta no ve los cupones ni sus códigos');
select t_ok((select count(*) from promotions) = 7, 'pero sí los descuentos, los packs y los destacados activos');
select t_ok((select count(*) from promotion_items pi join promotions p on p.id = pi.promotion_id) = (select count(*) from promotion_items), 'y solo los elementos de lo que puede ver');
select t_err($$insert into products (salon_id, name, category, price_cents) values (t_salon(), 'Falso', 'X', 1)$$, 'row-level security', 'una clienta no puede crear productos');
select t_err($$select salon_save_promotion(jsonb_build_object('salon_id', t_salon(), 'kind', 'discount', 'name', 'Yo', 'percent', 90))$$, 'Sin permiso', 'ni promociones');
with d as (delete from promotions returning 1) select t_ok(count(*) = 0, 'ni borrar promociones') from d;

-- El caso completo: Corte mujer + Hidratación + Mechas + 2 champús
select set_config('t.q', quote_appointment(t_salon(), array[t_svc('Corte mujer'), t_svc('Hidratación'), t_svc('Mechas')],
  jsonb_build_array(jsonb_build_object('id', t_prod('Champú hidratante'), 'qty', 2)), t_ts('t.mar2', '16:00'))::text, false);
select t_ok((current_setting('t.q')::jsonb->>'subtotal_cents')::int = 11300, 'subtotal: 18 + 12 + 55 + 2 × 14 = 113 €');
select t_ok(current_setting('t.q')::jsonb->'lines' = jsonb_build_array(
    jsonb_build_object('promotion_id', current_setting('t.pk'), 'label', 'Corte + hidratación', 'cents', 500, 'kind', 'pack'),
    jsonb_build_object('promotion_id', current_setting('t.d1'), 'label', 'Mechas −20 %', 'cents', 1100, 'kind', 'discount'),
    jsonb_build_object('promotion_id', current_setting('t.d2'), 'label', 'Champú −3 €', 'cents', 600, 'kind', 'discount')),
  'pack de 25 € (ahorra 5 €), el mejor descuento a cada cosa (mechas 20 % y no 10 %; champú 3 € y no 10 %) y nada más al corte del pack');
select t_ok((current_setting('t.q')::jsonb->>'total_cents')::int = 9100, 'total sin cupón: 91 €');
select t_ok(current_setting('t.q')::jsonb->>'coupon_error' is null, 'sin cupón no hay error');

select set_config('t.q', quote_appointment(t_salon(), array[t_svc('Corte mujer'), t_svc('Hidratación'), t_svc('Mechas')],
  jsonb_build_array(jsonb_build_object('id', t_prod('Champú hidratante'), 'qty', 2)), t_ts('t.mar2', '16:00'), 'bienvenida')::text, false);
select t_ok((current_setting('t.q')::jsonb->'lines'->3->>'cents')::int = 660 and (current_setting('t.q')::jsonb->>'total_cents')::int = 8440,
            'cupón del 10 % sobre lo que queda fuera del pack (44 + 2 × 11 = 66 € → 6,60 €): total 84,40 €');
select t_ok((select (quote_appointment(t_salon(), array[t_svc('Matiz'), t_svc('Lavar y peinar')], '[]', t_ts('t.mar2', '16:00'))->>'total_cents')::int) = 2700,
            'un pack más caro que sus elementos no se aplica (15 + 15 − 10 % = 27 €)');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'NOEXISTE')->>'coupon_error') like '%no existe%', 'un código que no existe');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'PAUSA')->>'coupon_error') like '%no existe o ya no está activo%', 'un cupón pausado no vale');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Recogido de fiesta')], '[]', t_ts('t.mar2', '16:00'), 'FIESTA5')->>'coupon_error') like '%día de tu cita%', 'un cupón caducado para el día de la cita');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'MATIZ2')->>'coupon_error') like '%no se aplica%', 'un cupón de otro servicio no se aplica');
select t_err($$select quote_appointment(t_salon(), array[t_svc('Corte mujer')], jsonb_build_array(jsonb_build_object('id', t_prod('Aceite de argán'), 'qty', 1)), t_ts('t.mar2', '16:00'))$$,
             'ya no está disponible', 'un producto oculto no se puede añadir');
select t_err($$select quote_appointment(t_salon(), array[t_svc('Corte mujer')], jsonb_build_array(jsonb_build_object('id', t_prod('Laca fuerte'), 'qty', 1)), t_ts('t.mar2', '16:00'))$$,
             'ya no está disponible', 'ni uno agotado');
select t_err($$select quote_appointment(t_salon(), array[t_svc('Corte mujer')], jsonb_build_array(jsonb_build_object('id', t_prod('Champú hidratante'), 'qty', 11)), t_ts('t.mar2', '16:00'))$$,
             'entre 1 y 10', 'como mucho 10 unidades de cada producto');
select t_err($$select quote_appointment(t_salon(), '{}', '[]', t_ts('t.mar2', '16:00'))$$, 'al menos un servicio', 'los productos van siempre con una cita (al menos un servicio)');

-- Reserva con todo y comprobación de lo guardado
select set_config('t.cita_promo', book_appointment(t_salon(), array[t_svc('Corte mujer'), t_svc('Hidratación'), t_svc('Mechas')], t_ts('t.mar2', '16:00'), null,
  jsonb_build_array(jsonb_build_object('id', t_prod('Champú hidratante'), 'qty', 2)), 'BIENVENIDA')::text, false);
select t_ok((select price_cents = 8440 and subtotal_cents = 11300 and discount_cents = 2860 and coupon_code = 'BIENVENIDA'
               from appointments where id = current_setting('t.cita_promo')::uuid), 'la reserva guarda el total, el subtotal, los descuentos y el cupón');
select t_ok((select count(*) = 1 and sum(qty) = 2 from appointment_products where appointment_id = current_setting('t.cita_promo')::uuid), 'y los productos');
select t_ok((select count(*) = 4 from appointment_discounts where appointment_id = current_setting('t.cita_promo')::uuid), 'y cada descuento');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'BIENVENIDA')->>'coupon_error') like '%Ya has usado%', 'un cupón de un solo uso no se repite');
select t_err($$select book_appointment(t_salon(), array[t_svc('Matiz')], t_ts('t.mar2', '12:00'), null, '[]', 'BIENVENIDA')$$, 'Ya has usado', 'ni al reservar');
reset role;
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((select count(*) from notifications where title = 'Reserva nueva' and body like '%Mechas + Champú hidratante ×2') = 1, 'el aviso a la peluquera lleva también los productos');
reset role;

-- Carmen gasta el segundo uso; Marta ya lo encuentra agotado
select t_as('00000000-0000-0000-0000-000000000003');
select t_ok((select count(*) from appointment_products) = 0, 'Carmen no ve los productos de la cita de Lucía');
select set_config('t.cita_carmen2', book_appointment(t_salon(), array[t_svc('Corte caballero')], t_ts('t.mar2', '10:00'), null, '[]', 'BIENVENIDA')::text, false);
select t_ok((select price_cents from appointments where id = current_setting('t.cita_carmen2')::uuid) = 1200 - 120 - 108, 'Carmen: 12 € − 10 % (todo) − 10 % del resto (cupón) = 9,72 €');
reset role;
select t_as('00000000-0000-0000-0000-000000000005');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'BIENVENIDA')->>'coupon_error') like '%agotado%', 'con 2 usos el cupón se agota');
reset role;

-- La clienta cambia la hora: se mantienen productos y cupón. Al cancelar, el uso del cupón vuelve.
select t_as('00000000-0000-0000-0000-000000000002');
select reschedule_appointment(current_setting('t.cita_promo')::uuid, array[t_svc('Corte mujer'), t_svc('Hidratación'), t_svc('Mechas')], t_ts('t.mar2', '16:30'), null);
select t_ok((select price_cents = 8440 and coupon_code = 'BIENVENIDA' from appointments where id = current_setting('t.cita_promo')::uuid)
            and (select sum(qty) from appointment_products where appointment_id = current_setting('t.cita_promo')::uuid) = 2,
            'al cambiar la hora (con la app anterior) se mantienen productos y cupón');
select reschedule_appointment(current_setting('t.cita_promo')::uuid, array[t_svc('Corte mujer'), t_svc('Mechas')], t_ts('t.mar2', '16:30'), null, '[]', 'BIENVENIDA');
select t_ok((select price_cents from appointments where id = current_setting('t.cita_promo')::uuid) = (1800 - 180 + 5500 - 1100) - ((1800 - 180 + 5500 - 1100) * 10 + 50) / 100,
            'al quitar la hidratación y los champús ya no hay pack y se recalcula todo');
select cancel_appointment(current_setting('t.cita_promo')::uuid);
reset role;
select t_as('00000000-0000-0000-0000-000000000005');
select t_ok((select quote_appointment(t_salon(), array[t_svc('Corte mujer')], '[]', t_ts('t.mar2', '16:00'), 'BIENVENIDA')->>'coupon_error') is null, 'una cita cancelada devuelve el uso del cupón');
-- Con la app anterior (sin productos ni cupón) se sigue pudiendo reservar
select set_config('t.cita_marta', book_appointment(t_salon(), array[t_svc('Matiz')], t_ts('t.mar2', '12:00'), 'nota')::text, false);
select t_ok((select price_cents = 1350 and subtotal_cents = 1500 from appointments where id = current_setting('t.cita_marta')::uuid), 'la app anterior reserva igual (con el descuento automático)');
reset role;

-- La peluquera añade un producto a la cita de Carmen: el cupón se mantiene
select t_as('00000000-0000-0000-0000-000000000001');
select salon_change(current_setting('t.cita_carmen2')::uuid, t_ts('t.mar2', '10:00'), null,
                    jsonb_build_array(jsonb_build_object('id', t_prod('Laca fuerte'), 'qty', 1)));
select t_ok((select coupon_code = 'BIENVENIDA' and subtotal_cents = 2100 from appointments where id = current_setting('t.cita_carmen2')::uuid),
            'la peluquera añade un producto (aunque esté agotado) y el cupón sigue');
select t_ok((select price_cents from appointments where id = current_setting('t.cita_carmen2')::uuid) = (1200 - 120 + 900 - 90) - ((1200 - 120 + 900 - 90) * 10 + 50) / 100,
            'y se recalcula el total');
select set_config('t.cita_mano', salon_create(t_salon(), null, 'Rosa', '600000777', array[t_svc('Corte mujer'), t_svc('Hidratación')], t_ts('t.mar2', '18:30'), null,
                    jsonb_build_array(jsonb_build_object('id', t_prod('Mascarilla reparadora'), 'qty', 1)))::text, false);
select t_ok((select price_cents = 2500 + 2000 - 200 from appointments where id = current_setting('t.cita_mano')::uuid), 'una cita a mano también lleva productos y promociones');
-- Borrar un producto: las citas conservan su nombre y precio
delete from products where name = 'Mascarilla reparadora';
select t_ok((select name = 'Mascarilla reparadora' and product_id is null from appointment_products where appointment_id = current_setting('t.cita_mano')::uuid),
            'al borrar un producto, las citas lo conservan');
delete from promotions where id = current_setting('t.pk')::uuid;
select t_ok(not exists (select 1 from promotion_items where promotion_id = current_setting('t.pk')::uuid), 'al borrar una promoción se van sus elementos');
reset role;

-- ───────── favoritos ─────────
select t_as('00000000-0000-0000-0000-000000000002');
insert into favorites (salon_id, service_id) values (t_salon(), t_svc('Mechas'));
insert into favorites (salon_id, product_id) values (t_salon(), t_prod('Champú hidratante'));
select t_ok((select count(*) from favorites) = 2, 'la clienta guarda un servicio y un producto en favoritos');
select t_err($$insert into favorites (salon_id, service_id) values (t_salon(), t_svc('Mechas'))$$, 'duplicate key', 'no se repite el mismo favorito');
select t_err($$insert into favorites (salon_id, product_id) values (t_salon(), t_prod('Aceite de argán'))$$, 'row-level security', 'ni se guarda un producto oculto');
select t_err($$insert into favorites (user_id, salon_id, service_id) values ('00000000-0000-0000-0000-000000000005', t_salon(), t_svc('Matiz'))$$, 'row-level security', 'ni favoritos a nombre de otra');
reset role;
select t_as('00000000-0000-0000-0000-000000000005');
select t_ok((select count(*) from favorites) = 0, 'cada una ve solo los suyos');
with d as (delete from favorites returning 1) select t_ok(count(*) = 0, 'y no puede quitar los de otra') from d;
reset role;
select t_as('00000000-0000-0000-0000-000000000002');
delete from favorites where service_id = t_svc('Mechas');
select t_ok((select count(*) from favorites) = 1, 'la clienta quita un favorito');
reset role;
set role anon;
select t_err($$select count(*) from favorites$$, 'permission denied', 'sin sesión no hay favoritos');
reset role;

-- Nadie llama al cálculo interno directamente
select t_as('00000000-0000-0000-0000-000000000002');
select t_err($$select _price(t_salon(), array[t_svc('Matiz')], '[]', current_date, null, null, null, true)$$, 'permission denied', 'el cálculo interno no se puede llamar desde la app');
select t_err($$select _apply_price(current_setting('t.cita_marta')::uuid, '{}')$$, 'permission denied', 'ni la función que guarda precios');
reset role;
set role anon;
select t_err($$select count(*) from products$$, 'permission denied', 'sin sesión no se ven productos');
select t_err($$select count(*) from promotions$$, 'permission denied', 'ni promociones');
reset role;
