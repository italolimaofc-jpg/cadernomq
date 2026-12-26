import { supabase } from "@/integrations/supabase/client";

export const NATIVE_SCHEME = "cadernomq://auth-callback";
export const PUBLISHED_URL = import.meta.env["VITE_CADERNO_LOCAL"] === "1" ? import.meta.env["VITE_SUPABASE_URL"] : "https://cadernomq.lovable.app";
export const NATIVE_FLAG = "native_auth_pending";

/** In the native app: open Google sign-in in the system browser. */
export async function startNativeGoogle() {
  if (import.meta.env["VITE_CADERNO_LOCAL"] === "1") throw new Error("Use e-mail e senha no Caderno local."); const { Browser } = await import("@capacitor/browser");
  await Browser.open({ url: `${PUBLISHED_URL}/auth/callback?native_auth=1` });
}

export function buildDeepLink(access_token: string, refresh_token: string) {
  return `${NATIVE_SCHEME}#${new URLSearchParams({ access_token, refresh_token })}`;
}

/** Reads tokens from a deep link, in the hash or the query string. */
export function parseDeepLink(link: string): { access_token: string; refresh_token: string } | null {
  if (!link || !link.startsWith(NATIVE_SCHEME)) return null;
  const rest = link.slice(NATIVE_SCHEME.length);
  for (const part of [rest.split("#")[1], rest.split("?")[1]?.split("#")[0]]) {
    if (!part) continue;
    const p = new URLSearchParams(part);
    const a = p.get("access_token"), r = p.get("refresh_token");
    if (a && r) return { access_token: a, refresh_token: r };
  }
  return null;
}

/** In the native app: apply tokens received through the deep link. */
export async function applyDeepLink(link: string) {
  const t = parseDeepLink(link);
  if (!t) return false;
  const { error } = await supabase.auth.setSession(t);
  return !error;
}
