// Comprueba que un JWS (transacción o notificación) lo ha firmado Apple:
//   · la cadena x5c (hoja → intermedio → raíz) termina en la raíz de Apple (Apple Root CA - G3), que nos dan aparte;
//   · cada certificado está firmado por el siguiente y está en vigor;
//   · la hoja y el intermedio llevan las marcas (OID) de Apple para el App Store;
//   · la firma ES256 del JWS es de la hoja.
// Lo usan la función iap (Deno) y las pruebas (Vitest), por eso solo depende de @peculiar/x509 y de WebCrypto.
import * as x509 from '@peculiar/x509';

x509.cryptoProvider.set(globalThis.crypto);

const OID_HOJA = '1.2.840.113635.100.6.11.1';
const OID_INTERMEDIO = '1.2.840.113635.100.6.2.1';

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (s: string) => b64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
const texto = (s: string) => new TextDecoder().decode(b64url(s));
const iguales = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export type Opciones = { raiz: Uint8Array; ahora?: Date; exigirOids?: boolean };

export async function verificarJWS<T = Record<string, unknown>>(jws: string, o: Opciones): Promise<T> {
  const partes = jws.split('.');
  if (partes.length !== 3) throw new Error('JWS mal formado');
  const [h, p, firma] = partes;
  const cab = JSON.parse(texto(h)) as { alg?: string; x5c?: string[] };
  if (cab.alg !== 'ES256') throw new Error('Algoritmo no admitido');
  if (!Array.isArray(cab.x5c) || cab.x5c.length !== 3) throw new Error('Cadena de certificados incompleta');
  const der = cab.x5c.map(b64);
  if (!iguales(der[2], o.raiz)) throw new Error('La raíz no es la de Apple');
  const [hoja, intermedio, raiz] = der.map((d) => new x509.X509Certificate(d));
  const ahora = o.ahora ?? new Date();
  if (!(await intermedio.verify({ publicKey: raiz.publicKey, date: ahora }))) throw new Error('Intermedio no válido');
  if (!(await hoja.verify({ publicKey: intermedio.publicKey, date: ahora }))) throw new Error('Certificado de firma no válido');
  if (o.exigirOids !== false) {
    if (!hoja.getExtension(OID_HOJA) || !intermedio.getExtension(OID_INTERMEDIO)) throw new Error('No es un certificado del App Store');
  }
  const clave = await hoja.publicKey.export({ name: 'ECDSA', namedCurve: 'P-256' }, ['verify'], globalThis.crypto);
  const ok = await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, clave, b64url(firma),
    new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('Firma no válida');
  return JSON.parse(texto(p)) as T;
}

// ───────── lo que nos interesa de una transacción de Apple ─────────
export type Transaccion = {
  bundleId: string; productId: string; originalTransactionId: string; transactionId: string;
  expiresDate?: number; revocationDate?: number; appAccountToken?: string; environment: 'Production' | 'Sandbox';
};
export type Renovacion = { autoRenewStatus?: number };
export type Notificacion = {
  notificationType: string; subtype?: string;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string; signedRenewalInfo?: string };
};

export const BUNDLE = 'com.juanradomenech.beautydate';
export const PRODUCTO = 'glamdate.peluqueria.mensual';
/** Los planes de «Glam Date para centros» (mismo grupo de suscripciones en App Store Connect) */
export const PRODUCTOS = [PRODUCTO, 'glamdate.centros.anual'];

/** Qué hacer con una transacción comprobada: hasta cuándo queda pagada y si se renueva (null = reembolsada/revocada) */
export function aplicar(t: Transaccion, r?: Renovacion | null, tipo?: string) {
  if (t.bundleId !== BUNDLE) throw new Error('La compra no es de Glam Date');
  if (!PRODUCTOS.includes(t.productId)) throw new Error('Producto desconocido');
  const revocada = !!t.revocationDate || tipo === 'REFUND' || tipo === 'REVOKE';
  const hasta = revocada ? new Date(t.revocationDate ?? Date.now()) : new Date(t.expiresDate ?? 0);
  const renueva = revocada ? null : r ? r.autoRenewStatus === 1 : tipo === 'DID_CHANGE_RENEWAL_STATUS' ? null : true;
  return { hasta, renueva: renueva === null && !revocada ? false : renueva };
}
