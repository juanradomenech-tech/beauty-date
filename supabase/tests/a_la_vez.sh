#!/usr/bin/env bash
# Dos sesiones reservan el mismo hueco a la vez. La primera retiene su transacción 2 s;
# la segunda pasa la comprobación previa, espera en la restricción y debe fallar con «ya no está libre».
set -uo pipefail
P="$1"
SQL='select set_config($$request.jwt.claim.sub$$, (select id::text from auth.users where phone = $$%s$$), false);
set role authenticated;
begin;
select book_appointment((select id from salons where slug=$$hg$$), array[(select id from services where name=$$Corte mujer$$ and salon_id=(select id from salons where slug=$$hg$$))],
  ((current_setting($$t.jue$$))::date + time $$17:00$$) at time zone $$Europe/Madrid$$);
select pg_sleep(%s);
commit;'
PRE="select set_config('t.jue', (select d::date::text from generate_series(current_date + 3, current_date + 10, interval '1 day') d where extract(isodow from d) = 4 limit 1), false);"
( $P -c "$PRE" -c "$(printf "$SQL" 34600000004 2)" >/tmp/bd_a.out 2>&1; echo $? >/tmp/bd_a.rc ) &
sleep 0.5
$P -c "$PRE" -c "$(printf "$SQL" 34600000005 0)" >/tmp/bd_b.out 2>&1; echo $? >/tmp/bd_b.rc
wait
if [ "$(cat /tmp/bd_a.rc)" = 0 ] && [ "$(cat /tmp/bd_b.rc)" != 0 ] && grep -q "ya no está libre" /tmp/bd_b.out; then
  echo "ok · a la vez: la primera reserva y la segunda recibe «Ese hueco ya no está libre»"
else
  echo "FALLO · a la vez"; cat /tmp/bd_a.out /tmp/bd_b.out; exit 1
fi
n=$($P -tA -c "select count(*) from appointments a join appointment_services s on s.appointment_id=a.id where a.status='confirmed' and (a.starts_at at time zone 'Europe/Madrid')::time = '17:00' and extract(isodow from a.starts_at at time zone 'Europe/Madrid') = 4")
[ "$n" = 1 ] && echo "ok · a la vez: queda una sola cita en ese hueco" || { echo "FALLO · hay $n citas"; exit 1; }
