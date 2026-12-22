import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
export function RecoveryForm() {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(false),
    [visible, setVisible] = useState(false);
  return (
    <form
      className="paper-card mx-auto grid max-w-md gap-4 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const password = String(new FormData(e.currentTarget).get("newPassword"));
        setBusy(true);
        setErr(false);
        try {
          const { error } = await supabase.auth.updateUser({ password });
          if (error) setErr(true);
        } catch {
          setErr(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="study-title">Redefinir senha</h1>
      <label>
        Nova senha
        <input
          className="field"
          name="newPassword"
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          minLength={6}
          required
          aria-invalid={err}
        />
      </label>
      <button type="button" aria-pressed={visible} onClick={() => setVisible(!visible)}>
        Mostrar senha
      </button>
      {err && (
        <p role="alert">
          Não foi possível atualizar a senha. Tente novamente ou solicite outro link.
        </p>
      )}
      <button className="btn-primary" disabled={busy}>
        Salvar nova senha
      </button>
      <button type="button" onClick={() => void supabase.auth.signOut({ scope: "local" })}>
        Cancelar e sair
      </button>
    </form>
  );
}
