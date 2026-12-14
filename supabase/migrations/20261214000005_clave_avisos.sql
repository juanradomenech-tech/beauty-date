-- Beauty Date · clave compartida entre la base de datos y la función «avisos», generada aquí y guardada en Vault
-- (nadie tiene que copiarla). bd_functions_url se guarda aparte con la dirección del proyecto.
create or replace function public._bd_webhook_secret() returns text
language sql stable security definer set search_path = vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'bd_webhook_secret'
$$;
revoke execute on function public._bd_webhook_secret() from public, anon, authenticated;
grant execute on function public._bd_webhook_secret() to service_role;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'bd_webhook_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'bd_webhook_secret', 'Clave de la cabecera x-bd-secret para la función avisos');
  end if;
end $$;
