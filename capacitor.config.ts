/**
 * Verlune Capacitor Native Wrapper Blueprint (iOS & Android)
 *
 * Reference configuration for wrapping the Vite `dist/` bundle when native
 * store distribution, CarPlay, or Android Auto templates are enabled.
 * See `docs/MOBILE_WRAPPER_EVALUATION.md` for full PWA vs. Capacitor analysis.
 */
const config = {
  appId: 'app.verlune.player',
  appName: 'Verlune',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
  },
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#070709',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#070709',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#070709',
    },
  },
};

export default config;
