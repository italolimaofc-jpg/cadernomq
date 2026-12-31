import { LoadingBlock } from "@/components/ui/skeleton";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/lib/store";
import { OWNER_EMAIL } from "@/lib/owner";
import { addAdmin, listAdmins, removeAdmin } from "@/lib/admins.functions";

export const Route = createFileRoute("/admins")({
  head: () => ({
    meta: [
      { title: "Administradores — Caderno" },
      { name: "description", content: "Gerencie quem pode editar o Banco Público." },
      { property: "og:title", content: "Administradores — Caderno" },
      { property: "og:description", content: "Gerenciamento de administradores." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Admins,
});

function Admins() {
  const { session } = useSession();
  const isOwner = session?.user.email?.toLowerCase() === OWNER_EMAIL;
  const list = useServerFn(listAdmins), add = useServerFn(addAdmin), rm = useServerFn(removeAdmin);
  const [admins, setAdmins] = useState<{ id: string; email: string }[]>();
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try { setAdmins(await list()); }
    catch (error) {
      setFailed(true);
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar administradores.");
    }
  }, [list]);
  useEffect(() => { if (isOwner) void load(); }, [isOwner, load]);

  if (!isOwner) return <p className="py-16 text-center text-muted-foreground">Página não encontrada.</p>;

  return (
    <div className="admin-catalog space-y-6">
      <h1 className="page-title">Administradores</h1>
      <form data-study-form="" className="paper-card flex flex-wrap gap-2 p-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try { await add({ data: { email } }); toast.success("Administrador adicionado"); setEmail(""); await load(); }
        catch (err) { toast.error(err instanceof Error ? err.message : "Erro"); }
        setBusy(false);
      }}>
        <input type="email" required className="tag-input flex-1" aria-label="E-mail da conta" placeholder="E-mail da conta" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn-primary" disabled={busy}>Tornar administrador</button>
      </form>
      {failed && <div role="alert">Não foi possível carregar administradores. <button className="chip" onClick={() => void load()}>Tentar novamente</button></div>}
      {!admins && !failed && <LoadingBlock kind="table" label="Carregando administradores…" />}
      {admins?.length === 0 && !failed && <p>Nenhum administrador cadastrado.</p>}
      <ul className="paper-card divide-y divide-border">
        {admins?.map((a) => (
          <li key={a.id} className="flex items-center justify-between p-3 text-sm">
            <span className="admin-email">{a.email}</span>
            {a.email.toLowerCase() !== OWNER_EMAIL && (
              <button
                className="text-primary-text underline"
                onClick={async () => {
                  if (!confirm(`Remover ${a.email} dos administradores?`)) return;
                try { await rm({ data: { id: a.id } }); await load(); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro"); }
              }}>Remover</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
