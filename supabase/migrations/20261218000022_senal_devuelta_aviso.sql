-- Glam Date · 22 · Al devolverse la señal, la clienta recibe un aviso («Te hemos devuelto la señal»).
-- Y los importes de los avisos con coma decimal (5,40 €).
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array['booked', 'booked_by_salon', 'rescheduled', 'changed',
  'accepted', 'rejected', 'cancelled', 'reminder', 'salon_new', 'salon_approved', 'salon_suspended', 'deposit_refunded']));

create or replace function public._deposit_refunded(p_appt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons;
begin
  update appointments set deposit_status = 'refunded' where id = p_appt and deposit_status is distinct from 'refunded'
  returning * into a;
  if not found then return; end if;
  select * into s from salons where id = a.salon_id;
  perform _notify(a.id, 'client', 'deposit_refunded', 'Te hemos devuelto la señal',
                  replace(to_char(a.deposit_cents / 100.0, 'FM999990.00'), '.', ',') || ' € de tu cita del ' || fmt_es(a.starts_at, s.timezone)
                  || ' en ' || s.name || '. Llegará a tu tarjeta en unos días.', false);
end $$;
revoke execute on function public._deposit_refunded(uuid) from public, anon, authenticated;
grant execute on function public._deposit_refunded(uuid) to service_role;

create or replace function public._deposit_paid(p_appt uuid, p_session text, p_intent text, p_amount int) returns text
language plpgsql security definer set search_path = public as $$
declare a appointments; s salons; c clients;
begin
  select * into a from appointments where id = p_appt for update;
  if not found then return 'no_existe'; end if;
  if a.deposit_status in ('paid', 'refund_pending', 'refunded', 'refund_failed') then
    -- Pagó dos veces (dos páginas de pago abiertas): el segundo pago se devuelve
    if p_intent is not null and p_intent is distinct from a.stripe_payment_intent then
      insert into deposit_refunds (appointment_id, salon_id, stripe_account, payment_intent, amount_cents)
      select a.id, a.salon_id, sp.stripe_account_id, p_intent, coalesce(p_amount, a.deposit_cents)
        from salon_payments sp where sp.salon_id = a.salon_id and sp.stripe_account_id is not null
      on conflict (payment_intent) do nothing;
      perform _call_pagos();
      return 'duplicado';
    end if;
    return 'ya';
  end if;
  select * into s from salons where id = a.salon_id;
  select * into c from clients where id = a.client_id;
  if a.status = 'pending_payment' then
    update appointments set status = 'confirmed', deposit_status = 'paid', deposit_paid_at = now(), hold_until = null,
           stripe_session_id = p_session, stripe_payment_intent = p_intent,
           deposit_cents = coalesce(p_amount, deposit_cents), updated_at = now()
     where id = a.id;
    perform _notify(a.id, 'salon', 'booked', 'Reserva nueva · señal pagada',
                    c.name || ' · ' || fmt_es(a.starts_at, s.timezone) || ' · ' || _services_text(a.id)
                    || ' · señal ' || replace(to_char(coalesce(p_amount, a.deposit_cents) / 100.0, 'FM999990.00'), '.', ',') || ' €', false);
    return 'confirmada';
  end if;
  -- Pagó tarde (la cita ya se había anulado): se le devuelve
  update appointments set deposit_status = 'paid', deposit_paid_at = now(), stripe_session_id = p_session,
         stripe_payment_intent = p_intent, deposit_cents = coalesce(p_amount, deposit_cents) where id = a.id;
  update appointments set deposit_status = 'refund_pending' where id = a.id;
  return 'devolver';
end $$;
revoke execute on function public._deposit_paid(uuid, text, text, int) from public, anon, authenticated;
