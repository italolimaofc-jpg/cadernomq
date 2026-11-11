import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { startNativeGoogle } from "@/lib/native-auth";

export function AuthForm() {
  const [mode, setMode] = useState<"entrar" | "criar">("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error("E-mail ou senha incorretos.");
      } else {
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: window.location.origin, data: { display_name: name } },
        });
        if (error) throw error;
        if (!data.session) toast.success("Conta criada! Confirme pelo link enviado ao seu e-mail.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao entrar");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) { await startNativeGoogle(); return; }
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin });
    if (r.error) toast.error("Não foi possível entrar com o Google.");
  }

  return (
    <div className="mx-auto max-w-sm space-y-6 py-10">
      <div>
        <h1 className="font-display text-4xl">{mode === "entrar" ? "Entrar" : "Criar conta"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Suas questões, erros e comentários ficam salvos na sua conta.</p>
      </div>
      <div className="paper-card space-y-4 p-6">
        <button type="button" className="chip w-full justify-center py-2" onClick={google}>Continuar com Google</button>
        <p className="text-center text-xs text-muted-foreground">ou</p>
        <form onSubmit={submit} className="space-y-3">
          {mode === "criar" && (
            <input className="auth-input" placeholder="Seu nome" value={name} onChange={(e) => setName(e.target.value)} required />
          )}
          <input className="auth-input" type="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="auth-input" type="password" placeholder="Senha (mín. 6 caracteres)" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Aguarde…" : mode === "entrar" ? "Entrar" : "Criar conta"}</button>
        </form>
        <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setMode(mode === "entrar" ? "criar" : "entrar")}>
          {mode === "entrar" ? "Não tem conta? Criar conta" : "Já tem conta? Entrar"}
        </button>
      </div>
    </div>
  );
}
