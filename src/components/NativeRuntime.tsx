import { useEffect } from 'react';
import { useRouter } from '@tanstack/react-router';
import { handleNativeBack } from '@/lib/native-back';
import { applyDeepLink } from '@/lib/native-auth';

export function NativeRuntime() {
  const router = useRouter();
  useEffect(() => {
    let disposed = false;
    let removeBack: (() => Promise<void>) | undefined;
    async function initialize() {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return;
      if (disposed) return;
      document.documentElement.classList.add('native-app');
      const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
        import('@capacitor/app'), import('@capacitor/status-bar'), import('@capacitor/splash-screen'),
      ]);
      if (disposed) return;
      await Promise.allSettled([StatusBar.setStyle({ style: Style.Dark }), SplashScreen.hide()]);
      const urlL = await App.addListener('appUrlOpen', async ({ url }) => {
        const ok = await applyDeepLink(url);
        if (!ok && url.startsWith('cadernomq://')) {
          const { toast } = await import('sonner');
          toast.error('Não foi possível concluir o login. Toque em "Continuar com o Google" novamente.');
        }
        if (ok) {
          const { Browser } = await import('@capacitor/browser');
          void Browser.close().catch(() => {});
        }
      });
      const removeUrl = () => urlL.remove();
      const launch = await App.getLaunchUrl().catch(() => undefined);
      if (launch?.url && (await applyDeepLink(launch.url))) {
        const { Browser } = await import('@capacitor/browser');
        void Browser.close().catch(() => {});
      }
      if (Capacitor.getPlatform() !== 'android' || disposed) { if (disposed) await removeUrl(); return; }
      const listener = await App.addListener('backButton', ({ canGoBack }) => {
        if (handleNativeBack()) return;
        if (canGoBack && router.history.canGoBack()) router.history.back();
        else if (router.state.location.pathname !== '/') void router.navigate({ to: '/' });
        else void App.minimizeApp();
      });
      if (disposed) await listener.remove();
      else removeBack = async () => { await listener.remove(); await removeUrl(); };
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