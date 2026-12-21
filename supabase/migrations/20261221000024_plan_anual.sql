-- Glam Date 1.2 · plan anual de la suscripción (21-12-2026)
-- La función iap ya acepta los dos productos (glamdate.peluqueria.mensual y glamdate.centros.anual) y _iap_apply guarda
-- product_id; aquí el estado de la suscripción dice además qué plan es, para que la app muestre «cada mes» o «cada año».

create or replace function public.salon_billing_status(p_salon uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b salon_billing; enf boolean;
begin
  if not (is_salon_admin(p_salon) or is_platform_admin()) then raise exception 'Sin permiso'; end if;
  select * into b from salon_billing where salon_id = p_salon;
  select enforced into enf from billing_settings where id = 1;
  return jsonb_build_object(
    'free_until', b.free_until, 'paid_until', b.paid_until, 'auto_renew', b.auto_renew, 'environment', b.environment,
    'enforced', coalesce(enf, false), 'product_id', b.product_id,
    'state', case when b.paid_until > now() then 'paid' when b.free_until > now() then 'free' else 'expired' end);
end $$;
revoke execute on function public.salon_billing_status(uuid) from public, anon;
grant execute on function public.salon_billing_status(uuid) to authenticated;
