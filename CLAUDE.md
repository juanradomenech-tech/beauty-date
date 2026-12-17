# Beauty Date · notas para Claude

- App de reservas para la peluquería H&G (de la peluquera de Juanra). Prompt completo y estado en la carpeta del Mac `Apps/BD` y en la ficha del proyecto «juanradomenech.com».
- Estilo aprobado (14-12-2026): web de belleza tipo Sephora sin copiar su marca. Blanco/negro, nude #F3EAE5, tierra #8C5A4A, Bodoni Moda (títulos, cursiva) + Jost (texto, etiquetas en mayúsculas espaciadas), esquinas rectas, botones negros. No usar el naranja ni la bola 8 de PM/PH.
- Productos y promociones (descuento, pack, cupón): el precio lo calcula `_price` en SQL y hay una COPIA en `src/lib/precios.ts` (estimación y demo). Si cambias una regla, cambia los dos y sus pruebas (`supabase/tests/promociones_test.sql`, `src/lib/__tests__/precios.test.ts`). `appointments.price_cents` es lo que se paga; `subtotal_cents`, sin descuentos.
- Toda regla nueva va en SQL (funciones `security definer` + RLS) y en `src/lib/demo.ts`/`slots.ts` para el modo demostración, con su prueba en `supabase/tests/reglas_test.sql` y `src/lib/__tests__`.
- Textos en español de España. Fechas siempre en la zona de la peluquería (`salons.timezone`).
- Antes de dar algo por terminado: `npm test`, `npm run test:db`, `npm run build` y un recorrido con Playwright del modo demo (clienta y panel, móvil y escritorio) sin errores de consola.
- iPhone: Capacitor (`capacitor.config.ts`, `ios/`), `com.juanradomenech.beautydate`, solo iPhone. `npm run build:app` → `dist-app` → `npx cap sync ios`.
  TestFlight con `.github/workflows/ios.yml` (a mano o commit con [ios]) y `ios/fastlane/Fastfile` (match, rama certificados-ios de personal-finance-pro-codigo, como PH).
  Avisos: `src/lib/native.ts` (push, .ics con la hoja de compartir); la función `avisos` manda push (APNs) y, si no hay iPhone registrado, SMS.
- App Store Connect: «Beauty Date: Reservas» (id 6847127063; antes «Beauty Date H&G»; «Beauty Date» está cogido; bajo el icono pone «Beauty Date»). 1.0 preparada el 17-12-2026 con la compilación 23, solo España, publicación manual; Juanra valida y envía a revisión. Capturas a 1206×2622. Legales: juanradomenech.com/bd-privacidad y /bd-condiciones, SKU `beautydate-ios`, español de España. Se publica con la cuenta de desarrollador de Juanra. TestFlight: grupo interno «Juanra» (distribución automática) con juanra.domenech@gmail.com y marketing@juanradomenech.com. Primera compilación 1.0 (4) subida el 14-12-2026.
- Supabase: proyecto `okeaxhmypdevwqpyrrnn` (Frankfurt). Las migraciones se aplican con el conector de Supabase (apply_migration) y además se guardan en `supabase/migrations/`.
  Ojo: Supabase da por defecto permisos a anon/authenticated sobre lo nuevo; cada migración los quita y da solo los necesarios.
