import { ChevronRight, FileSearch } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { findDuplicateGroups, fingerprint } from "@/lib/duplicates";
import type { StoredVersion } from "@/lib/duplicate-review";
import { SavedDuplicateReview, type DuplicatePairGroup } from "./SavedDuplicateReview";

export function DuplicateCleaner<T extends StoredVersion>({
  questions,
  keepScore,
  remove,
  className = "self-start text-xs text-muted-foreground underline",
  presentation = "default",
}: {
  questions: T[];
  keepScore?: (q: T) => number;
  remove: (deleted: StoredVersion, kept: StoredVersion) => Promise<void>;
  className?: string;
  presentation?: "default" | "admin";
}) {
  const [groups, setGroups] = useState<DuplicatePairGroup[] | null>(null);
  const latest = useRef({ questions, keepScore });
  latest.current = { questions, keepScore };
  const load = useCallback(
    async (ids: string[]) =>
      latest.current.questions
        .filter((q) => ids.includes(q.id))
        .map((q) => ({ ...q, history: (latest.current.keepScore?.(q) ?? 0) > 0 })),
    [],
  );
  const close = useCallback(() => setGroups(null), []);
  const check = () => {
    const matches = findDuplicateGroups(questions, keepScore).map((g) => ({
      keep: g.keep.id,
      others: g.remove.map((q) => q.id),
    }));
    if (!matches.length) toast.success("Nenhuma questão repetida encontrada.");
    else setGroups(matches);
  };
  async function removePair(deleted: StoredVersion, kept: StoredVersion) {
    const current = await load([deleted.id, kept.id]);
    if (current.length !== 2 || current.some((q) => fingerprint(q) !== fingerprint(kept)))
      throw Error("As versões mudaram. Verifique as repetidas novamente.");
    await remove(deleted, kept);
  }
  return (
    <>
      {presentation === "admin" ? (
        <button
          type="button"
          className="public-admin-action"
          disabled={!!groups}
          onClick={check}
          aria-label="Verificar repetidas"
        >
          <span className="public-admin-action-icon">
            <FileSearch aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 text-start">
            <span className="block font-semibold">Verificar repetidas</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Localizar questões duplicadas no banco.
            </span>
          </span>
          <ChevronRight className="public-admin-action-chevron" aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className={className} disabled={!!groups} onClick={check}>
          Verificar repetidas
        </button>
      )}
      {groups && (
        <SavedDuplicateReview input={groups} load={load} remove={removePair} close={close} />
      )}
    </>
  );
}
