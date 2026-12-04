import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Group = { duplicates: number; statement: string; keep_id: string; remove_ids: string[] };

export function DuplicateChecker({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);

  async function check() {
    setBusy(true);
    const { data, error } = await supabase.rpc("find_public_duplicate_groups");
    setBusy(false);
    if (error) { toast.error("Não foi possível verificar as repetidas."); return; }
    setGroups((data ?? []) as Group[]);
    setOpen(true);
  }

  async function removeAll() {
    const ids = groups.flatMap((g) => g.remove_ids);
    if (!ids.length || !confirm(`Excluir ${ids.length} cópia(s) excedente(s)? A questão principal de cada grupo será mantida.`)) return;
    setBusy(true);
    try {
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from("public_questions").delete().in("id", ids.slice(i, i + 200));
        if (error) throw error;
      }
      toast.success(`${ids.length} cópia(s) excluída(s)`);
      setGroups([]);
      setOpen(false);
      onDone();
    } catch { toast.error("Falha ao excluir as cópias."); } finally { setBusy(false); }
  }

  const total = groups.reduce((n, g) => n + g.duplicates, 0);
  return (
    <>
      <button className="chip min-h-10" disabled={busy} onClick={() => void check()}>{busy && !open ? "Verificando…" : "Verificar repetidas"}</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Questões repetidas</DialogTitle>
            <DialogDescription>{groups.length ? `${groups.length} grupo(s) com ${total} cópia(s) excedente(s).` : "Nenhuma questão repetida encontrada."}</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2">
            {groups.slice(0, 200).map((g) => (
              <li key={g.keep_id} className="rounded border border-border p-2 text-sm">
                <p className="line-clamp-3 break-words">{g.statement}</p>
                <p className="mt-1 text-xs text-muted-foreground">{g.duplicates} cópia(s) a excluir</p>
              </li>
            ))}
          </ul>
          {groups.length > 0 && <Button variant="destructive" className="min-h-10" disabled={busy} onClick={() => void removeAll()}>Excluir todas as cópias excedentes</Button>}
        </DialogContent>
      </Dialog>
    </>
  );
}
