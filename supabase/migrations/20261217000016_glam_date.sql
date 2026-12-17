-- Beauty Date pasa a llamarse Glam Date (17-12-2026): textos de los avisos y mensajes del servidor.
-- Se rehacen las dos funciones con el nombre nuevo (mismo código; create or replace conserva los permisos).
do $$
declare f regprocedure; d text;
begin
  foreach f in array array['public.create_salon(text,text,text,text,text)'::regprocedure, 'public.platform_set_salon_status(uuid,text)'::regprocedure] loop
    d := pg_get_functiondef(f);
    execute replace(replace(d, 'Glamour Date', 'Glam Date'), 'Beauty Date', 'Glam Date');  -- en el servidor ya ponía «Glamour Date» (nombre de un rato)
  end loop;
end $$;
