import { useEffect } from 'react';
import { useRouter } from '@tanstack/react-router';
import { handleNativeBack } from '@/lib/native-back';

export function NativeRuntime() {
  const router = useRouter();
  useEffect(() => {
    let disposed = false;
    let removeBack: (() => Promise<void>) | undefined;
    async function initialize() {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform() || disposed) return;
      document.documentElement.classList.add('native-app');
      const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
        import('@capacitor/app'), import('@capacitor/status-bar'), import('@capacitor/splash-screen'),
      ]);
      if (disposed) return;
      await Promise.allSettled([StatusBar.setStyle({ style: Style.Dark }), SplashScreen.hide()]);
      if (Capacitor.getPlatform() !== 'android' || disposed) return;
      const listener = await App.addListener('backButton', ({ canGoBack }) => {
        if (handleNativeBack()) return;
        if (canGoBack && router.history.canGoBack()) router.history.back();
        else if (router.state.location.pathname !== '/') void router.navigate({ to: '/' });
        else void App.minimizeApp();
      });
      if (disposed) await listener.remove();
      else removeBack = () => listener.remove();
    }
    void initialize().catch(() => { /* Keep the site available if a plugin is unavailable. */ });
    return () => {
      disposed = true;
      document.documentElement.classList.remove('native-app');
      void removeBack?.();
    };
  }, [router]);
  return null;
}