import { LoadingBlock } from "@/components/ui/skeleton";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRole } from "@/lib/account";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/relatos")({
  head: () => ({
    meta: [
      { title: "Erros reportados — Caderno" },
      { name: "description", content: "Relatos de erros enviados pelos alunos nas questões do Banco Público." },
      { property: "og:title", content: "Erros reportados — Caderno" },
      { property: "og:description", content: "Moderação de erros reportados no Banco Público." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Relatos,
});

type R = { id: string; question_id: string; user_email: string | null; category: string; description: string | null; status: string; created_at: string };
type Q = { id: string; statement: string; subject: string; answer: string };

function Relatos() {
  const { data: isAdmin, isPending, isError } = useAdminRole();
  const [st, setSt] = useState("pendente");
  const [result, setResult] = useState<{ filter: string; rows: R[]; questions: Record<string, Q> }>();
  const [failed, setFailed] = useState<string>();
  const [revision, refresh] = useState(0);
  const current = result?.filter === st ? result : undefined;
  const list = current?.rows ?? [];
  const qs = current?.questions ?? {};
  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(undefined);
    async function load() {
      const { data, error } = await supabase.from("question_reports").select("*").eq("status", st)
        .order("created_at", { ascending: false }).abortSignal(signal);
      if (error) throw error;
      const ids = [...new Set(data.map((r) => r.question_id))];
      let questions: Record<string, Q> = {};
      if (ids.length) {
        const { data: q, error: questionError } = await supabase.from("public_questions")
          .select("id,statement,subject,answer").in("id", ids).abortSignal(signal);
        if (questionError && !signal.aborted) toast.error("Não foi possível carregar o texto das questões.");
        questions = Object.fromEntries((q ?? []).map((x) => [x.id, x]));
      }
      if (!signal.aborted) setResult({ filter: st, rows: data as R[], questions });
    }
    void load().catch(() => { if (!signal.aborted) setFailed(st); });
    return () => controller.abort();
  }, [st, isAdmin, revision]);

  async function setStatus(id: string, status: string) {
    const { error } = await supabase.from("question_reports").update({ status, resolved_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(status === "resolvido" ? "Marcado como resolvido" : "Relato descartado");
    refresh(n => n + 1);
  }

  if (isPending) return <LoadingBlock kind="text" label="Verificando acesso…" />;
  if (isError) return <p role="alert" className="py-16 text-center text-muted-foreground">Não foi possível verificar o acesso.</p>;
  if (!isAdmin) return <p className="py-16 text-center text-muted-foreground">Página disponível apenas para administradores.</p>;
  return (
    <div className="report-catalog space-y-6">
      <h1 className="page-title">Erros reportados</h1>
      <div className="report-status flex gap-2" role="group" aria-label="Situação dos relatos">
        {["pendente", "resolvido", "descartado"].map((s) => <button key={s} aria-pressed={st === s} className={cn("chip capitalize", st === s && "chip-active")} onClick={() => setSt(s)}>{s}</button>)}
      </div>
      {failed === st && <div role="alert">Não foi possível carregar os relatos. <button className="chip" onClick={() => refresh(n => n + 1)}>Tentar novamente</button></div>}
      {!current && failed !== st && <LoadingBlock kind="list" label="Carregando relatos…" />}
      {current && failed !== st && !list.length && <p className="text-muted-foreground">Nenhum relato {st}.</p>}
      {list.map((r) => {
        const q = qs[r.question_id];
        return (
          <article key={r.id} className="paper-card space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="chip chip-active">{r.category}</span>
              <span className="text-muted-foreground">{r.user_email ?? "—"} · {new Date(r.created_at).toLocaleString("pt-BR")}</span>
            </div>
            {r.description && <p className="whitespace-pre-line">{r.description}</p>}
            <div className="rounded border border-border bg-muted/40 p-3">
              {q ? <><p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">{q.subject} · Gabarito: {q.answer}</p><p className="line-clamp-4">{q.statement}</p></> : <p className="text-muted-foreground">Questão removida.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {q && <Link to="/banco-publico" search={{ q: r.question_id }} className="chip">Abrir questão</Link>}
              {r.status === "pendente" && <>
                <button className="chip" onClick={() => void setStatus(r.id, "resolvido")}>✓ Resolvido</button>
                <button className="chip" onClick={() => void setStatus(r.id, "descartado")}>✕ Descartar</button>
              </>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
