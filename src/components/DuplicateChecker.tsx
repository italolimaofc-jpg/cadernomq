import { useCallback, useState } from "react";
import { ChevronRight, FileSearch } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SavedDuplicateReview, type DuplicatePairGroup } from "./SavedDuplicateReview";
import { getPublicVersions } from "@/lib/public-duplicate-review";
import { fingerprint } from "@/lib/duplicates";
import type { StoredVersion } from "@/lib/duplicate-review";

type Group = { keep_id: string; remove_ids: string[] };
export function DuplicateChecker({ onDone, presentation = "default" }: { onDone: () => void; presentation?: "default" | "admin" }) {
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState<DuplicatePairGroup[] | null>(null);
  const close = useCallback(() => setGroups(null), []);
  async function check() {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("find_public_duplicate_groups");
      if (error) throw error;
      const matches = ((data ?? []) as Group[]).map((g) => ({ keep: g.keep_id, others: g.remove_ids.filter((id) => id !== g.keep_id) })).filter((g) => g.others.length);
      if (matches.length) setGroups(matches);
      else toast.success("Nenhuma questão repetida encontrada.");
    } catch { toast.error("Não foi possível verificar as repetidas."); }
    finally { setBusy(false); }
  }
  async function remove(deleted: StoredVersion, kept: StoredVersion) {
    const current = await getPublicVersions([deleted.id, kept.id]);
    if (current.length !== 2 || current.some((item) => fingerprint(item) !== fingerprint(kept))) {
      throw Error("Uma das questões foi alterada. Verifique as repetidas novamente.");
    }
    const target = current.find((item) => item.id === deleted.id)!;
    const { data, error } = await supabase.from("public_questions").delete().eq("id", target.id)
      .eq("statement", target.statement).eq("options", JSON.stringify(target.options)).eq("answer", target.answer ?? "").select("id").maybeSingle();
    if (error || data?.id !== deleted.id) throw Error("A exclusão não foi confirmada. Verifique as repetidas novamente.");
    onDone();
  }
  return <>
    {presentation === "admin" ? (
      <button type="button" className="public-admin-action" aria-label={busy ? "Verificando…" : "Verificar repetidas"} disabled={busy || !!groups} onClick={() => void check()}>
        <span className="public-admin-action-icon"><FileSearch aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 text-start">
          <span className="block font-semibold">{busy ? "Verificando…" : "Verificar repetidas"}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">Localizar questões duplicadas no banco.</span>
        </span>
        <ChevronRight className="public-admin-action-chevron" aria-hidden="true" />
      </button>
    ) : <button className="chip min-h-10" disabled={busy || !!groups} onClick={() => void check()}>{busy ? "Verificando…" : "Verificar repetidas"}</button>}
    {groups && <SavedDuplicateReview input={groups} load={getPublicVersions} remove={remove} close={close} />}
  </>;
}
