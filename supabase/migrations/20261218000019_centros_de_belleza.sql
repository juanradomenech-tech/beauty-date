-- Glam Date · 19 · Para cualquier centro de belleza
-- 1) Tipos nuevos con sus servicios de partida: Pestañas y cejas, Depilación, Masajes y spa, Maquillaje.
--    COPIA en src/lib/plantillas.ts (la prueba plantillas.test.ts comprueba que coinciden con ESTE archivo).
-- 2) Los mensajes y avisos dicen «centro» en lugar de «peluquería».
--    Menos «Peluquería no encontrada»: la app 1.0 lo reconoce por el texto («no encontrada»). Se cambiará cuando todas lleven la 1.1.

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
    ('Uñas', 7, 'Pedicura con semipermanente', 'Pies', 60, 32, false),
    ('Pestañas y cejas', 1, 'Lifting de pestañas', 'Pestañas', 60, 35, false),
    ('Pestañas y cejas', 2, 'Extensiones pelo a pelo', 'Pestañas', 120, 60, true),
    ('Pestañas y cejas', 3, 'Relleno de extensiones', 'Pestañas', 60, 35, false),
    ('Pestañas y cejas', 4, 'Tinte de pestañas', 'Pestañas', 20, 12, false),
    ('Pestañas y cejas', 5, 'Diseño de cejas', 'Cejas', 20, 10, false),
    ('Pestañas y cejas', 6, 'Laminado de cejas', 'Cejas', 45, 30, false),
    ('Pestañas y cejas', 7, 'Tinte de cejas', 'Cejas', 15, 8, false),
    ('Depilación', 1, 'Piernas completas', 'Cera', 45, 25, false),
    ('Depilación', 2, 'Medias piernas', 'Cera', 30, 15, false),
    ('Depilación', 3, 'Ingles', 'Cera', 20, 12, false),
    ('Depilación', 4, 'Axilas', 'Cera', 15, 8, false),
    ('Depilación', 5, 'Labio superior', 'Cera', 10, 5, false),
    ('Depilación', 6, 'Láser · axilas', 'Láser', 20, 30, true),
    ('Depilación', 7, 'Láser · piernas completas', 'Láser', 60, 90, true),
    ('Masajes y spa', 1, 'Masaje relajante', 'Masajes', 60, 45, false),
    ('Masajes y spa', 2, 'Masaje descontracturante', 'Masajes', 60, 50, false),
    ('Masajes y spa', 3, 'Masaje de espalda', 'Masajes', 30, 28, false),
    ('Masajes y spa', 4, 'Drenaje linfático', 'Masajes', 60, 50, false),
    ('Masajes y spa', 5, 'Circuito spa', 'Spa', 90, 30, false),
    ('Masajes y spa', 6, 'Ritual corporal', 'Spa', 90, 70, true),
    ('Maquillaje', 1, 'Maquillaje de día', 'Maquillaje', 45, 30, false),
    ('Maquillaje', 2, 'Maquillaje de fiesta', 'Maquillaje', 60, 45, false),
    ('Maquillaje', 3, 'Maquillaje de novia', 'Novias', 90, 120, true),
    ('Maquillaje', 4, 'Prueba de novia', 'Novias', 60, 50, false),
    ('Maquillaje', 5, 'Clase de automaquillaje', 'Clases', 90, 50, false)
  ), k as (select case when exists (select 1 from t where t.kind = p_kind) then p_kind else 'Peluquería' end as kind)
  select t.name, t.category, t.minutes, t.euros * 100, t.price_from, t.pos
    from t, k where t.kind = k.kind
   order by t.pos
$$;
revoke execute on function public._plantilla_servicios(text) from public, anon, authenticated;

-- Mensajes: se reescriben las funciones que los llevan (create or replace conserva los permisos)
do $$
declare
  f record; d text; r text[];
  reps text[][] := array[
    array['Solo la peluquera puede activar la suscripción de su peluquería', 'Solo quien administra el centro puede activar su suscripción'],
    array['Esa suscripción ya está en otra peluquería', 'Esa suscripción ya está en otro centro'],
    array['Esta peluquería aún no admite reservas', 'Este centro aún no admite reservas'],
    array['Esta peluquería no admite reservas ahora mismo', 'Este centro no admite reservas ahora mismo'],
    array['llama a la peluquería', 'llama al centro'],
    array['dar de alta tu peluquería', 'dar de alta tu centro'],
    array['Escribe el nombre de la peluquería', 'Escribe el nombre del centro'],
    array['Escribe el teléfono de la peluquería', 'Escribe el teléfono del centro'],
    array['Ya has dado de alta 3 peluquerías', 'Ya has dado de alta 3 centros'],
    array['Peluquería nueva por aprobar', 'Centro nuevo por aprobar'],
    array['Tu peluquería ya está en Glam Date', 'Tu centro ya está en Glam Date'],
    array['Tu peluquería está en pausa', 'Tu centro está en pausa']
  ];
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f' and p.proname <> '_plantilla_servicios'
              and pg_get_functiondef(p.oid) ~ 'eluquer' loop
    d := pg_get_functiondef(f.oid);
    foreach r slice 1 in array reps loop
      d := replace(d, r[1], r[2]);
    end loop;
    execute d;
  end loop;
end $$;
