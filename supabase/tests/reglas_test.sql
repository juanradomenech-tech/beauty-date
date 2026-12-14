-- Beauty Date · pruebas de reglas y permisos (Postgres local, después de las migraciones y el seed)
\set QUIET on
set client_min_messages = warning;

-- Usuarios de prueba (el disparador crea sus perfiles)
insert into auth.users (id, phone) values
  ('00000000-0000-0000-0000-000000000001', '34600000001'),  -- peluquera
  ('00000000-0000-0000-0000-000000000002', '34600000002'),  -- Lucía
  ('00000000-0000-0000-0000-000000000003', '34600000003'),  -- Carmen
  ('00000000-0000-0000-0000-000000000004', '34600000004'),  -- Ana   (prueba a la vez)
  ('00000000-0000-0000-0000-000000000005', '34600000005');  -- Marta (prueba a la vez)
update profiles set name = v.n from (values ('00000000-0000-0000-0000-000000000001','Helena'),('00000000-0000-0000-0000-000000000002','Lucía'),
  ('00000000-0000-0000-0000-000000000003','Carmen'),('00000000-0000-0000-0000-000000000004','Ana'),('00000000-0000-0000-0000-000000000005','Marta')) v(i,n)
 where profiles.id = v.i::uuid;
insert into salon_admins select id, '00000000-0000-0000-0000-000000000001' from salons where slug = 'hg';

