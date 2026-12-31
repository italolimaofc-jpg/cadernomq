import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { fingerprint } from "@/lib/duplicates";
import type { StoredVersion } from "@/lib/duplicate-review";
import { DuplicateComparison, DuplicateDeleteActions } from "./DuplicateComparison";

export type DuplicatePairGroup = { keep: string; others: string[] };
export function SavedDuplicateReview({ input, load, remove, close }: {
  input: DuplicatePairGroup[];
  load: (ids: string[]) => Promise<StoredVersion[]>;
  remove: (deleted: StoredVersion, kept: StoredVersion) => Promise<void>;
  close: () => void;
}) {
  const [groups, setGroups] = useState(input);
  const [pair, setPair] = useState<[StoredVersion, StoredVersion] | null>(null);
  const [choice, setChoice] = useState<0 | 1 | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const { keep, others } = groups[0] ?? {};
  const other = others?.[0];
  useEffect(() => {
    if (!keep || !other) { close(); return; }
    let live = true;
    setPair(null);
    setChoice(null);
    void load([keep, other]).then((items) => {
      if (!live) return;
      const left = items.find((item) => item.id === keep);
      const right = items.find((item) => item.id === other);
      if (!left || !right || fingerprint(left) !== fingerprint(right)) {
        toast.info("Uma versão mudou ou deixou de estar disponível. Nenhuma questão foi apagada.");
        setGroups((g) => g.slice(1));
        return;
      }
      setPair([left, right]);
    }).catch(() => {
      if (!live) return;
      toast.error("Não foi possível carregar a comparação.");
      close();
    });
    return () => { live = false; };
  }, [keep, other, load, close]);

  async function confirm() {
    if (!pair || choice === null || pending.current) return;
    pending.current = true;
    setBusy(true);
    const kept = pair[choice];
    const deleted = pair[choice === 0 ? 1 : 0];
    try {
      if (kept.id === deleted.id) throw Error("Não foi possível distinguir as cópias.");
      await remove(deleted, kept);
      toast.success("A versão escolhida foi mantida. A outra foi excluída.");
      setGroups(([first, ...rest]) => first && first.others.length > 1
        ? [{ keep: kept.id, others: first.others.slice(1) }, ...rest]
        : rest);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (!pair || pair[0].id !== keep || pair[1].id !== other) return <LoadingBlock kind="text" label="Carregando comparação…" />;
  return <DuplicateComparison key={JSON.stringify([keep, other])} left={pair[0]} right={pair[1]} labels={["Versão 1", "Versão 2"]}
    choice={choice} onChoose={setChoice} busy={busy} onClose={close}
    summary={`Escolha qual versão manter. ${groups.length} grupo(s) ainda em revisão. Nada é apagado até você confirmar.`}>
    <DuplicateDeleteActions busy={busy} choice={choice} onSkip={() => setGroups((g) => g.slice(1))} onConfirm={() => void confirm()} />
  </DuplicateComparison>;
}
