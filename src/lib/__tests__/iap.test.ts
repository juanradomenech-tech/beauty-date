// La comprobación de las compras de Apple (supabase/functions/iap/verificar.ts) con una cadena de certificados de prueba
import { describe, expect, test, beforeAll } from 'vitest';
import * as x509 from '@peculiar/x509';
import { aplicar, verificarJWS, BUNDLE, PRODUCTO, type Transaccion } from '../../../supabase/functions/iap/verificar';

const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const b64u = (b: Uint8Array | ArrayBuffer) => Buffer.from(b instanceof ArrayBuffer ? new Uint8Array(b) : b).toString('base64url');
const b64 = (b: ArrayBuffer) => Buffer.from(new Uint8Array(b)).toString('base64');
let raiz: x509.X509Certificate, inter: x509.X509Certificate, hoja: x509.X509Certificate, claveHoja: CryptoKey, otraRaiz: x509.X509Certificate;

async function cert(nombre: string, emisor: string, clave: CryptoKeyPair, firma: CryptoKey, oid?: string) {
  return x509.X509CertificateGenerator.create({
    serialNumber: String(Math.floor(Math.random() * 1e9)), subject: `CN=${nombre}`, issuer: `CN=${emisor}`,
    notBefore: new Date(Date.now() - 864e5), notAfter: new Date(Date.now() + 864e5 * 30), signingAlgorithm: alg,
    publicKey: clave.publicKey, signingKey: firma, extensions: oid ? [new x509.Extension(oid, false, new Uint8Array([5, 0]))] : [],
  });
}
beforeAll(async () => {
  x509.cryptoProvider.set(globalThis.crypto);
  const kr = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const ki = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const kh = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const ko = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  raiz = await cert('Raíz de prueba', 'Raíz de prueba', kr, kr.privateKey);
  otraRaiz = await cert('Otra raíz', 'Otra raíz', ko, ko.privateKey);
  inter = await cert('Intermedio', 'Raíz de prueba', ki, kr.privateKey, '1.2.840.113635.100.6.2.1');
  hoja = await cert('Hoja', 'Intermedio', kh, ki.privateKey, '1.2.840.113635.100.6.11.1');
  claveHoja = kh.privateKey;
});
async function firmar(payload: object, cadena = [hoja, inter, raiz], clave = claveHoja) {
  const h = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'ES256', x5c: cadena.map((c) => b64(c.rawData)) })));
  const p = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  const s = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, clave, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(s)}`;
}
const tx: Transaccion = { bundleId: BUNDLE, productId: PRODUCTO, originalTransactionId: '200', transactionId: '201', expiresDate: Date.now() + 864e5 * 30,
  appAccountToken: '11111111-1111-4111-8111-111111111111', environment: 'Sandbox' };

describe('comprobar compras de Apple', () => {
  test('una transacción firmada por la cadena de Apple se acepta', async () => {
    const t = await verificarJWS<Transaccion>(await firmar(tx), { raiz: new Uint8Array(raiz.rawData) });
    expect(t.originalTransactionId).toBe('200');
  });
  test('si alguien cambia el contenido, la firma no vale', async () => {
    const [h, , s] = (await firmar(tx)).split('.');
    const falso = Buffer.from(JSON.stringify({ ...tx, expiresDate: Date.now() + 864e5 * 9999 })).toString('base64url');
    await expect(verificarJWS(`${h}.${falso}.${s}`, { raiz: new Uint8Array(raiz.rawData) })).rejects.toThrow('Firma no válida');
  });
  test('con una raíz que no es la de Apple, no se acepta', async () => {
    await expect(verificarJWS(await firmar(tx), { raiz: new Uint8Array(otraRaiz.rawData) })).rejects.toThrow('La raíz no es la de Apple');
  });
  test('una cadena montada por otro (sin las marcas de Apple) no se acepta', async () => {
    const kh2 = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
    const hojaFalsa = await cert('Hoja falsa', 'Raíz de prueba', kh2, kh2.privateKey);
    await expect(verificarJWS(await firmar(tx, [hojaFalsa, inter, raiz], kh2.privateKey), { raiz: new Uint8Array(raiz.rawData) })).rejects.toThrow();
  });
  test('lo que se guarda: pagada hasta y si se renueva', () => {
    expect(aplicar(tx, { autoRenewStatus: 1 }).renueva).toBe(true);
    expect(aplicar(tx, { autoRenewStatus: 0 }).renueva).toBe(false);
    const r = aplicar({ ...tx, revocationDate: Date.now() }, null, 'REFUND');
    expect(r.renueva).toBeNull();
    expect(r.hasta.getTime()).toBeLessThanOrEqual(Date.now());
    expect(() => aplicar({ ...tx, bundleId: 'otra.app' })).toThrow('no es de Glam Date');
    expect(() => aplicar({ ...tx, productId: 'otro' })).toThrow('Producto desconocido');
    expect(aplicar({ ...tx, productId: 'glamdate.centros.anual' }).renueva).toBe(true);
  });
});