-- Ayudas de prueba
create function t_as(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create function t_ok(cond boolean, what text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FALLO · %', what; end if; raise notice 'ok · %', what; end $$;
create function t_err(stmt text, pattern text, what text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if sqlerrm ilike '%' || pattern || '%' then raise notice 'ok · %', what; return; end if;
    raise exception 'FALLO · % (error inesperado: %)', what, sqlerrm;
  end;
  raise exception 'FALLO · % (no dio error)', what;
end $$;
create function t_ts(d text, hm text) returns timestamptz language sql stable as
  $$ select (current_setting(d)::date + hm::time) at time zone 'Europe/Madrid' $$;
create function t_svc(n text) returns uuid language sql stable security definer as $$ select id from services where name = n $$;
create function t_salon() returns uuid language sql stable as $$ select id from salons where slug = 'hg' $$;
grant execute on function t_as(text), t_ok(boolean, text), t_err(text, text, text), t_ts(text, text), t_svc(text), t_salon() to authenticated;
set client_min_messages = notice;

-- Días de referencia: el próximo martes, sábado y lunes a 3 días o más, y el martes siguiente
select set_config('t.mar', (select d::date::text from generate_series(current_date + 3, current_date + 10, interval '1 day') d where extract(isodow from d) = 2 limit 1), false);
select set_config('t.sab', (select d::date::text from generate_series(current_date + 3, current_date + 10, interval '1 day') d where extract(isodow from d) = 6 limit 1), false);
select set_config('t.lun', (select d::date::text from generate_series(current_date + 3, current_date + 10, interval '1 day') d where extract(isodow from d) = 1 limit 1), false);
select set_config('t.mar2', ((current_setting('t.mar'))::date + 7)::text, false);

-- ───────── Lucía: huecos y reserva ─────────
select t_as('00000000-0000-0000-0000-000000000002');

select t_ok((select count(*) from available_slots(t_salon(), array[t_svc('Corte mujer')], current_setting('t.lun')::date, 1)) = 0,
            'los lunes no hay huecos (cerrado)');
select t_ok((select min(starts_at) from available_slots(t_salon(), array[t_svc('Corte mujer')], current_setting('t.mar')::date, 1)) = t_ts('t.mar', '09:30'),
            'el martes el primer hueco es a las 9:30');
select t_ok((select max(starts_at) from available_slots(t_salon(), array[t_svc('Alisado de keratina')], current_setting('t.mar')::date, 1)
              where starts_at < t_ts('t.mar', '15:00')) = t_ts('t.mar', '12:00'),
            'keratina (2 h): por la mañana el último hueco es a las 12:00 (cierra a las 14:00)');
select t_ok((select count(*) from available_slots(t_salon(), array[t_svc('Mechas')], current_setting('t.sab')::date, 1)
              where starts_at >= t_ts('t.sab', '14:00')) = 0, 'el sábado por la tarde no hay huecos');
select t_err($$select book_appointment(t_salon(), array[t_svc('Alisado de keratina')], t_ts('t.mar', '12:15'))$$,
             'ya no está libre', 'una cita que no cabe antes del cierre no se puede reservar');
select t_err($$select book_appointment(t_salon(), array[t_svc('Corte mujer')], now() + interval '1 hour')$$,
             'ya no está libre', 'no se puede reservar con menos de 2 h de antelación');
select t_err($$select book_appointment(t_salon(), array[t_svc('Corte mujer')], t_ts('t.mar', '09:40'))$$,
             'ya no está libre', 'solo horas en punto de los huecos de 15 min');
select t_err($$select book_appointment(t_salon(), array[]::uuid[], t_ts('t.mar', '09:30'))$$,
             'al menos un servicio', 'hace falta al menos un servicio');

select set_config('t.cita_lucia', book_appointment(t_salon(), array[t_svc('Corte mujer'), t_svc('Lavar y peinar')], t_ts('t.mar', '09:30'), 'Traigo foto')::text, false);
select t_ok((select minutes = 60 and price_cents = 3300 and status = 'confirmed' from appointments where id = current_setting('t.cita_lucia')::uuid),
            'reserva: duración y precio son la suma de los servicios (1 h · 33 €)');
select t_ok((select count(*) = 2 from appointment_services where appointment_id = current_setting('t.cita_lucia')::uuid), 'reserva: guarda sus 2 servicios');
select t_ok(not exists (select 1 from available_slots(t_salon(), array[t_svc('Corte mujer')], current_setting('t.mar')::date, 1)
                         where starts_at < t_ts('t.mar', '10:40')), 'el hueco ocupado (+10 min de margen) ya no se ofrece');

-- Permisos de Lucía
select t_ok((select count(*) from clients) = 0, 'Lucía no ve ninguna ficha (ni la suya, con notas privadas)');
select t_err($$insert into appointments (salon_id, client_id, starts_at, ends_at, block_until, minutes, price_cents)
               select t_salon(), client_id, starts_at, ends_at, block_until, 30, 0 from appointments limit 1$$,
             'permission denied', 'Lucía no puede crear citas sin pasar por las reglas');
select t_err($$update appointments set status = 'done'$$, 'permission denied', 'Lucía no puede cambiar el estado de sus citas');
update salons set name = 'X';  -- la política lo filtra: no cambia nada
select t_ok((select name from salons where slug = 'hg') = 'H&G', 'Lucía no puede cambiar la peluquería');
select t_ok((select count(*) from salon_admins) = 0, 'Lucía no es admin');
select t_err($$select salon_reject(current_setting('t.cita_lucia')::uuid, 'x')$$, 'no encontrada', 'Lucía no puede usar las funciones de la peluquera');
reset role;

-- ───────── Carmen ─────────
select t_as('00000000-0000-0000-0000-000000000003');
select t_err($$select book_appointment(t_salon(), array[t_svc('Corte mujer')], t_ts('t.mar', '09:30'))$$,
             'ya no está libre', 'Carmen no puede reservar el mismo hueco');
select t_err($$select book_appointment(t_salon(), array[t_svc('Corte mujer')], t_ts('t.mar', '10:15'))$$,
             'ya no está libre', 'tampoco pisando el margen de 10 min (10:15 con la anterior hasta 10:30+10)');
select set_config('t.cita_carmen', book_appointment(t_salon(), array[t_svc('Corte mujer')], t_ts('t.mar', '10:45'))::text, false);
select t_ok(true, 'Carmen reserva a las 10:45');
select t_ok((select count(*) from appointments) = 1, 'Carmen solo ve su cita');
select t_err($$select cancel_appointment(current_setting('t.cita_lucia')::uuid)$$, 'no encontrada', 'Carmen no puede cancelar la cita de Lucía');
reset role;

-- ───────── La peluquera ─────────
select t_as('00000000-0000-0000-0000-000000000001');
select t_ok((select count(*) from appointments) = 2, 'la peluquera ve todas las citas');
select t_ok((select count(*) from clients) = 2, 'la peluquera ve las fichas');
select t_ok((select count(*) from notifications where audience = 'salon' and kind = 'booked') = 2, 'la peluquera tiene 2 avisos de reserva nueva');
update clients set private_notes = 'Tinte 6.1 + 20 vol' where name = 'Carmen';
select t_ok((select private_notes from clients where name = 'Carmen') <> '', 'la peluquera guarda notas privadas');

select t_err($$select salon_change(current_setting('t.cita_lucia')::uuid, t_ts('t.mar', '10:30'))$$, 'ocupado', 'cambiar a una hora ocupada falla');
select salon_change(current_setting('t.cita_lucia')::uuid, t_ts('t.mar', '16:00'));
select t_ok((select status = 'change_pending' and changed_by_salon and prev_starts_at = t_ts('t.mar', '09:30') and starts_at = t_ts('t.mar', '16:00')
               from appointments where id = current_setting('t.cita_lucia')::uuid), 'cambio: la cita queda pendiente de que Lucía acepte, con la hora anterior');
select salon_reject(current_setting('t.cita_carmen')::uuid, 'Ese día cerramos antes por formación');
select t_ok((select status = 'rejected' from appointments where id = current_setting('t.cita_carmen')::uuid), 'rechazo: la cita de Carmen queda rechazada');
select t_ok((select count(*) from notifications where audience = 'client') = 0, 'la peluquera no ve los avisos de las clientas');

-- Cita a mano para una clienta que llama por teléfono (sin app) y dentro de 3 horas para Lucía
select set_config('t.cita_pilar', salon_create(t_salon(), null, 'Pilar Ortega', '600 111 222', array[t_svc('Recogido de fiesta')], t_ts('t.mar', '18:30'), 'Boda el sábado')::text, false);
select t_ok((select phone = '+34600111222' and user_id is null from clients where name = 'Pilar Ortega'), 'cita a mano: crea la ficha de Pilar con su teléfono');
select set_config('t.cita_pronto', salon_create(t_salon(), (select client_id from appointments where id = current_setting('t.cita_lucia')::uuid),
  null, null, array[t_svc('Matiz')], date_trunc('minute', now()) + interval '3 hours')::text, false);
select t_ok(true, 'la peluquera puede dar una cita fuera de los huecos normales (dentro de 3 h)');
reset role;

-- ───────── Lucía ve el aviso y acepta ─────────
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from notifications where kind = 'changed' and sms_status = 'pending' and body like 'Antes: martes%Ahora: martes%16:00%') = 1,
            'Lucía tiene el aviso del cambio (antes → ahora) y se manda por SMS');
select t_ok((select count(*) from notifications where kind = 'booked_by_salon') = 1, 'Lucía tiene el aviso de la cita que le dio la peluquera');
select accept_change(current_setting('t.cita_lucia')::uuid);
select t_ok((select status = 'confirmed' and changed_by_salon from appointments where id = current_setting('t.cita_lucia')::uuid), 'Lucía acepta el cambio');
select t_err($$select cancel_appointment(current_setting('t.cita_pronto')::uuid)$$, 'menos de 24 h', 'Lucía no puede cancelar con menos de 24 h');
select t_err($$select reschedule_appointment(current_setting('t.cita_pronto')::uuid, array[t_svc('Matiz')], t_ts('t.mar2', '10:00'))$$,
             'menos de 24 h', 'ni cambiarla');
select reschedule_appointment(current_setting('t.cita_lucia')::uuid, array[t_svc('Corte mujer')], t_ts('t.mar', '09:30'));
select t_ok((select starts_at = t_ts('t.mar', '09:30') and minutes = 30 and not changed_by_salon from appointments where id = current_setting('t.cita_lucia')::uuid),
            'Lucía cambia su cita (hora y servicios)');
select mark_notifications_read();
select t_ok((select count(*) from notifications where read_at is null) = 0, 'Lucía marca sus avisos como leídos');
reset role;

-- ───────── Carmen ve el rechazo y el hueco queda libre ─────────
select t_as('00000000-0000-0000-0000-000000000003');
select t_ok((select count(*) from notifications where kind = 'rejected' and body like '%Motivo: Ese día cerramos antes por formación%') = 1,
            'Carmen recibe el rechazo con el motivo');
select t_ok(exists (select 1 from available_slots(t_salon(), array[t_svc('Corte mujer')], current_setting('t.mar')::date, 1) where starts_at = t_ts('t.mar', '10:45')),
            'el hueco rechazado vuelve a estar libre');
select set_config('t.cita_carmen2', book_appointment(t_salon(), array[t_svc('Corte mujer')], t_ts('t.mar', '10:45'))::text, false);
select book_appointment(t_salon(), array[t_svc('Matiz')], t_ts('t.mar2', '10:00'));
select book_appointment(t_salon(), array[t_svc('Matiz')], t_ts('t.mar2', '11:00'));
select t_err($$select book_appointment(t_salon(), array[t_svc('Matiz')], t_ts('t.mar2', '12:00'))$$, 'Ya tienes 3 citas', 'como máximo 3 citas pendientes por clienta');
reset role;

-- ───────── Atendida / no se presentó, recordatorios, borrar cuenta ─────────
select t_as('00000000-0000-0000-0000-000000000001');
select salon_set_status(current_setting('t.cita_carmen2')::uuid, 'no_show');
select t_ok((select no_shows = 1 from clients where name = 'Carmen'), 'no se presentó: suma 1 en la ficha');
select salon_set_status(current_setting('t.cita_carmen2')::uuid, 'confirmed');
select t_ok((select no_shows = 0 from clients where name = 'Carmen'), 'deshacer «no se presentó» lo resta');
reset role;

update appointments set created_at = now() - interval '1 day' where id = current_setting('t.cita_pronto')::uuid;
select t_ok(queue_reminders() = 1, 'recordatorio: se prepara para la cita de dentro de 3 h');
select t_ok(queue_reminders() = 0, 'recordatorio: no se repite');
select t_ok((select sms_status = 'pending' and body like 'Te esperamos en H&G el %' from notifications where kind = 'reminder'), 'recordatorio: texto y SMS');

select t_as('00000000-0000-0000-0000-000000000003');
select delete_my_account();
reset role;
select t_ok(not exists (select 1 from clients where name = 'Carmen') and not exists (select 1 from auth.users where phone = '34600000003'),
            'borrar la cuenta borra la ficha, las citas y el usuario');
select t_ok((select count(*) from appointments where status = 'confirmed' and starts_at = t_ts('t.mar', '10:45')) = 0, 'y su hueco queda libre');

-- Nadie puede llamar a las funciones internas (crearían avisos y SMS)
select t_as('00000000-0000-0000-0000-000000000002');
select t_err($$select _notify(current_setting('t.cita_lucia')::uuid, 'client', 'changed', 'x', 'x', true)$$, 'permission denied', 'una clienta no puede crear avisos ni SMS');
select t_err($$select queue_reminders()$$, 'permission denied', 'ni lanzar recordatorios');
reset role;

-- Eliminar una cita (peluquera): la clienta recibe el aviso y el aviso se conserva
select t_as('00000000-0000-0000-0000-000000000002');
select t_err($$select salon_delete(current_setting('t.cita_lucia')::uuid, 'x')$$, 'no encontrada', 'una clienta no puede eliminar citas');
reset role;
select t_as('00000000-0000-0000-0000-000000000001');
select salon_delete(current_setting('t.cita_lucia')::uuid, 'Error al apuntarla');
select t_ok(not exists (select 1 from appointments where id = current_setting('t.cita_lucia')::uuid), 'la peluquera elimina una cita');
reset role;
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from notifications where title like '%ha anulado tu cita' and body like '%Motivo: Error al apuntarla%' and sms_status = 'pending') = 1,
            'Lucía recibe el aviso de la cita anulada (también por SMS)');
