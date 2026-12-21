-- Glam Date · pruebas de la suscripción de las peluquerías (después de varias_test.sql)
\set QUIET on
set client_min_messages = notice;
reset role;
select set_config('t.mar2', (select d::date::text from generate_series(current_date + 10, current_date + 17, interval '1 day') d where extract(isodow from d) = 2 limit 1), false);
create or replace function t_salon_of(sl text) returns uuid language sql stable security definer as $$ select id from salons where slug = sl $$;

select t_ok((select count(*) from salons s where not exists (select 1 from salon_billing b where b.salon_id = s.id)) = 0, 'todas las peluquerías tienen su ficha de suscripción');
select t_ok((select b.free_until = s.created_at + interval '3 months' from salons s join salon_billing b on b.salon_id = s.id where s.slug = 'hg'), 'H&G: 3 meses gratis desde su alta');
select t_ok((select abs(extract(epoch from b.free_until - (s.created_at + interval '3 months'))) < 60 from salons s join salon_billing b on b.salon_id = s.id where s.slug = 'tercera'),
            'una peluquería nueva: 3 meses gratis desde su alta');

-- La peluquera ve su estado; una clienta no
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((salon_billing_status(t_salon_of('hg')) ->> 'state') = 'free', 'Helena ve que H&G está en su periodo gratis');
select t_ok((salon_billing_status(t_salon_of('hg')) ->> 'enforced') = 'false', 'y que el cobro aún no está encendido');
select t_ok((select count(*) from salon_billing) = 1, 'solo ve la suya');
select t_err($$select _iap_apply(t_salon_of('hg'), auth.uid(), 'x', 'p', now() + interval '1 month', 'Sandbox', true)$$, 'permission denied', 'la app no puede marcarse como pagada ella sola');
reset role;
select t_as('00000000-0000-0000-0000-000000000002');
select t_err($$select salon_billing_status(t_salon_of('hg'))$$, 'Sin permiso', 'una clienta no ve la suscripción de la peluquería');
select t_ok((select count(*) from salon_billing) = 0, 'ni la tabla');
reset role;

-- Periodo gratis acabado, sin pagar
update salon_billing set free_until = now() - interval '1 day' where salon_id = t_salon_of('hg');
select t_ok(salon_takes_bookings(t_salon_of('hg')), 'con el cobro apagado, sigue admitiendo reservas aunque no pague');
update billing_settings set enforced = true;
select t_ok(not salon_takes_bookings(t_salon_of('hg')), 'con el cobro encendido, sin pagar no admite reservas');
select t_as('00000000-0000-0000-0000-000000000002');
select t_err($$select book_appointment(t_salon_of('hg'), array[t_svc('Corte mujer')], (select x from available_slots(t_salon_of('hg'), array[t_svc('Corte mujer')], current_date + 12, 7) x limit 1), null, '[]', null)$$,
             'no admite reservas ahora mismo', 'la clienta no puede reservar');
reset role;
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((salon_billing_status(t_salon_of('hg')) ->> 'state') = 'expired', 'la peluquera ve que ha vencido');
select t_ok((select salon_create(t_salon_of('hg'), null, 'Clienta de teléfono', '600123123', array[t_svc('Corte mujer')], t_ts('t.mar2', '13:15'), null, '[]')) is not null,
            'la peluquera sí puede apuntar citas a mano (no se le bloquea la agenda)');
reset role;

-- Paga con Apple
select _iap_apply(t_salon_of('hg'), '00000000-0000-0000-0000-000000000001', '2000000111', 'glamdate.peluqueria.mensual', now() + interval '1 month', 'Sandbox', true);
select t_ok(salon_takes_bookings(t_salon_of('hg')), 'al pagar vuelve a admitir reservas');
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((salon_billing_status(t_salon_of('hg')) ->> 'state') = 'paid', 'y la peluquera la ve pagada');
reset role;
-- Se pasa al plan anual (mismo grupo de Apple: misma transacción original): se ve el plan y no se acorta lo pagado
select _iap_apply(t_salon_of('hg'), null, '2000000111', 'glamdate.centros.anual', now() + interval '1 year', 'Sandbox', true);
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((salon_billing_status(t_salon_of('hg')) ->> 'product_id') = 'glamdate.centros.anual', 'al pasarse al plan anual, la peluquera ve el plan anual');
reset role;
select t_ok((select paid_until > now() + interval '11 months' from salon_billing where salon_id = t_salon_of('hg')), 'y queda pagada un año');
update salon_billing set paid_until = now() + interval '1 month', product_id = 'glamdate.peluqueria.mensual' where salon_id = t_salon_of('hg');
select _iap_apply(t_salon_of('hg'), null, '2000000111', 'glamdate.peluqueria.mensual', now() + interval '3 days', 'Sandbox', true);
select t_ok((select paid_until > now() + interval '20 days' from salon_billing where salon_id = t_salon_of('hg')), 'una transacción antigua que llega tarde no acorta lo pagado');
select t_err($$select _iap_apply(t_salon_of('hg'), '00000000-0000-0000-0000-000000000002', '2000000222', 'p', now() + interval '1 month', 'Sandbox', true)$$,
             'Solo quien administra', 'una clienta no puede activar la suscripción de la peluquería');
select t_err($$select _iap_apply(t_salon_of('salon-marta'), null, '2000000111', 'p', now() + interval '1 month', 'Sandbox', true)$$,
             'ya está en otro centro', 'una suscripción vale para una sola peluquería');
-- Reembolso o baja comunicada por Apple: vence ya
select _iap_apply(t_salon_of('hg'), null, '2000000111', 'glamdate.peluqueria.mensual', now() - interval '1 minute', 'Sandbox', null);
select t_ok(not salon_takes_bookings(t_salon_of('hg')), 'si Apple la da por vencida (reembolso), deja de admitir reservas');

-- Deja todo como estaba
update billing_settings set enforced = false;
update salon_billing set free_until = (select created_at from salons where id = salon_id) + interval '3 months', paid_until = null, original_transaction_id = null where salon_id = t_salon_of('hg');
