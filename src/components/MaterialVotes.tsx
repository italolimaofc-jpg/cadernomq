import { useRef, useState } from "react";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CommunityVotes, Vote } from "@/lib/community-votes";

export function MaterialVotes({
  id,
  title,
  votes,
}: {
  id: string;
  title: string;
  votes: CommunityVotes;
}) {
  const row = votes.counts?.[id];
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function choose(value: 1 | -1) {
    if (!row || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const desired: Vote = row.my_vote === value ? 0 : value;
      await votes.setVote(id, desired);
    } catch {
      toast.error("Não foi possível registrar seu voto. Tente novamente.");
      void votes.retry();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (votes.failed && !row) {
    return (
      <button
        type="button"
        className="quiet-action min-h-11 text-xs"
        onClick={() => void votes.retry()}
      >
        Recarregar avaliações
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label={`Avaliações de ${title}`}
      className="inline-flex shrink-0 self-center overflow-hidden rounded-lg border border-border"
    >
      {([1, -1] as const).map((value) => {
        const Icon = value === 1 ? ThumbsUp : ThumbsDown;
        const selected = row?.my_vote === value;
        const count = value === 1 ? row?.likes : row?.dislikes;
        const label = value === 1 ? "Curtir" : "Não curtir";
        return (
          <button
            key={value}
            type="button"
            disabled={!row || busy}
            aria-label={`${label} ${title}`}
            aria-pressed={selected}
            title={selected ? "Retirar voto" : label}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60",
              value === -1 && "border-s border-border",
              selected
                ? "bg-accent text-primary-text"
                : "bg-background text-muted-foreground hover:bg-accent hover:text-primary-text",
            )}
            onClick={() => void choose(value)}
          >
            <Icon aria-hidden="true" className={cn("size-4", selected && "fill-current/15")} />
            <span aria-hidden="true">{count ?? "—"}</span>
            <span className="sr-only">{count ?? "Carregando"}</span>
          </button>
        );
      })}
    </div>
  );
}
