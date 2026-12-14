# Beauty Date · notas para Claude

- App de reservas para la peluquería H&G (de la peluquera de Juanra). Prompt completo y estado en la carpeta del Mac `Apps/BD` y en la ficha del proyecto «juanradomenech.com».
- Estilo aprobado (14-12-2026): web de belleza tipo Sephora sin copiar su marca. Blanco/negro, nude #F3EAE5, tierra #8C5A4A, Bodoni Moda (títulos, cursiva) + Jost (texto, etiquetas en mayúsculas espaciadas), esquinas rectas, botones negros. No usar el naranja ni la bola 8 de PM/PH.
- Toda regla nueva va en SQL (funciones `security definer` + RLS) y en `src/lib/demo.ts`/`slots.ts` para el modo demostración, con su prueba en `supabase/tests/reglas_test.sql` y `src/lib/__tests__`.
- Textos en español de España. Fechas siempre en la zona de la peluquería (`salons.timezone`).
- Antes de dar algo por terminado: `npm test`, `npm run test:db`, `npm run build` y un recorrido con Playwright del modo demo (clienta y panel, móvil y escritorio) sin errores de consola.
- iPhone (fase 4): envolver la web con Capacitor como QuedApp/PM, avisos push (tabla de tokens + APNs en la función avisos: sin SMS si la clienta tiene push), `com.juanradomenech.beautydate`.
