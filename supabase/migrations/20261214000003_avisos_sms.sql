-- Beauty Date · llamada a la función «avisos» (SMS) al crearse un aviso pendiente de SMS
-- Necesita la extensión pg_net (Database → Extensions) y dos valores guardados en Vault (Project Settings → Vault):
--   bd_functions_url   = https://<proyecto>.supabase.co/functions/v1/avisos
--   bd_webhook_secret  = el mismo valor que el secreto WEBHOOK_SECRET de la función
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net no disponible (solo en pruebas locales)'; end $$;

create or replace function public._call_avisos() returns trigger
language plpgsql security definer set search_path = public, vault, net as $$
declare u text; s text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'bd_functions_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'bd_webhook_secret';
  if u is null or s is null then return new; end if;  -- sin configurar: el aviso queda en la app, sin SMS
  perform net.http_post(url := u, body := jsonb_build_object('record', jsonb_build_object('id', new.id)),
                        headers := jsonb_build_object('Content-Type', 'application/json', 'x-bd-secret', s));
  return new;
end $$;
revoke execute on function public._call_avisos() from public, anon, authenticated;

create trigger notifications_sms after insert on public.notifications
  for each row when (new.sms_status = 'pending') execute function public._call_avisos();
