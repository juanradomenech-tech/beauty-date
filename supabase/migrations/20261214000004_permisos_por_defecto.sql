-- Beauty Date · lo que se cree en adelante en «public» no da permisos a anon ni a authenticated sin pedirlo
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
