-- Glam Date · pruebas de la señal al reservar (después de suscripcion_test.sql)
\set QUIET on
set client_min_messages = notice;
reset role;
insert into auth.users (id, phone) values
  ('00000000-0000-0000-0000-000000000006', '34600000006'),  -- Nuria
  ('00000000-0000-0000-0000-000000000007', '34600000007');  -- Rosa
update profiles set name = v.n from (values ('00000000-0000-0000-0000-000000000006','Nuria'),('00000000-0000-0000-0000-000000000007','Rosa')) v(i,n)
 where profiles.id = v.i::uuid;
create or replace function t_hg_svc(n text) returns uuid language sql stable security definer as
  $$ select s.id from services s join salons x on x.id = s.salon_id where x.slug = 'hg' and s.name = n $$;
create or replace function t_hueco(n int) returns timestamptz language sql stable security definer as
  $$ select x from available_slots(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_date + 20, 14) x offset n limit 1 $$;
grant execute on function t_hg_svc(text), t_hueco(int) to authenticated;
select set_config('t.precio', (select price_cents::text from services where id = t_hg_svc('Corte mujer')), false);

select t_ok(_deposit_for(1800, 30) = 540 and _deposit_for(1800, 0) is null and _deposit_for(100, 30) is null and _deposit_for(333, 50) = 167,
            'importe: el % redondeado al céntimo; sin señal si es 0 % o menos de 0,50 €');

-- Sin cuenta de Stripe no se puede pedir señal
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((salon_payments_status(t_salon_of('hg')) ->> 'connected') = 'false', 'Helena ve que aún no ha conectado Stripe');
select t_err($$select salon_set_deposit(t_salon_of('hg'), 30)$$, 'conecta tu cuenta de Stripe', 'sin Stripe no puede pedir señal');
select t_err($$select * from salon_payments$$, 'permission denied', 'la tabla de cobros no se lee directamente');
select t_err($$update salons set deposit_pct = 30 where slug = 'hg'$$, 'permission denied', 'ni se cambia el % a mano');
reset role;
-- La función «pagos» guarda la cuenta conectada
insert into salon_payments (salon_id, stripe_account_id, charges_enabled, details_submitted) values (t_salon_of('hg'), 'acct_prueba', true, true);
select t_as('00000000-0000-0000-0000-000000000001');
select t_err($$select salon_set_deposit(t_salon_of('hg'), 25)$$, 'Elige 10, 20, 30, 50 o 100', 'solo 10, 20, 30, 50 o 100 %');
select salon_set_deposit(t_salon_of('hg'), 30);
select t_ok((salon_payments_status(t_salon_of('hg')) ->> 'deposit_pct') = '30' and (select deposit_pct from salons where slug = 'hg') = 30, 'con Stripe conectado pide un 30 %');
reset role;
select t_as('00000000-0000-0000-0000-000000000006');
select t_err($$select salon_set_deposit(t_salon_of('hg'), 0)$$, 'Sin permiso', 'una clienta no cambia la señal');
select t_err($$select salon_payments_status(t_salon_of('hg'))$$, 'Sin permiso', 'ni ve el estado de los cobros');

-- La app vieja (sin señal) no puede reservar
select t_err($$select book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(0), null, '[]', null)$$,
             'Actualiza Glam Date', 'la app 1.0 no reserva en un centro con señal (se le dice que actualice)');
-- La app nueva: la cita queda esperando el pago y guarda el hueco
select set_config('t.h0', t_hueco(0)::text, false);
select set_config('t.c1', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_setting('t.h0')::timestamptz, null, '[]', null, true)::text, false);
select t_ok((select status = 'pending_payment' and deposit_status = 'pending' and deposit_cents = round(price_cents * 0.3)
                    and hold_until between now() + interval '34 minutes' and now() + interval '36 minutes'
               from appointments where id = current_setting('t.c1')::uuid), 'reserva con señal: esperando el pago del 30 %, hueco guardado 35 minutos');
