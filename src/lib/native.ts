// Integración con el iPhone (solo cuando la web corre dentro de la app nativa, con Capacitor)
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

/** Arranque: barra de estado oscura sobre fondo blanco, ocultar el arranque y abrir la pantalla al tocar un aviso. */
export async function initNative(go: (path: string) => void) {
  if (!isNative) return;
  const [{ StatusBar, Style }, { SplashScreen }, { PushNotifications }, { App }] = await Promise.all([
    import('@capacitor/status-bar'), import('@capacitor/splash-screen'), import('@capacitor/push-notifications'), import('@capacitor/app'),
  ]);
  StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  SplashScreen.hide().catch(() => {});
  PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
    const path = (a.notification.data as { path?: string } | undefined)?.path;
    if (path && path.startsWith('/')) go(path);
  });
  App.addListener('appStateChange', ({ isActive }) => { if (isActive) PushNotifications.removeAllDeliveredNotifications().catch(() => {}); });
}

/** Pide permiso de avisos (una vez, tras entrar) y guarda el identificador del iPhone con `save`. */
let regListener: { remove: () => Promise<void> } | null = null;
export async function registerPush(save: (token: string) => Promise<void>) {
  if (!isNative) return;
  const { PushNotifications } = await import('@capacitor/push-notifications');
  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions();
  if (perm.receive !== 'granted') return;
  if (!regListener) regListener = await PushNotifications.addListener('registration', (t) => { save(t.value).catch(() => {}); });
  await PushNotifications.register();
}

/** En el iPhone, el archivo .ics se guarda y se abre la hoja de compartir (desde ahí, «Calendario»). */
export async function shareIcs(ics: string, filename: string): Promise<boolean> {
  if (!isNative) return false;
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const f = await Filesystem.writeFile({ path: filename, data: ics, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try { await Share.share({ title: 'Añadir al calendario', url: f.uri, dialogTitle: 'Añadir al calendario' }); } catch { /* cancelado */ }
  return true;
}

/** Comparte un enlace (WhatsApp, Mensajes…) con la hoja de compartir; si no se puede, lo copia. Devuelve qué ha hecho. */
export async function shareLink(title: string, text: string, url: string): Promise<'shared' | 'copied' | 'none'> {
  try {
    if (isNative) { const { Share } = await import('@capacitor/share'); await Share.share({ title, text, url, dialogTitle: title }); return 'shared'; }
    if (navigator.share) { await navigator.share({ title, text, url }); return 'shared'; }
  } catch { return 'none'; /* cancelado */ }
  try { await navigator.clipboard.writeText(url); return 'copied'; } catch { return 'none'; }
}

/** Abre una página de pago o de Stripe. En el iPhone, dentro de la app (al cerrarla se llama a alCerrar);
 *  en la web, en la misma pestaña (Stripe vuelve a la app con ?pago= o ?stripe=). */
export async function abrirFuera(url: string, alCerrar?: () => void) {
  if (!isNative) { window.location.href = url; return; }
  const { Browser } = await import('@capacitor/browser');
  if (alCerrar) {
    const h = await Browser.addListener('browserFinished', () => { h.remove(); alCerrar(); });
  }
  await Browser.open({ url, presentationStyle: 'fullscreen' });
}

/** Cierra la página abierta con abrirFuera (en el iPhone) */
export async function cerrarFuera() {
  if (!isNative) return;
  const { Browser } = await import('@capacitor/browser');
  try { await Browser.close(); } catch { /* ya estaba cerrada */ }
}
