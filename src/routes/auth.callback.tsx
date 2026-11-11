import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { NATIVE_FLAG, buildDeepLink } from "@/lib/native-auth";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [
      { title: "Conectando ao app — Caderno de Questões" },
      { name: "description", content: "Concluindo o login com Google e retornando ao aplicativo." },
      { property: "og:title", content: "Conectando ao app — Caderno de Questões" },
      { property: "og:description", content: "Concluindo o login com Google e retornando ao aplicativo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthCallback,
});

function AuthCallback() {
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const start = url.searchParams.get("native_auth") === "1";
    if (start) localStorage.setItem(NATIVE_FLAG, "1");
    if (localStorage.getItem(NATIVE_FLAG) !== "1") { window.location.replace("/"); return; }
    let done = false;
    const finish = (s: { access_token: string; refresh_token: string } | null) => {
      if (done || !s) return;
      done = true;
      localStorage.removeItem(NATIVE_FLAG);
      const l = buildDeepLink(s.access_token, s.refresh_token);
      setLink(l);
      window.location.href = l;
    };
    let sub: { subscription: { unsubscribe: () => void } } | null = null;
    (async () => {
      // A new sign-in from the app: drop any old browser session so Google issues fresh tokens.
      if (start) await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      sub = supabase.auth.onAuthStateChange((e, s) => { if (e !== "SIGNED_OUT") finish(s); }).data;
      const { data } = await supabase.auth.getSession();
      if (data.session && !start) return finish(data.session);
      if (start) {
        const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: `${window.location.origin}/auth/callback`, extraParams: { prompt: "select_account" } });
        if (r.error) setErr("Não foi possível entrar com o Google. Tente novamente.");
      } else {
        setTimeout(() => { if (!done) setErr("Não recebemos a confirmação do Google. Volte ao app e tente de novo."); }, 8000);
      }
    })();
    return () => sub?.subscription.unsubscribe();
  }, []);

  return (
    <div className="mx-auto max-w-sm space-y-5 py-16 text-center">
      {err ? (
        <p role="alert" className="text-sm text-destructive">{err}</p>
      ) : link ? (
        <>
          <h1 className="font-display text-3xl">Login concluído!</h1>
          <p className="text-sm text-muted-foreground">Toque no botão abaixo para voltar ao aplicativo.</p>
          <a href={link} className="btn-primary block w-full">Abrir no aplicativo</a>
        </>
      ) : (
        <p className="flex items-center justify-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Conectando ao Google…</p>
      )}
    </div>
  );
}
