# Beauty Date (BD) · reservas para la peluquería H&G

App para que las clientas reserven en la peluquería: eligen uno o varios servicios (la duración y el precio se suman), un hueco libre y la cita queda confirmada al momento. La peluquera tiene un panel con la agenda y puede cambiar o rechazar citas; la clienta recibe el aviso en la app y, si hace falta, por SMS.

```
beauty-date/
├─ src/                     Web (Vite + React + TypeScript), móvil primero
│  ├─ screens/client/       App de la clienta: entrar con SMS, inicio, servicios, día y hora, resumen, mis citas, avisos, cuenta
│  ├─ screens/admin/        Panel de la peluquera (/#/panel): agenda, avisos, clientas, servicios, horario, resumen, ajustes
│  └─ lib/                  live.ts (Supabase), demo.ts (modo demostración), slots.ts, format.ts
├─ supabase/
│  ├─ migrations/           Esquema, reglas (RLS) y funciones · tareas programadas · llamada a los SMS
│  ├─ functions/avisos/     Edge Function que manda los avisos por SMS (Twilio)
│  ├─ seed/hg.sql           Datos iniciales de H&G (de ejemplo: cambiarlos)
│  └─ tests/                54 comprobaciones en un Postgres local (incluida «dos reservas a la vez»)
├─ legal/                   bd-privacidad.html y bd-condiciones.html (se publican en juanradomenech.com)
└─ .github/workflows/       Publicación en GitHub Pages
```

## Reglas (todas se comprueban en la base de datos)
- **Huecos**: cada 15 min dentro del horario; la cita debe terminar antes del cierre de esa franja; 10 min de margen entre citas; entre 2 h y 60 días de antelación; sin festivos ni bloqueos. Todo configurable en *Panel → Ajustes*.
- **Sin solapes**: restricción de exclusión en `appointments` (`sin_solapes`). Si dos clientas reservan el mismo hueco a la vez, la segunda recibe «Ese hueco ya no está libre».
- **Clienta**: ve solo sus citas; cambia o cancela hasta 24 h antes; máximo 3 citas pendientes; nunca ve las notas privadas de la peluquera.
- **Peluquera** (tabla `salon_admins`, solo se da por SQL): cambia (la cita queda *pendiente* hasta que la clienta acepta o cancela), rechaza con motivo, marca atendida / no se presentó, crea citas a mano (también fuera de horario: solo se comprueba que no pisen otra).
- **Avisos**: tabla `notifications`. A la clienta: cambio, rechazo y recordatorio (también por SMS). A la peluquería: reserva nueva, cambio, cancelación y cambio aceptado.
- **Recordatorio**: `queue_reminders()` cada 15 min con pg_cron, 24 h antes.
- **Borrar cuenta**: `delete_my_account()` borra perfil, fichas, citas y avisos.
- **Varias peluquerías**: cada peluquera da de alta la suya (queda pendiente hasta que Juanra la aprueba en `#/plataforma`); la clienta la busca por nombre, pueblo o código, o entra con su enlace `#/p/<código>` (y su QR, en Ajustes del panel).

## Desarrollo
```bash
npm install
npm run dev           # sin .env.local arranca en modo demostración (código SMS 123456)
npm test              # lógica de huecos y fechas
npm run test:db       # migraciones + reglas + permisos en Postgres local (como usuario no root)
npm run build
```
Modo demostración también en producción con `?demo` en la dirección: los datos se guardan solo en ese navegador.

## Puesta en marcha
Ver `PASOS PENDIENTES.md`.

## Fases
1. Prototipo ✔ · 2. Web funcionando ✔ (falta conectar Supabase y Twilio) · 3. Prueba real con H&G · 4. App de iPhone (Capacitor + avisos push) · 5. Revisión de Apple · 6. Android.
