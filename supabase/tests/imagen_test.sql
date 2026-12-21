-- Glam Date · imagen de los servicios (migración 23), después de las demás pruebas (usa sus ayudas)
\set QUIET on
set client_min_messages = notice;
reset role;

-- Mismos casos que src/lib/__tests__/ilustraciones.test.ts
select t_ok(_ilu_servicio(n, c) is not distinct from e, format('«%s» (%s) → %s', n, c, coalesce(e, 'nada')))
from (values
  ('Corte caballero', 'Corte', 'ilu:corte'), ('Arreglo de flequillo', 'Corte', 'ilu:corte'), ('Tinte de raíz', 'Color', 'ilu:tinte'),
  ('Mechas', 'Color', 'ilu:mechas'), ('Matiz', 'Color', 'ilu:tinte'), ('Lavar y peinar', 'Peinado', 'ilu:secador'),
  ('Recogido', 'Peinado', 'ilu:recogido'), ('Alisado de keratina', 'Tratamiento', 'ilu:tratamiento'),
  ('Corte y barba', 'Barba', 'ilu:barba'), ('Afeitado clásico', 'Barba', 'ilu:navaja'), ('Afeitado', 'Otros', 'ilu:navaja'),
  ('Tinte de barba', 'Color', 'ilu:barba'), ('Diseño de cejas', 'Facial', 'ilu:cejas'), ('Limpieza facial', 'Facial', 'ilu:facial'),
  ('Depilación de labio', 'Depilación', 'ilu:cera'), ('Láser · piernas completas', 'Láser', 'ilu:laser'),
  ('Manicura', 'Manos y pies', 'ilu:manicura'), ('Pedicura con semipermanente', 'Pies', 'ilu:pedicura'),
  ('Tinte de pestañas', 'Pestañas', 'ilu:pestanas'), ('Relleno de extensiones', 'Pestañas', 'ilu:pestanas'),
  ('Drenaje linfático', 'Masajes', 'ilu:masaje'), ('Circuito spa', 'Spa', 'ilu:spa'), ('Ritual corporal', 'Spa', 'ilu:spa'),
  ('Maquillaje de novia', 'Novias', 'ilu:novia'), ('Clase de automaquillaje', 'Clases', 'ilu:maquillaje'),
  ('Bono regalo', 'Otros', null)
) v(n, c, e);

select t_ok(not exists (select 1 from unnest(array['Peluquería', 'Barbería', 'Centro de estética', 'Uñas', 'Pestañas y cejas', 'Depilación', 'Masajes y spa', 'Maquillaje']) k,
                         lateral _plantilla_servicios(k) p where _ilu_servicio(p.name, p.category) is null),
            'todos los servicios de partida tienen ilustración');

-- Al crear un servicio sin imagen se pone la suya; si trae foto o se le quita después, se respeta
select t_ok(not exists (select 1 from services where image_url is null and _ilu_servicio(name, category) is not null), 'los servicios que ya había tienen la suya');
select t_as('00000000-0000-0000-0000-000000000001');
insert into services (salon_id, name, category, minutes, price_cents) values (t_salon(), 'Balayage', 'Color', 120, 9000);
select t_ok((select image_url = 'ilu:mechas' from services where name = 'Balayage'), 'un servicio nuevo del centro recibe la ilustración que toca');
insert into services (salon_id, name, category, minutes, price_cents, image_url) values (t_salon(), 'Corte con foto', 'Corte', 30, 1800, 'https://example.com/a.jpg');
select t_ok((select image_url = 'https://example.com/a.jpg' from services where name = 'Corte con foto'), 'con foto propia, se queda la foto');
update services set image_url = null where name = 'Balayage';
select t_ok((select image_url is null from services where name = 'Balayage'), 'y si el centro la quita, queda sin imagen');
select t_err($$update services set image_url = 'javascript:alert(1)' where name = 'Balayage'$$, 'services_image_url_check', 'solo fotos https o ilustraciones de la app');
delete from services where name in ('Balayage', 'Corte con foto');
reset role;
