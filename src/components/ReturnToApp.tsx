import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { buildDeepLink } from "@/lib/native-auth";

const KEY = "return_app_dismissed";

/** On Android browsers (not inside the app): offer to hand the session to the installed app. */
export function ReturnToApp() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const native = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    if (native || !/Android/i.test(navigator.userAgent) || sessionStorage.getItem(KEY)) return;
    setShow(true);
  }, []);
  if (!show) return null;

  const open = async () => {
    const { data } = await supabase.auth.getSession();
    const s = data.session;
    if (!s) return;
    const link = buildDeepLink(s.access_token, s.refresh_token);
    const hash = link.split("#")[1];
    window.location.href = `intent://auth-callback#Intent;scheme=cadernomq;package=com.cadernomq.app;S.browser_fallback_url=${encodeURIComponent(link)};end`;
    setTimeout(() => { window.location.href = `cadernomq://auth-callback#${hash}`; }, 1200);
  };

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm">
      <span>Login realizado! Está usando o aplicativo?</span>
      <div className="flex gap-2">
        <button onClick={open} className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground">Abrir no aplicativo</button>
        <button onClick={() => { sessionStorage.setItem(KEY, "1"); setShow(false); }} className="px-2 text-muted-foreground">Fechar</button>
      </div>
    </div>
  );
}
