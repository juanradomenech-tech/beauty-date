// Servicios de partida que recibe un centro al darse de alta, según su tipo (duración en minutos, precio en euros).
// Son orientativos: el centro cambia precios y duraciones, oculta o borra los que no hace y añade los suyos.
// COPIA de la función _plantilla_servicios (supabase/migrations/20261218000019_centros_de_belleza.sql):
// si cambias una, cambia la otra (la prueba plantillas.test.ts comprueba que coinciden).
export type Plantilla = { name: string; category: string; minutes: number; euros: number; from?: boolean };

export const PLANTILLAS: Record<string, Plantilla[]> = {
  'Peluquería': [
    { name: 'Corte mujer', category: 'Corte', minutes: 30, euros: 18 },
    { name: 'Corte caballero', category: 'Corte', minutes: 20, euros: 12 },
    { name: 'Corte infantil', category: 'Corte', minutes: 20, euros: 10 },
    { name: 'Arreglo de flequillo', category: 'Corte', minutes: 10, euros: 5 },
    { name: 'Tinte de raíz', category: 'Color', minutes: 60, euros: 32 },
    { name: 'Tinte completo', category: 'Color', minutes: 75, euros: 40, from: true },
    { name: 'Mechas', category: 'Color', minutes: 90, euros: 55, from: true },
    { name: 'Matiz', category: 'Color', minutes: 20, euros: 15 },
    { name: 'Lavar y peinar', category: 'Peinado', minutes: 30, euros: 15 },
    { name: 'Recogido', category: 'Peinado', minutes: 45, euros: 30 },
    { name: 'Hidratación', category: 'Tratamiento', minutes: 20, euros: 12 },
    { name: 'Alisado de keratina', category: 'Tratamiento', minutes: 120, euros: 90, from: true },
  ],
  'Barbería': [
    { name: 'Corte', category: 'Corte', minutes: 30, euros: 14 },
    { name: 'Corte degradado', category: 'Corte', minutes: 40, euros: 16 },
    { name: 'Corte infantil', category: 'Corte', minutes: 20, euros: 10 },
    { name: 'Corte y barba', category: 'Barba', minutes: 45, euros: 20 },
    { name: 'Arreglo de barba', category: 'Barba', minutes: 20, euros: 8 },
    { name: 'Afeitado clásico', category: 'Barba', minutes: 30, euros: 12 },
    { name: 'Tinte de barba', category: 'Color', minutes: 20, euros: 10 },
  ],
  'Centro de estética': [
    { name: 'Limpieza facial', category: 'Facial', minutes: 60, euros: 40 },
    { name: 'Higiene facial exprés', category: 'Facial', minutes: 30, euros: 25 },
    { name: 'Diseño de cejas', category: 'Facial', minutes: 20, euros: 10 },
    { name: 'Depilación de piernas', category: 'Depilación', minutes: 45, euros: 25 },
    { name: 'Depilación de axilas', category: 'Depilación', minutes: 15, euros: 8 },
    { name: 'Depilación de labio', category: 'Depilación', minutes: 10, euros: 5 },
    { name: 'Masaje relajante', category: 'Corporal', minutes: 60, euros: 45 },
    { name: 'Manicura', category: 'Manos y pies', minutes: 30, euros: 15 },
    { name: 'Pedicura', category: 'Manos y pies', minutes: 45, euros: 25 },
  ],
  'Uñas': [
    { name: 'Manicura', category: 'Manos', minutes: 30, euros: 15 },
    { name: 'Esmaltado semipermanente', category: 'Manos', minutes: 45, euros: 22 },
    { name: 'Uñas de gel', category: 'Manos', minutes: 90, euros: 40, from: true },
    { name: 'Relleno de gel', category: 'Manos', minutes: 60, euros: 30 },
    { name: 'Retirada de semipermanente', category: 'Manos', minutes: 20, euros: 8 },
    { name: 'Pedicura', category: 'Pies', minutes: 45, euros: 25 },
    { name: 'Pedicura con semipermanente', category: 'Pies', minutes: 60, euros: 32 },
  ],
  'Pestañas y cejas': [
    { name: 'Lifting de pestañas', category: 'Pestañas', minutes: 60, euros: 35 },
    { name: 'Extensiones pelo a pelo', category: 'Pestañas', minutes: 120, euros: 60, from: true },
    { name: 'Relleno de extensiones', category: 'Pestañas', minutes: 60, euros: 35 },
    { name: 'Tinte de pestañas', category: 'Pestañas', minutes: 20, euros: 12 },
    { name: 'Diseño de cejas', category: 'Cejas', minutes: 20, euros: 10 },
    { name: 'Laminado de cejas', category: 'Cejas', minutes: 45, euros: 30 },
    { name: 'Tinte de cejas', category: 'Cejas', minutes: 15, euros: 8 },
  ],
  'Depilación': [
    { name: 'Piernas completas', category: 'Cera', minutes: 45, euros: 25 },
    { name: 'Medias piernas', category: 'Cera', minutes: 30, euros: 15 },
    { name: 'Ingles', category: 'Cera', minutes: 20, euros: 12 },
    { name: 'Axilas', category: 'Cera', minutes: 15, euros: 8 },
    { name: 'Labio superior', category: 'Cera', minutes: 10, euros: 5 },
    { name: 'Láser · axilas', category: 'Láser', minutes: 20, euros: 30, from: true },
    { name: 'Láser · piernas completas', category: 'Láser', minutes: 60, euros: 90, from: true },
  ],
  'Masajes y spa': [
    { name: 'Masaje relajante', category: 'Masajes', minutes: 60, euros: 45 },
    { name: 'Masaje descontracturante', category: 'Masajes', minutes: 60, euros: 50 },
    { name: 'Masaje de espalda', category: 'Masajes', minutes: 30, euros: 28 },
    { name: 'Drenaje linfático', category: 'Masajes', minutes: 60, euros: 50 },
    { name: 'Circuito spa', category: 'Spa', minutes: 90, euros: 30 },
    { name: 'Ritual corporal', category: 'Spa', minutes: 90, euros: 70, from: true },
  ],
  'Maquillaje': [
    { name: 'Maquillaje de día', category: 'Maquillaje', minutes: 45, euros: 30 },
    { name: 'Maquillaje de fiesta', category: 'Maquillaje', minutes: 60, euros: 45 },
    { name: 'Maquillaje de novia', category: 'Novias', minutes: 90, euros: 120, from: true },
    { name: 'Prueba de novia', category: 'Novias', minutes: 60, euros: 50 },
    { name: 'Clase de automaquillaje', category: 'Clases', minutes: 90, euros: 50 },
  ],
};

/** Los de su tipo; si escribió otro tipo, los de peluquería */
export const plantillaDe = (kind: string) => PLANTILLAS[kind] ?? PLANTILLAS['Peluquería'];
