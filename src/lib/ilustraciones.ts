// Ilustraciones de los servicios (dibujos de la app en public/servicios/<clave>.svg).
// En la base de datos, services.image_url = «ilu:<clave>» (ilustración), una dirección https (foto del centro) o null (icono de la categoría).
// COPIA de las reglas de _ilu_servicio (supabase/migrations/20261221000023_imagen_servicios.sql): si cambias una, cambia la otra
// (ilustraciones.test.ts y supabase/tests/imagen_test.sql comprueban los mismos casos).

export const ILUSTRACIONES: { clave: string; nombre: string }[] = [
  { clave: 'corte', nombre: 'Corte' }, { clave: 'tinte', nombre: 'Color' }, { clave: 'mechas', nombre: 'Mechas' },
  { clave: 'secador', nombre: 'Peinado' }, { clave: 'recogido', nombre: 'Recogido' }, { clave: 'tratamiento', nombre: 'Tratamiento' },
  { clave: 'barba', nombre: 'Barba' }, { clave: 'navaja', nombre: 'Afeitado' }, { clave: 'facial', nombre: 'Facial' },
  { clave: 'cejas', nombre: 'Cejas' }, { clave: 'pestanas', nombre: 'Pestañas' }, { clave: 'cera', nombre: 'Cera' },
  { clave: 'laser', nombre: 'Láser' }, { clave: 'manicura', nombre: 'Manicura' }, { clave: 'pedicura', nombre: 'Pedicura' },
  { clave: 'masaje', nombre: 'Masaje' }, { clave: 'spa', nombre: 'Spa' }, { clave: 'maquillaje', nombre: 'Maquillaje' },
  { clave: 'novia', nombre: 'Novias' },
];

const REGLAS: [RegExp, string[], string][] = [
  [/pedicura/, ['pies'], 'pedicura'],
  [/manicura|esmalt|uñas|gel/, ['manos', 'uñas'], 'manicura'],
  [/pestaña|extensiones/, ['pestañas'], 'pestanas'],
  [/ceja/, ['cejas'], 'cejas'],
  [/láser|laser/, ['láser'], 'laser'],
  [/depila|cera|ingles|axilas|piernas|labio/, ['cera', 'depilación'], 'cera'],
  [/afeitado/, [], 'navaja'],
  [/barba/, ['barba'], 'barba'],
  [/mechas|balayage/, [], 'mechas'],
  [/tinte|matiz|color/, ['color'], 'tinte'],
  [/recogido/, [], 'recogido'],
  [/peina|secado|lavar|brushing/, ['peinado'], 'secador'],
  [/keratina|hidrata|tratamiento/, ['tratamiento'], 'tratamiento'],
  [/facial/, ['facial'], 'facial'],
  [/novia/, ['novias'], 'novia'],
  [/maquilla/, ['maquillaje', 'clases'], 'maquillaje'],
  [/spa|ritual|circuito/, ['spa'], 'spa'],
  [/masaje|drenaje/, ['masajes', 'corporal'], 'masaje'],
  [/corte|flequillo/, ['corte'], 'corte'],
];

/** La ilustración que toca a un servicio por su nombre y categoría («ilu:<clave>»), o null si no hay ninguna */
export function iluServicio(name: string, category: string): string | null {
  const n = name.toLowerCase(), c = category.trim().toLowerCase();
  for (const [re, cats, clave] of REGLAS) if (re.test(n) || cats.includes(c)) return `ilu:${clave}`;
  return null;
}

/** Dirección de la imagen para mostrarla (las ilustraciones van dentro de la app) */
export function imagenServicio(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('ilu:')) return `${import.meta.env.BASE_URL}servicios/${url.slice(4)}.svg`;
  return url;
}
