-- Beauty Date · datos iniciales de la peluquería H&G
-- Servicios, precios, duraciones y horario son DE EJEMPLO: cámbialos con los de H&G (o luego desde el panel).
-- Ejecutar una vez en el SQL Editor, después de las migraciones.
with s as (
  insert into public.salons (slug, name, banner_eyebrow, banner_title, banner_text)
  values ('hg', 'H&G', 'Navidad en H&G', 'Peinados de fiesta', 'Recogidos y ondas para las cenas de diciembre.')
  returning id
), hours as (
  insert into public.opening_hours (salon_id, weekday, opens, closes)
  select s.id, d, o::time, c::time from s,
    (values (2,'09:30','14:00'),(2,'16:00','20:00'),(3,'09:30','14:00'),(3,'16:00','20:00'),
            (4,'09:30','14:00'),(4,'16:00','20:00'),(5,'09:30','14:00'),(5,'16:00','20:00'),(6,'09:00','14:00')) v(d,o,c)
  returning 1
)
insert into public.services (salon_id, name, category, minutes, price_cents, position)
select s.id, n, cat, m, p * 100, pos from s,
  (values ('Corte mujer','Corte',30,18,1),('Corte caballero','Corte',20,12,2),('Arreglo de flequillo','Corte',10,5,3),
          ('Tinte de raíz','Color',60,32,4),('Mechas','Color',90,55,5),('Matiz','Color',20,15,6),
          ('Lavar y peinar','Peinado',30,15,7),('Recogido de fiesta','Peinado',45,30,8),
          ('Hidratación','Tratamiento',20,12,9),('Alisado de keratina','Tratamiento',120,90,10)) v(n,cat,m,p,pos);

-- Dar acceso al panel a la peluquera (cuando ya se haya registrado en la app con su móvil).
-- Cambia 34600000000 por su número, sin el «+»:
-- insert into public.salon_admins (salon_id, user_id)
-- select s.id, u.id from public.salons s, auth.users u where s.slug = 'hg' and u.phone = '34600000000';
