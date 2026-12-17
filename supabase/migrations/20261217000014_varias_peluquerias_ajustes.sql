-- Beauty Date · 14 · Ajustes de la 13 (avisos del asesor de seguridad de Supabase)
-- El buscador solo con sesión (en la app se elige peluquería después de entrar) y _plain con search_path fijo
alter function public._plain(text) set search_path = public;
revoke execute on function public.search_salons(text) from anon;
