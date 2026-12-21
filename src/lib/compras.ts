// Suscripción de la peluquería con el pago de Apple (StoreKit 2, @capgo/native-purchases). Solo en la app del iPhone.
// La compra lleva el id de la peluquería (appAccountToken) y su transacción firmada (JWS) se manda al servidor (función iap),
// que la comprueba con la firma de Apple y guarda hasta cuándo está pagada.
import { isNative } from './native';

export const PRODUCTO = 'glamdate.peluqueria.mensual';
/** Solo se puede contratar desde el iPhone (en la web no hay pago) */
export const puedeComprar = isNative;

const plugin = async () => (await import('@capgo/native-purchases'));

/** Precio en la moneda de la tienda de quien mira (p. ej. «14,99 €»); null si no se puede leer */
export async function precio(): Promise<string | null> {
  if (!isNative) return null;
  try {
    const { NativePurchases, PURCHASE_TYPE } = await plugin();
    const { products } = await NativePurchases.getProducts({ productIdentifiers: [PRODUCTO], productType: PURCHASE_TYPE.SUBS });
    return products.find((p) => p.identifier === PRODUCTO)?.priceString ?? null;
  } catch { return null; }
}

/** Compra la suscripción para esta peluquería y devuelve la transacción firmada */
export async function comprar(salonId: string): Promise<string> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  const t = await NativePurchases.purchaseProduct({ productIdentifier: PRODUCTO, productType: PURCHASE_TYPE.SUBS, appAccountToken: salonId, quantity: 1 });
  if (!t.jwsRepresentation) throw new Error('Apple no ha devuelto la compra. Prueba «Restaurar compras».');
  return t.jwsRepresentation;
}

/** Busca una suscripción ya pagada en esta cuenta de Apple (al cambiar de iPhone o si algo falló) */
export async function restaurar(salonId: string): Promise<string | null> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  try { await NativePurchases.restorePurchases(); } catch { /* sigue con lo que haya */ }
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  const mias = purchases.filter((p) => p.productIdentifier === PRODUCTO && p.jwsRepresentation);
  const deEsta = mias.filter((p) => !p.appAccountToken || p.appAccountToken.toLowerCase() === salonId.toLowerCase());
  const ultima = deEsta.sort((a, b) => (b.purchaseDate ?? '').localeCompare(a.purchaseDate ?? ''))[0];
  return ultima?.jwsRepresentation ?? null;
}

/** Abre la página de Apple para cambiar o cancelar la suscripción */
export async function gestionar() {
  const { NativePurchases } = await plugin();
  await NativePurchases.manageSubscriptions();
}

/** Textos que Apple pide junto al botón de suscribirse */
export const EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
