// Señal con Stripe: el formulario de la API, la firma de los avisos y el importe (igual que _deposit_for en SQL)
import { createHmac } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { firmaValida, form } from '../../../supabase/functions/pagos/stripe';
import { senal } from '../precios';

describe('Stripe', () => {
  test('formulario con objetos y listas', () => {
    const f = form({ mode: 'payment', line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: 540 } }], metadata: { appointment_id: 'a1' }, nada: null });
    expect(f.toString()).toBe('mode=payment&line_items%5B0%5D%5Bquantity%5D=1&line_items%5B0%5D%5Bprice_data%5D%5Bcurrency%5D=eur&line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=540&metadata%5Bappointment_id%5D=a1');
  });
  const secreto = 'whsec_prueba';
  const cuerpo = '{"type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  const v1 = createHmac('sha256', secreto).update(`${t}.${cuerpo}`).digest('hex');
  test('acepta un aviso firmado por Stripe', async () => {
    expect(await firmaValida(cuerpo, `t=${t},v1=${v1}`, secreto, t * 1000 + 10_000)).toBe(true);
    expect(await firmaValida(cuerpo, `t=${t},v1=otra,v1=${v1}`, secreto, t * 1000)).toBe(true);
  });
  test('rechaza uno cambiado, viejo, con otro secreto o sin firma', async () => {
    expect(await firmaValida(cuerpo.replace('completed', 'expired'), `t=${t},v1=${v1}`, secreto, t * 1000)).toBe(false);
    expect(await firmaValida(cuerpo, `t=${t},v1=${v1}`, secreto, (t + 600) * 1000)).toBe(false);
    expect(await firmaValida(cuerpo, `t=${t},v1=${v1}`, 'whsec_otro', t * 1000)).toBe(false);
    expect(await firmaValida(cuerpo, `t=${t}`, secreto, t * 1000)).toBe(false);
    expect(await firmaValida(cuerpo, `t=${t},v1=${v1}`, '', t * 1000)).toBe(false);
  });
});

describe('importe de la señal', () => {
  test('el % redondeado al céntimo; nada si es 0 % o menos de 0,50 €', () => {
    expect(senal(1800, 30)).toBe(540);
    expect(senal(333, 50)).toBe(167);
    expect(senal(1800, 0)).toBeNull();
    expect(senal(100, 30)).toBeNull();
    expect(senal(4000, 100)).toBe(4000);
  });
});
