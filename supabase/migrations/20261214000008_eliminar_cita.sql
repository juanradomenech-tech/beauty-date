-- Beauty Date · la peluquera puede eliminar una cita (por ejemplo, una creada por error).
-- Si la cita estaba activa y aún no ha pasado, antes se avisa a la clienta (en la app y, si hace falta, por SMS).
-- Los avisos ya enviados se conservan aunque la cita se borre.

alter table public.notifications drop constraint notifications_appointment_id_fkey;
alter table public.notifications add constraint notifications_appointment_id_fkey
  foreign key (appointment_id) references public.appointments(id) on delete set null;

create or replace function public.salon_delete(p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons;
begin
  a := _admin_appt(p_id);
  select * into s from salons where id = a.salon_id;
  if a.status in ('confirmed', 'change_pending') and a.starts_at > now() then
    perform _notify(a.id, 'client', 'rejected', s.name || ' ha anulado tu cita',
                    'Tu cita del ' || fmt_es(a.starts_at, s.timezone) || ' se ha anulado.'
                    || coalesce(' Motivo: ' || nullif(trim(p_reason), '') || '.', '') || ' Puedes reservar otra hora en la app.', true);
  end if;
  if a.status = 'no_show' then
    update clients set no_shows = greatest(no_shows - 1, 0) where id = a.client_id;
  end if;
  delete from appointments where id = a.id;
end $$;
revoke execute on function public.salon_delete(uuid, text) from public, anon, authenticated;
grant execute on function public.salon_delete(uuid, text) to authenticated;
