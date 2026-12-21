// Las reglas de la app (demo) y las de la base de datos (_ilu_servicio) tienen que dar lo mismo: mismos casos que supabase/tests/imagen_test.sql
import { existsSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ILUSTRACIONES, iluServicio, imagenServicio } from '../ilustraciones';
import { PLANTILLAS } from '../plantillas';

const CASOS: [string, string, string | null][] = [
  ['Corte caballero', 'Corte', 'ilu:corte'], ['Arreglo de flequillo', 'Corte', 'ilu:corte'], ['Tinte de raíz', 'Color', 'ilu:tinte'],
  ['Mechas', 'Color', 'ilu:mechas'], ['Matiz', 'Color', 'ilu:tinte'], ['Lavar y peinar', 'Peinado', 'ilu:secador'],
  ['Recogido', 'Peinado', 'ilu:recogido'], ['Alisado de keratina', 'Tratamiento', 'ilu:tratamiento'],
  ['Corte y barba', 'Barba', 'ilu:barba'], ['Afeitado clásico', 'Barba', 'ilu:navaja'], ['Afeitado', 'Otros', 'ilu:navaja'],
  ['Tinte de barba', 'Color', 'ilu:barba'], ['Diseño de cejas', 'Facial', 'ilu:cejas'], ['Limpieza facial', 'Facial', 'ilu:facial'],
  ['Depilación de labio', 'Depilación', 'ilu:cera'], ['Láser · piernas completas', 'Láser', 'ilu:laser'],
  ['Manicura', 'Manos y pies', 'ilu:manicura'], ['Pedicura con semipermanente', 'Pies', 'ilu:pedicura'],
  ['Tinte de pestañas', 'Pestañas', 'ilu:pestanas'], ['Relleno de extensiones', 'Pestañas', 'ilu:pestanas'],
  ['Drenaje linfático', 'Masajes', 'ilu:masaje'], ['Circuito spa', 'Spa', 'ilu:spa'], ['Ritual corporal', 'Spa', 'ilu:spa'],
  ['Maquillaje de novia', 'Novias', 'ilu:novia'], ['Clase de automaquillaje', 'Clases', 'ilu:maquillaje'],
  ['Bono regalo', 'Otros', null],
];

describe('ilustraciones de los servicios', () => {
  test.each(CASOS)('«%s» (%s) → %s', (n, c, e) => expect(iluServicio(n, c)).toBe(e));
  test('todos los servicios de partida tienen ilustración, y el dibujo existe', () => {
    for (const xs of Object.values(PLANTILLAS)) for (const x of xs) {
      const ilu = iluServicio(x.name, x.category);
      expect(ilu, x.name).not.toBeNull();
      expect(existsSync(new URL(`../../../public/servicios/${ilu!.slice(4)}.svg`, import.meta.url)), x.name).toBe(true);
    }
  });
  test('cada ilustración de la lista tiene su dibujo', () => {
    for (const i of ILUSTRACIONES) expect(existsSync(new URL(`../../../public/servicios/${i.clave}.svg`, import.meta.url)), i.clave).toBe(true);
  });
  test('la dirección para mostrarla', () => {
    expect(imagenServicio('ilu:corte')).toMatch(/servicios\/corte\.svg$/);
    expect(imagenServicio('https://x/y.jpg')).toBe('https://x/y.jpg');
    expect(imagenServicio(null)).toBeNull();
  });
});
