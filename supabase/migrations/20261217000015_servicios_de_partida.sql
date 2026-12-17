-- Beauty Date · 15 · Servicios de partida al dar de alta una peluquería
-- Para que la peluquera no empiece de cero: los servicios habituales de su tipo, con duración y precio orientativos.
-- COPIA en src/lib/plantillas.ts (la prueba plantillas.test.ts comprueba que coinciden).

create or replace function public._plantilla_servicios(p_kind text)
returns table (name text, category text, minutes int, price_cents int, price_from boolean, pos int)
language sql immutable set search_path = public as $$
  with t (kind, pos, name, category, minutes, euros, price_from) as (values
    ('Peluquería', 1, 'Corte mujer', 'Corte', 30, 18, false),
    ('Peluquería', 2, 'Corte caballero', 'Corte', 20, 12, false),
    ('Peluquería', 3, 'Corte infantil', 'Corte', 20, 10, false),
    ('Peluquería', 4, 'Arreglo de flequillo', 'Corte', 10, 5, false),
    ('Peluquería', 5, 'Tinte de raíz', 'Color', 60, 32, false),
    ('Peluquería', 6, 'Tinte completo', 'Color', 75, 40, true),
    ('Peluquería', 7, 'Mechas', 'Color', 90, 55, true),
    ('Peluquería', 8, 'Matiz', 'Color', 20, 15, false),
    ('Peluquería', 9, 'Lavar y peinar', 'Peinado', 30, 15, false),
    ('Peluquería', 10, 'Recogido', 'Peinado', 45, 30, false),
    ('Peluquería', 11, 'Hidratación', 'Tratamiento', 20, 12, false),
    ('Peluquería', 12, 'Alisado de keratina', 'Tratamiento', 120, 90, true),
    ('Barbería', 1, 'Corte', 'Corte', 30, 14, false),
    ('Barbería', 2, 'Corte degradado', 'Corte', 40, 16, false),
    ('Barbería', 3, 'Corte infantil', 'Corte', 20, 10, false),
    ('Barbería', 4, 'Corte y barba', 'Barba', 45, 20, false),
    ('Barbería', 5, 'Arreglo de barba', 'Barba', 20, 8, false),
    ('Barbería', 6, 'Afeitado clásico', 'Barba', 30, 12, false),
    ('Barbería', 7, 'Tinte de barba', 'Color', 20, 10, false),
    ('Centro de estética', 1, 'Limpieza facial', 'Facial', 60, 40, false),
    ('Centro de estética', 2, 'Higiene facial exprés', 'Facial', 30, 25, false),
    ('Centro de estética', 3, 'Diseño de cejas', 'Facial', 20, 10, false),
    ('Centro de estética', 4, 'Depilación de piernas', 'Depilación', 45, 25, false),
    ('Centro de estética', 5, 'Depilación de axilas', 'Depilación', 15, 8, false),
    ('Centro de estética', 6, 'Depilación de labio', 'Depilación', 10, 5, false),
    ('Centro de estética', 7, 'Masaje relajante', 'Corporal', 60, 45, false),
    ('Centro de estética', 8, 'Manicura', 'Manos y pies', 30, 15, false),
    ('Centro de estética', 9, 'Pedicura', 'Manos y pies', 45, 25, false),
    ('Uñas', 1, 'Manicura', 'Manos', 30, 15, false),
    ('Uñas', 2, 'Esmaltado semipermanente', 'Manos', 45, 22, false),
    ('Uñas', 3, 'Uñas de gel', 'Manos', 90, 40, true),
    ('Uñas', 4, 'Relleno de gel', 'Manos', 60, 30, false),
    ('Uñas', 5, 'Retirada de semipermanente', 'Manos', 20, 8, false),
    ('Uñas', 6, 'Pedicura', 'Pies', 45, 25, false),
    ('Uñas', 7, 'Pedicura con semipermanente', 'Pies', 60, 32, false)
  ), k as (select case when exists (select 1 from t where t.kind = p_kind) then p_kind else 'Peluquería' end as kind)
  select t.name, t.category, t.minutes, t.euros * 100, t.price_from, t.pos
    from t, k where t.kind = k.kind
   order by t.pos
$$;
revoke execute on function public._plantilla_servicios(text) from public, anon, authenticated;

-- Al crear la peluquería desde la app (create_salon), sus servicios de partida
create or replace function public._servicios_de_partida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into services (salon_id, name, category, minutes, price_cents, price_from, position)
  select new.id, p.name, p.category, p.minutes, p.price_cents, p.price_from, p.pos from _plantilla_servicios(new.kind) p;
  return new;
end $$;
revoke execute on function public._servicios_de_partida() from public, anon, authenticated;
-- Solo las que se dan de alta desde la app (las creadas a mano por SQL, como H&G, no)
create trigger salons_servicios_de_partida after insert on public.salons
  for each row when (new.created_by is not null) execute function public._servicios_de_partida();
