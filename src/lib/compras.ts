// Suscripción del centro con el pago de Apple (StoreKit 2, @capgo/native-purchases). Solo en la app del iPhone.
// La compra lleva el id del centro (appAccountToken) y su transacción firmada (JWS) se manda al servidor (función iap),
// que la comprueba con la firma de Apple y guarda hasta cuándo está pagada. Dos planes: mensual y anual (src/lib/planes.ts).
import { isNative } from './native';
import { PLAN_MENSUAL, PLANES } from './planes';

/** El plan mensual (se mantiene el nombre por compatibilidad) */
export const PRODUCTO = PLAN_MENSUAL;
const IDS = PLANES.map((p) => p.id);
/** Solo se puede contratar desde el iPhone (en la web no hay pago) */
export const puedeComprar = isNative;

const plugin = async () => (await import('@capgo/native-purchases'));

/** Precio de cada plan en la moneda de la tienda de quien mira (p. ej. «14,99 €»); vacío si no se puede leer */
export async function precios(): Promise<Record<string, string>> {
  if (!isNative) return {};
  try {
    const { NativePurchases, PURCHASE_TYPE } = await plugin();
    const { products } = await NativePurchases.getProducts({ productIdentifiers: IDS, productType: PURCHASE_TYPE.SUBS });
    return Object.fromEntries(products.filter((p) => IDS.includes(p.identifier) && p.priceString).map((p) => [p.identifier, p.priceString]));
  } catch { return {}; }
}

/** Compra el plan elegido para este centro y devuelve la transacción firmada */
export async function comprar(salonId: string, plan: string = PLAN_MENSUAL): Promise<string> {
  if (!IDS.includes(plan)) throw new Error('Plan desconocido');
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  const t = await NativePurchases.purchaseProduct({ productIdentifier: plan, productType: PURCHASE_TYPE.SUBS, appAccountToken: salonId, quantity: 1 });
  if (!t.jwsRepresentation) throw new Error('Apple no ha devuelto la compra. Prueba «Restaurar compras».');
  return t.jwsRepresentation;
}

/** Busca una suscripción ya pagada en esta cuenta de Apple (al cambiar de iPhone o si algo falló) */
export async function restaurar(salonId: string): Promise<string | null> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  try { await NativePurchases.restorePurchases(); } catch { /* sigue con lo que haya */ }
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  const mias = purchases.filter((p) => IDS.includes(p.productIdentifier) && p.jwsRepresentation);
  const deEsta = mias.filter((p) => !p.appAccountToken || p.appAccountToken.toLowerCase() === salonId.toLowerCase());
  const ultima = deEsta.sort((a, b) => (b.purchaseDate ?? '').localeCompare(a.purchaseDate ?? ''))[0];
  return ultima?.jwsRepresentation ?? null;
}

/** Abre la página de Apple para cambiar de plan o cancelar la suscripción */
export async function gestionar() {
  const { NativePurchases } = await plugin();
  await NativePurchases.manageSubscriptions();
}

/** Textos que Apple pide junto al botón de suscribirse */
export const EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
