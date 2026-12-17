import type { CapacitorConfig } from '@capacitor/cli';

// App de iPhone de Glam Date: la misma web, envuelta con Capacitor (como QuedApp y Personal Memory).
const config: CapacitorConfig = {
  appId: 'com.juanradomenech.beautydate',
  appName: 'Glam Date',
  webDir: 'dist-app',
  backgroundColor: '#ffffff',
  // scheme se queda «BeautyDate» (nombre antiguo): cambiarlo cambiaría el origen de la web y se perderían las sesiones guardadas
  ios: { contentInset: 'never', backgroundColor: '#ffffff', scheme: 'BeautyDate', limitsNavigationsToAppBoundDomains: false },
  plugins: {
    SplashScreen: { launchShowDuration: 500, backgroundColor: '#ffffff', showSpinner: false, launchAutoHide: true },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
