-- Beauty Date · foto de cada producto
-- Se guarda en Storage (cubo público «productos», carpeta = id de la peluquería) y en products.image_url la dirección.
-- Solo la peluquera de esa peluquería puede subir, cambiar o borrar fotos; verlas, cualquiera (son fotos de producto).

alter table public.products add column image_url text check (image_url is null or (char_length(image_url) <= 500 and image_url ~ '^https://'));

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'Sin Storage (pruebas locales): solo se añade la columna';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('productos', 'productos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
  execute $p$create policy "bd productos: la peluquera sube fotos" on storage.objects for insert to authenticated
    with check (bucket_id = 'productos' and public.is_salon_admin(((storage.foldername(name))[1])::uuid))$p$;
  execute $p$create policy "bd productos: la peluquera cambia fotos" on storage.objects for update to authenticated
    using (bucket_id = 'productos' and public.is_salon_admin(((storage.foldername(name))[1])::uuid))
    with check (bucket_id = 'productos' and public.is_salon_admin(((storage.foldername(name))[1])::uuid))$p$;
  execute $p$create policy "bd productos: la peluquera borra fotos" on storage.objects for delete to authenticated
    using (bucket_id = 'productos' and public.is_salon_admin(((storage.foldername(name))[1])::uuid))$p$;
end $$;
