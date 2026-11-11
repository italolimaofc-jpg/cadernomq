import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";

export const NATIVE_SCHEME = "cadernomq://auth-callback";
export const PUBLISHED_URL = "https://cadernomq.lovable.app";
const FLAG = "native_auth_pending";

/** In the native app: open Google sign-in in the system browser. */
export async function startNativeGoogle() {
  const { Browser } = await import("@capacitor/browser");
  await Browser.open({ url: `${PUBLISHED_URL}/?native_auth=1` });
}

/** In the system browser: finish sign-in and hand tokens back to the app. */
export async function runBrowserBridge() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("native_auth") === "1") localStorage.setItem(FLAG, "1");
  if (localStorage.getItem(FLAG) !== "1") return;
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  if (s) {
    localStorage.removeItem(FLAG);
    const h = new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token });
    window.location.href = `${NATIVE_SCHEME}#${h}`;
  } else if (url.searchParams.get("native_auth") === "1") {
    await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin });
  }
}

/** In the native app: apply tokens received through the deep link. */
export async function applyDeepLink(link: string) {
  if (!link.startsWith(NATIVE_SCHEME)) return false;
  const p = new URLSearchParams(link.split("#")[1] ?? "");
  const access_token = p.get("access_token"), refresh_token = p.get("refresh_token");
  if (!access_token || !refresh_token) return false;
  await supabase.auth.setSession({ access_token, refresh_token });
  return true;
}
