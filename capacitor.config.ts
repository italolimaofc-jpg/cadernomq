import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.cadernomq.app', appName: 'Caderno de Questões', webDir: 'native-shell', backgroundColor: '#0a0a0a',
  server: { url: 'https://cadernomq.lovable.app', cleartext: false, errorPath: 'connection-error.html' },
  android: { backgroundColor: '#0a0a0a' },
  ios: { backgroundColor: '#0a0a0a', contentInset: 'automatic' },
  plugins: {
    StatusBar: { style: 'DARK', overlaysWebView: false, backgroundColor: '#0a0a0a' },
    SplashScreen: { launchAutoHide: true, launchShowDuration: 1500, backgroundColor: '#0a0a0a', showSpinner: false },
  },
};
export default config;
