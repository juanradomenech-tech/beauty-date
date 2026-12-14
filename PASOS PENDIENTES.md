# Beauty Date · pasos pendientes (actualizado 14-12-2026, 12:40)

## Hecho
- ✔ Repositorio `juanradomenech-tech/beauty-date` con el código.
- ✔ Supabase: proyecto **beauty-date** (`okeaxhmypdevwqpyrrnn`, Frankfurt, plan gratuito) con las 6 migraciones, pg_cron (recordatorios), pg_net, datos de ejemplo de H&G y la función **avisos** desplegada. Comprobado en la base de datos real: huecos, doble reserva bloqueada, permisos, y la función rechaza llamadas sin su clave.

## 1. Twilio (10 min, con la cuenta de pago de QuedApp)
1. *Verify → Services → Create*: «Beauty Date», con **Fraud Guard**. Apunta su **Service SID** (empieza por VA).
2. Remitente de los avisos: **BeautyDate** (alfanumérico, permitido en España). Unos 0,08 € por SMS.

## 2. Supabase: inicio de sesión por SMS (5 min)
*Authentication → Sign In / Providers → Phone*: actívalo con **Twilio Verify**: Account SID, Auth Token y el Service SID del paso 1.
Añade números de prueba (p. ej. `34600000201=271828`) para ti y para el revisor de Apple.

## 3. Supabase: secretos de la función de los SMS (2 min)
*Edge Functions → Secrets*: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_FROM` = `BeautyDate`.

## 4. GitHub: publicar (5 min)
*Settings → Secrets and variables → Actions → New repository secret*:
- `VITE_SUPABASE_URL` = `https://okeaxhmypdevwqpyrrnn.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = `sb_publishable_tVr1uyb-I7tHCEZ5NQKwaQ_bGcixLNy` (clave publicable: es pública por diseño)
- `BD_PATH` = una ruta secreta que inventes, p. ej. `bd-7k2m9x`

*Settings → Pages*: Source **GitHub Actions**; Custom domain **beautydate.juanradomenech.com**.
En el proveedor del dominio: registro **CNAME** `beautydate` → `juanradomenech-tech.github.io`.
Después, *Actions → Publicar Beauty Date → Run workflow*.

## 5. La peluquera
1. Que se registre en la web con su móvil.
2. Dime su número y le doy acceso al panel (o en el SQL Editor, cambiando el número, sin «+»):
```sql
insert into public.salon_admins (salon_id, user_id)
select s.id, u.id from public.salons s, auth.users u where s.slug = 'hg' and u.phone = '34600000000';
```
3. Desde su panel: servicios y precios reales, horario, festivos, teléfono y dirección.

## 6. Legal
- Datos de H&G (razón social, NIF, dirección, correo) para `bd-privacidad.html` y `bd-condiciones.html`.
- Contrato de encargado del tratamiento (H&G responsable, Juanra encargado).
- Publicar las dos páginas en juanradomenech.com.
