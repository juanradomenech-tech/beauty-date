# Beauty Date · pasos pendientes (actualizado 14-12-2026, 12:40)

## Hecho
- ✔ Repositorio `juanradomenech-tech/beauty-date` con el código.
- ✔ Supabase: proyecto **beauty-date** (`okeaxhmypdevwqpyrrnn`, Frankfurt, plan gratuito) con las 6 migraciones, pg_cron (recordatorios), pg_net, datos de ejemplo de H&G y la función **avisos** desplegada. Comprobado en la base de datos real: huecos, doble reserva bloqueada, permisos, y la función rechaza llamadas sin su clave.

## App de iPhone → TestFlight (14-12-2026)
Hecho: proyecto de Xcode (Capacitor, `com.juanradomenech.beautydate`, solo iPhone, en español), icono y arranque, avisos push
(tabla `push_tokens`, la función `avisos` manda push y, si la clienta no tiene la app, SMS), y el workflow
«App de iPhone (TestFlight)» con fastlane match y los certificados de PFP/PM/PH.

1. **Secretos del repo** (*Settings → Secrets → Actions*), los mismos valores que en `personal-health`:
   `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (contenido del .p8), `MATCH_REPO_TOKEN`.
2. **Secretos de Supabase** (*Edge Functions → Secrets*), los mismos que en el proyecto de QuedApp:
   `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`.
3. Lanzar *Actions → App de iPhone (TestFlight) → Run workflow*: registra el identificador con avisos push y su perfil.
   La primera vez fallará al subir si la app aún no existe en App Store Connect.
4. **App Store Connect → Apps → + → Nueva app**: iOS, nombre «Beauty Date» (si está cogido: «Beauty Date H&G»),
   idioma Español (España), identificador `com.juanradomenech.beautydate`, SKU `beautydate-ios`.
5. Volver a lanzar el workflow → la compilación aparece en TestFlight en 10-20 min.

## 1. Twilio (hecho)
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