select t_ok(not exists (select 1 from available_slots(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_date + 20, 14) x
                         where x = current_setting('t.h0')::timestamptz), 'ese hueco ya no se ofrece a otras');
reset role;
select t_ok(not exists (select 1 from notifications where appointment_id = current_setting('t.c1')::uuid), 'al centro aún no le llega la reserva');
select t_as('00000000-0000-0000-0000-000000000006');
select t_err($$select _deposit_paid(current_setting('t.c1')::uuid, 'cs_x', 'pi_x', 100)$$, 'permission denied', 'la clienta no puede marcarla como pagada');
reset role;

-- Stripe avisa del pago
select t_ok(_deposit_paid(current_setting('t.c1')::uuid, 'cs_1', 'pi_1', null) = 'confirmada', 'pagada: queda confirmada');
select t_ok((select status = 'confirmed' and deposit_status = 'paid' and hold_until is null and stripe_payment_intent = 'pi_1' from appointments where id = current_setting('t.c1')::uuid), 'con la señal apuntada');
select t_ok(exists (select 1 from notifications where appointment_id = current_setting('t.c1')::uuid and kind = 'booked' and title = 'Reserva nueva · señal pagada'), 'y al centro le llega «Reserva nueva · señal pagada»');
select t_ok(_deposit_paid(current_setting('t.c1')::uuid, 'cs_1', 'pi_1', 540) = 'ya', 'si Stripe avisa dos veces, no pasa nada');
select t_ok(_deposit_paid(current_setting('t.c1')::uuid, 'cs_1b', 'pi_1b', 540) = 'duplicado', 'si paga dos veces (dos páginas)…');
select t_ok(exists (select 1 from deposit_refunds where payment_intent = 'pi_1b'), '…el segundo pago se devuelve');

-- Cancela a tiempo: se le devuelve entera
select t_as('00000000-0000-0000-0000-000000000006');
select cancel_appointment(current_setting('t.c1')::uuid);
reset role;
select t_ok((select deposit_status = 'refund_pending' from appointments where id = current_setting('t.c1')::uuid), 'cancela a tiempo: devolución en marcha');
select t_ok((select count(*) = 1 and min(r.amount_cents) = min(a.deposit_cents) and min(r.stripe_account) = 'acct_prueba'
               from deposit_refunds r join appointments a on a.id = r.appointment_id where r.payment_intent = 'pi_1'), 'se apunta la devolución entera, en la cuenta del centro');

select _deposit_refunded(current_setting('t.c1')::uuid);
select t_ok((select deposit_status = 'refunded' from appointments where id = current_setting('t.c1')::uuid)
            and exists (select 1 from notifications where appointment_id = current_setting('t.c1')::uuid and audience = 'client' and title = 'Te hemos devuelto la señal'),
            'hecha la devolución, a la clienta le llega «Te hemos devuelto la señal»');

-- No paga a tiempo: el hueco vuelve a estar libre y otra lo puede reservar
select t_as('00000000-0000-0000-0000-000000000006');
select set_config('t.h1', t_hueco(1)::text, false);
select set_config('t.c2', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_setting('t.h1')::timestamptz, null, '[]', null, true)::text, false);
reset role;
update appointments set hold_until = now() - interval '1 minute' where id = current_setting('t.c2')::uuid;
select t_as('00000000-0000-0000-0000-000000000007');
select t_ok(exists (select 1 from available_slots(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_date + 20, 14) x
                     where x = current_setting('t.h1')::timestamptz), 'caducado el pago, el hueco se vuelve a ofrecer');