reset role;

-- Identificadores de iPhone para los avisos push
select t_as('00000000-0000-0000-0000-000000000002');
select save_push_token(repeat('ab', 32));
select t_ok((select count(*) from push_tokens) = 1, 'Lucía guarda el identificador de su iPhone');
select t_err($$select save_push_token('no es un token')$$, 'no válido', 'un identificador inventado se rechaza');
select t_err($$insert into push_tokens (token, user_id) values (repeat('cd', 32), '00000000-0000-0000-0000-000000000001')$$, 'permission denied', 'no se pueden guardar identificadores a nombre de otra persona');
reset role;
select t_as('00000000-0000-0000-0000-000000000001');
select save_push_token(repeat('ab', 32));
select t_ok((select count(*) from push_tokens) = 1, 'si el iPhone cambia de cuenta, el identificador pasa a la nueva');
reset role;
select t_as('00000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from push_tokens) = 0, 'y la anterior ya no lo tiene');
reset role;

-- Anónimos: ven la peluquería y sus servicios, nada más
set role anon;
select t_ok((select count(*) from services) = 10, 'sin sesión se ven los servicios');
select t_err($$select count(*) from appointments$$, 'permission denied', 'sin sesión no se ven citas');
select t_err($$select available_slots(t_salon(), array[t_svc('Matiz')], current_date, 1)$$, 'permission denied', 'sin sesión no se piden huecos');
reset role;
