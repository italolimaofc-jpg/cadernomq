import { isNativeShell } from "@/lib/platform";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { rememberGroupInviteAfterLogin } from "@/lib/study-groups";
import { rememberKitAfterLogin } from "@/lib/study-kits";
import { startNativeGoogle } from "@/lib/native-auth";
import { Button } from "@/components/ui/button";

function GoogleLogo() {
  return (
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function googleMsg(e: unknown): string {
  const m = (e instanceof Error ? e.message : String(e ?? "")).toLowerCase();
  if (!navigator.onLine || m.includes("network") || m.includes("fetch"))
    return "Sem conexão com a internet. Verifique sua rede e tente novamente.";
  if (m.includes("cancel") || m.includes("closed") || m.includes("denied"))
    return "Login com o Google cancelado.";
  if (m.includes("popup") || m.includes("blocked"))
    return "O navegador bloqueou a janela do Google. Permita pop-ups e tente novamente.";
  return "Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.";
}

export function AuthForm() {
  const [mode, setMode] = useState<"entrar" | "criar">("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [gBusy, setGBusy] = useState(false);
  const [gErr, setGErr] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (isNativeShell) return;
    const viewport = window.visualViewport;
    function revealField() {
      const field = document.activeElement;
      if (!(field instanceof HTMLInputElement) || !field.closest(".auth-page")) return;
      const { top, bottom } = field.getBoundingClientRect();
      const offset = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      if (top < offset || bottom > offset + height - 16) {
        field.scrollIntoView({ block: "center" });
      }
    }
    viewport?.addEventListener("resize", revealField);
    window.addEventListener("resize", revealField);
    return () => {
      viewport?.removeEventListener("resize", revealField);
      window.removeEventListener("resize", revealField);
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      if (mode === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error("E-mail ou senha incorretos.");
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin, data: { display_name: name } },
        });
        if (error) throw error;
        if (!data.session) toast.success("Conta criada! Confirme pelo link enviado ao seu e-mail.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao entrar";
      if (isNativeShell) toast.error(message);
      else setFormError(message);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    if (gBusy) return;
    setGErr(null);
    setGBusy(true);
    try {
      const { Capacitor } = await import("@capacitor/core");
      if (Capacitor.isNativePlatform()) {
        try {
          await startNativeGoogle();
        } catch {
          throw new Error("Não foi possível abrir o navegador para entrar com o Google.");
        }
        setGBusy(false);
        return;
      }
      rememberKitAfterLogin();
      rememberGroupInviteAfterLogin();
      const r = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: window.location.origin,
        extraParams: { prompt: "select_account" },
      });
      if (r.error) throw r.error;
      if (!r.redirected) setGBusy(false);
    } catch (e) {
      const msg = e instanceof Error && e.message.startsWith("Não foi") ? e.message : googleMsg(e);
      setGErr(msg);
      toast.error(msg);
      setGBusy(false);
    }
  }

  return (
    <div className="mx-auto auth-page max-w-sm space-y-6 py-10">
      <div>
        <h1 className="page-title">{mode === "entrar" ? "Entrar" : "Criar conta"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Suas questões, erros e comentários ficam salvos na sua conta.
        </p>
      </div>
      <div className="paper-card space-y-4 p-6">
        <Button
          type="button"
          variant="google"
          className="h-12 w-full gap-2.5 rounded-lg px-3 text-sm font-medium leading-5 transition-all hover:-translate-y-0.5 active:translate-y-0 [&_svg]:size-[18px]"
          onClick={google}
          disabled={gBusy || busy}
          aria-busy={gBusy}
        >
          {gBusy ? <Loader2 className="animate-spin" /> : <GoogleLogo />}
          <span>{gBusy ? "Conectando ao Google…" : "Continuar com o Google"}</span>
        </Button>
        {gErr && (
          <p role="alert" className="text-center text-xs text-destructive">
            {gErr}
          </p>
        )}
        <p className="auth-divider text-center text-xs text-muted-foreground">ou</p>
        <form onSubmit={submit} className="space-y-3">
          {mode === "criar" && (
            <label className="auth-field">
              <span className="web-only">Seu nome</span>
              <input
                className="auth-input"
                autoComplete="name"
                aria-label="Seu nome"
                placeholder="Seu nome"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
          )}
          <label className="auth-field">
            <span className="web-only">E-mail</span>
            <input
              className="auth-input"
              type="email"
              aria-describedby={formError ? "auth-error" : undefined}
              autoComplete="email"
              aria-label="E-mail"
              placeholder="E-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="auth-field">
            <span className="web-only">Senha</span>
            <input
              className="auth-input"
              type={visible ? "text" : "password"}
              aria-describedby={formError ? "auth-error" : undefined}
              aria-label="Senha (mín. 6 caracteres)"
              autoComplete={mode === "entrar" ? "current-password" : "new-password"}
              placeholder="Senha (mín. 6 caracteres)"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <button
              type="button"
              className="min-h-11 underline"
              aria-pressed={visible}
              onClick={() => setVisible(!visible)}
            >
              {visible ? "Ocultar senha" : "Mostrar senha"}
            </button>
            {mode === "entrar" && (
              <button
                className="min-h-11 underline"
                disabled={busy || gBusy || import.meta.env["VITE_CADERNO_LOCAL"] === "1"}
                type="button"
                onClick={async (e) => {
                  const input =
                    e.currentTarget.form?.querySelector<HTMLInputElement>("input[type=email]");
                  if (!input?.reportValidity() || busy) return;
                  setBusy(true);
                  setFormError(null);
                  setNotice("");
                  try {
                    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                      redirectTo: window.location.origin + "/",
                    });
                    if (error && (!error.status || error.status >= 500 || error.status === 429))
                      throw error;
                    setNotice(
                      "Se houver uma conta para este e-mail, você receberá um link. Confira também o spam.",
                    );
                  } catch {
                    setFormError("Serviço indisponível. Aguarde e tente reenviar o link.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {notice ? "Reenviar link" : "Esqueci minha senha"}
              </button>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
          {formError && (
            <p id="auth-error" role="alert" className="status-panel text-sm">
              {formError}
            </p>
          )}
          <button className="btn-primary w-full" aria-busy={busy} disabled={busy}>
            {busy ? "Aguarde…" : mode === "entrar" ? "Entrar" : "Criar conta"}
          </button>
        </form>
        <button
          type="button"
          className="auth-switch text-xs text-muted-foreground underline"
          disabled={busy || gBusy || import.meta.env["VITE_CADERNO_LOCAL"] === "1"}
          onClick={() => {
            setFormError(null);
            setMode(mode === "entrar" ? "criar" : "entrar");
          }}
        >
          {mode === "entrar" ? "Não tem conta? Criar conta" : "Já tem conta? Entrar"}
        </button>
      </div>
      <div className="text-center">
        <Link
          to="/privacidade"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Política de privacidade
        </Link>
      </div>
    </div>
  );
}