select set_config('t.c3', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], current_setting('t.h1')::timestamptz, null, '[]', null, true)::text, false);
reset role;
select t_ok((select status = 'cancelled' and deposit_status = 'expired' from appointments where id = current_setting('t.c2')::uuid), 'y Rosa lo coge: la de Nuria se anula sola');
-- Nuria paga tarde: se le devuelve
select t_ok(_deposit_paid(current_setting('t.c2')::uuid, 'cs_2', 'pi_2', 540) = 'devolver', 'si paga tarde, se le devuelve');
select t_ok(exists (select 1 from deposit_refunds where payment_intent = 'pi_2'), 'con su devolución apuntada');
select t_ok((select count(*) from appointments where salon_id = t_salon_of('hg') and starts_at = current_setting('t.h1')::timestamptz and status <> 'cancelled') = 1,
            'y el hueco sigue siendo de Rosa');
-- La página de pago caduca: se anula
update appointments set stripe_session_id = 'cs_3b' where id = current_setting('t.c3')::uuid;
select _deposit_expired(current_setting('t.c3')::uuid, 'cs_3a');
select t_ok((select status = 'pending_payment' from appointments where id = current_setting('t.c3')::uuid), 'si caduca una página vieja pero abrió otra, la cita sigue esperando');
select _deposit_expired(current_setting('t.c3')::uuid, 'cs_3b');
select t_ok((select status = 'cancelled' and deposit_status = 'expired' from appointments where id = current_setting('t.c3')::uuid), 'si la página de pago caduca, la cita se anula');

-- El centro rechaza, anula o apunta que no vino
select t_as('00000000-0000-0000-0000-000000000007');
select set_config('t.c4', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(2), null, '[]', null, true)::text, false);
select set_config('t.c5', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(3), null, '[]', null, true)::text, false);
select set_config('t.c6', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(4), null, '[]', null, true)::text, false);
reset role;
select _deposit_paid(current_setting('t.c4')::uuid, 'cs_4', 'pi_4', 540), _deposit_paid(current_setting('t.c5')::uuid, 'cs_5', 'pi_5', 540),
       _deposit_paid(current_setting('t.c6')::uuid, 'cs_6', 'pi_6', 540);
select t_as('00000000-0000-0000-0000-000000000001');
select salon_reject(current_setting('t.c4')::uuid, 'Cerramos ese día');
select salon_delete(current_setting('t.c5')::uuid, null);
select salon_set_status(current_setting('t.c6')::uuid, 'no_show');
reset role;
select t_ok(exists (select 1 from deposit_refunds where payment_intent = 'pi_4'), 'si el centro la rechaza, se devuelve');
select t_ok(exists (select 1 from deposit_refunds where payment_intent = 'pi_5'), 'si el centro la borra, se devuelve');
select t_ok(not exists (select 1 from deposit_refunds where payment_intent = 'pi_6')
            and (select deposit_status = 'paid' from appointments where id = current_setting('t.c6')::uuid), 'si no se presenta, el centro se la queda');

-- Sin señal (0 %) o sin poder cobrar, se reserva como siempre
select t_as('00000000-0000-0000-0000-000000000001');
select salon_set_deposit(t_salon_of('hg'), 0);
reset role;
select t_as('00000000-0000-0000-0000-000000000006');
select set_config('t.c7', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(5), null, '[]', null)::text, false);
reset role;
select t_ok((select status = 'confirmed' and deposit_cents is null from appointments where id = current_setting('t.c7')::uuid), 'sin señal: confirmada al momento (también desde la 1.0)');
update salons set deposit_pct = 30 where slug = 'hg';
update salon_payments set charges_enabled = false where salon_id = t_salon_of('hg');
select t_as('00000000-0000-0000-0000-000000000007');
select set_config('t.c8', book_appointment(t_salon_of('hg'), array[t_hg_svc('Corte mujer')], t_hueco(6), null, '[]', null)::text, false);
reset role;
select t_ok((select status = 'confirmed' from appointments where id = current_setting('t.c8')::uuid), 'si Stripe deja de poder cobrar, no se pide señal');

-- Deja todo como estaba
update salons set deposit_pct = 0 where slug = 'hg';
delete from salon_payments;
