import type { CapacitorConfig } from '@capacitor/cli';

// App de iPhone de Beauty Date: la misma web, envuelta con Capacitor (como QuedApp y Personal Memory).
const config: CapacitorConfig = {
  appId: 'com.juanradomenech.beautydate',
  appName: 'Beauty Date',
  webDir: 'dist-app',
  backgroundColor: '#ffffff',
  ios: { contentInset: 'never', backgroundColor: '#ffffff', scheme: 'BeautyDate', limitsNavigationsToAppBoundDomains: false },
  plugins: {
    SplashScreen: { launchShowDuration: 500, backgroundColor: '#ffffff', showSpinner: false, launchAutoHide: true },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
