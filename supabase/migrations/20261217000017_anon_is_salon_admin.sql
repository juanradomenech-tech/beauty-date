-- Beauty Date · 17 · Sin sesión (al cerrar sesión, en la pantalla de entrada) las políticas de salons, horario y productos
-- llaman a is_salon_admin: tiene que poder ejecutarse (sin sesión devuelve false). Sin esto: «permission denied for function is_salon_admin».
grant execute on function public.is_salon_admin(uuid) to anon;
