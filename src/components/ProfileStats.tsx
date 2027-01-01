import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

export type ProfileStats = { questions: number; accuracy: number | null; flashcards: number };
const labels = ["Questões", "Acertos", "Flashcards"] as const;

export function ProfileStatsRow({ stats, loading = false }: { stats?: ProfileStats; loading?: boolean }) {
  const values = stats
    ? [stats.questions.toLocaleString("pt-BR"), stats.accuracy == null ? "—" : stats.accuracy + "%", stats.flashcards.toLocaleString("pt-BR")]
    : ["—", "—", "—"];
  return (
    <div aria-busy={loading} className="grid grid-cols-3 divide-x divide-border border-y border-border py-3 text-center">
      {labels.map((label, i) => (
        <div key={label} className="min-w-0 px-1" title={i === 2 ? "Flashcards revisados" : undefined}>
          {loading ? <Skeleton className="mx-auto h-7 w-12 max-w-full rounded" /> :
            <strong className="block text-[24px] font-extrabold leading-7 tabular-nums text-foreground">{values[i]}</strong>}
          <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{label}</span>
        </div>
      ))}
    </div>
  );
}

export async function fetchMyProfileStats(owner: string, signal?: AbortSignal): Promise<ProfileStats> {
  const request = supabase.rpc("caderno_my_profile_stats", { p_owner: owner });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Estatísticas indisponíveis.");
  const questions = data["questions"], accuracy = data["accuracy"], flashcards = data["flashcards"];
  if (
    typeof questions !== "number" || !Number.isSafeInteger(questions) || questions < 0 ||
    typeof flashcards !== "number" || !Number.isSafeInteger(flashcards) || flashcards < 0 ||
    (accuracy !== null && (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100))
  ) throw new Error("Estatísticas indisponíveis.");
  return { questions, accuracy, flashcards };
}

export function AccountStats({ owner, offline }: { owner: string; offline: boolean }) {
  const stats = useQuery({
    queryKey: ["my-profile-stats", owner],
    queryFn: ({ signal }) => fetchMyProfileStats(owner, signal),
    enabled: !offline,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
  });
  return (
    <section aria-label="Estatísticas" className="min-w-0 space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estatísticas</h3>
      {offline ? (
        <>
          <ProfileStatsRow />
          <p className="text-xs text-muted-foreground">Conecte-se para atualizar suas estatísticas.</p>
        </>
      ) : stats.isPending ? (
        <>
          <ProfileStatsRow loading />
          <span className="sr-only" role="status">Carregando estatísticas.</span>
        </>
      ) : stats.isError || !stats.data ? (
        <>
          <ProfileStatsRow />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <p role="alert">Não foi possível carregar as estatísticas.</p>
            <Button type="button" variant="ghost" size="sm" disabled={stats.isFetching} onClick={() => void stats.refetch()}>Tentar novamente</Button>
          </div>
        </>
      ) : <ProfileStatsRow stats={stats.data} />}
    </section>
  );
}