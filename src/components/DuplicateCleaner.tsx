import { useEffect, useState } from "react";
import { registerNativeBack } from "@/lib/native-back";
import { toast } from "sonner";
import { findDuplicateGroups } from "@/lib/duplicates";

type Q = { id: string; statement: string; options?: unknown; answer?: string | null };

export function DuplicateCleaner<T extends Q>({ questions, keepScore, remove, className = "self-start text-xs text-muted-foreground underline" }: { questions: T[]; keepScore?: (q: T) => number; remove: (ids: string[]) => Promise<void>; className?: string }) {
  const [groups, setGroups] = useState<ReturnType<typeof findDuplicateGroups<T>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!groups) return;
    return registerNativeBack(() => { if (!busy) setGroups(null); });
  }, [groups, busy]);
  const count = groups?.reduce((n, g) => n + g.remove.length, 0) ?? 0;

  function check() {
    const g = findDuplicateGroups(questions, keepScore);
    if (!g.length) toast.success("Nenhuma questão repetida encontrada no banco.");
    else setGroups(g);
  }
  async function run() {
    if (!groups) return;
    setBusy(true);
    try {
      await remove(groups.flatMap((g) => g.remove.map((q) => q.id)));
      toast.success(`${count} questões repetidas apagadas`);
      setGroups(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao apagar");
    } finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" className={className} onClick={check}>Verificar repetidas</button>
      {groups && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4" onClick={() => !busy && setGroups(null)}>
          <div className="paper-card max-h-[85vh] w-full max-w-2xl space-y-3 overflow-auto p-6" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-2xl">Questões duplicadas no banco</p>
            <p className="text-sm text-muted-foreground">{groups.length} grupos com enunciado, opções e gabarito iguais. A cópia com histórico (ou a mais antiga) será mantida.</p>
            <ul className="space-y-2 text-sm">
              {groups.map((g) => (
                <li key={g.keep.id} className="rounded bg-muted p-2">
                  <p className="line-clamp-2">{g.keep.statement}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <span className="text-foreground">Mantida: 1</span> ·{" "}
                    <span className="text-destructive">Apagadas: {g.remove.length}</span>
                  </p>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={busy} onClick={run}>{busy ? "Apagando…" : `Apagar ${count} cópias repetidas`}</button>
              <button type="button" className="chip" disabled={busy} onClick={() => setGroups(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
