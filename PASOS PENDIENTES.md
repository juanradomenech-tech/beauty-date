# Beauty Date · pasos pendientes de Juanra (14-12-2026)

La web está hecha y probada en modo demostración. Para que funcione de verdad, con SMS y datos reales:

## 1. GitHub (2 min)
- Crea el repositorio **vacío** `juanradomenech-tech/beauty-date` (sin README).
  - Para publicarlo gratis en GitHub Pages tiene que ser **público**, como QuedApp (en el código no hay ninguna clave secreta). Si lo quieres privado, hace falta GitHub Pro.
- Avísame y subo el código.

## 2. Supabase (15 min)
1. Proyecto nuevo «beauty-date», región **Europa (Frankfurt)**.
2. *Database → Extensions*: activa **pg_cron** y **pg_net**.
3. *SQL Editor*: ejecuta en orden `supabase/migrations/20261214000001_esquema.sql`, `…0002_cron.sql`, `…0003_avisos_sms.sql` y después `supabase/seed/hg.sql`.
4. *Authentication → Providers → Phone*: actívalo con **Twilio Verify** (Account SID, Auth Token y el SID del servicio Verify nuevo, paso 3). Añade números de prueba (p. ej. 600 000 201 con código 271828) para ti y para el revisor de Apple.
5. *Project Settings → API*: copia la **Project URL** y la **publishable key**.

## 3. Twilio (10 min, con la cuenta de pago de QuedApp)
1. *Verify → Services → Create*: «Beauty Date», con **Fraud Guard**.
2. Para los avisos (cambio, rechazo, recordatorio): remitente alfanumérico **BeautyDate** (permitido en España) o un Messaging Service.
3. Precio orientativo: unos 0,08 € por SMS en España.

## 4. Función de los SMS (5 min)
```bash
supabase link --project-ref <ref>
supabase functions deploy avisos --no-verify-jwt
supabase secrets set TWILIO_ACCOUNT_SID=… TWILIO_AUTH_TOKEN=… TWILIO_FROM=BeautyDate WEBHOOK_SECRET=<inventa uno largo>
```
En *Project Settings → Vault* crea `bd_functions_url` = `https://<ref>.supabase.co/functions/v1/avisos` y `bd_webhook_secret` = el mismo WEBHOOK_SECRET.
(Si prefieres, me das acceso y lo hago yo.)

## 5. Publicar (5 min)
- En el repo, *Settings → Secrets → Actions*: `BD_PATH` (ruta secreta, p. ej. `bd-7k2m9x`), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- *Settings → Pages*: Source **GitHub Actions**; dominio **beautydate.juanradomenech.com**.
- En el proveedor del dominio: registro **CNAME** `beautydate` → `juanradomenech-tech.github.io`.

## 6. La peluquera
1. Que se registre en la web con su móvil.
2. En el *SQL Editor* (cambia el número, sin «+»):
```sql
insert into public.salon_admins (salon_id, user_id)
select s.id, u.id from public.salons s, auth.users u where s.slug = 'hg' and u.phone = '34600000000';
```
3. Desde su panel: servicios y precios reales, horario, festivos, teléfono y dirección.

## 7. Legal
- Datos de H&G: razón social, NIF, dirección y correo (para `bd-privacidad.html` y `bd-condiciones.html`).
- Firmar el contrato de encargado del tratamiento (H&G responsable, Juanra encargado).
- Publicar las dos páginas en juanradomenech.com (lo hago yo cuando me des los datos).
