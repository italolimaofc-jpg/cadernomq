import { LoadingBlock } from "@/components/ui/skeleton";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Crown,
  Flame,
  Layers,
  Medal,
  Target,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { groupRpc, type Group } from "@/lib/study-groups";
import { ProfileAvatar } from "@/components/ProfileIdentity";

type Period = "week" | "month" | "all";
type GoalKind = "question" | "deck";
type Goal = {
  id: string;
  day: string;
  kind: GoalKind;
  area: string;
  subject: string;
  target: number;
  bonus: number;
  progress: number;
  source?: "public" | "group" | "catalog" | "any" | null;
};
type Goals = { day: string; goals: Goal[] };
type Ranked = {
  user_id: string;
  name: string;
  avatar_path: string | null;
  points: number;
  rank: number;
};
type Ranking = {
  day: string;
  start: string | null;
  total: number;
  me: Ranked | null;
  podium: Ranked[];
  items: Ranked[];
};
const periodLabels: Record<Period, string> = { week: "Semana", month: "Mês", all: "Geral" };
function completionPercent(progress: number, target: number) {
  return Math.min(100, Math.max(0, Math.round((progress / Math.max(1, target)) * 100)));
}
function dateLabel(date: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
}
function Meter({ value, done = false }: { value: number; done?: boolean }) {
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label="Progresso"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${done ? "bg-success" : "bg-primary"}`}
        style={{ width: value + "%" }}
      />
    </div>
  );
}
function LoadError({ retry }: { retry: () => void }) {
  return (
    <div className="status-panel flex flex-wrap items-center gap-2" role="alert">
      Não foi possível carregar a competição.{" "}
      <Button variant="outline" onClick={retry}>
        Tentar novamente
      </Button>
    </div>
  );
}
export function StudyCompetition({
  group,
  owner,
  tab,
  onTab,
}: {
  group: Group;
  owner: string;
  tab: "ranking" | "goals";
  onTab: (t: "goals" | "ranking") => void;
}) {
  const goalQuery = useQuery({
    queryKey: ["study-competition", owner, group.id, "goals"],
    queryFn: ({ signal }) =>
      groupRpc<Goals>("study_competition_goals_today", { p_group: group.id }, signal),
    retry: false,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });
  const [period, setPeriod] = useState<Period>("week"),
    [page, setPage] = useState(0);
  const ranking = useQuery({
    queryKey: ["study-competition", owner, group.id, "rank", period, page],
    queryFn: ({ signal }) =>
      groupRpc<Ranking>(
        "study_competition_ranking",
        { p_group: group.id, p_period: period, p_offset: page * 24 },
        signal,
      ),
    enabled: tab === "ranking",
    retry: false,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });
  const goals = goalQuery.data?.goals ?? [];
  const done = goals.filter((g) => g.progress >= g.target).length;
  if (tab === "goals")
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="study-section-title">Metas diárias</h2>
            <p className="text-sm text-muted-foreground">
              {goalQuery.data
                ? dateLabel(goalQuery.data.day) + " · Seu progresso de hoje"
                : "Seu progresso de hoje"}
            </p>
          </div>
          <span className="chip inline-flex items-center gap-1">
            <Clock3 className="size-3" /> Sorteio diário · Brasília
          </span>
        </div>
        {goalQuery.isPending ? (
          <LoadingBlock kind="stats" label="Carregando metas…" />
        ) : goalQuery.isError && !goalQuery.data ? (
          <LoadError retry={() => void goalQuery.refetch()} />
        ) : (
          <>
            <div className="paper-card flex items-center justify-between gap-4 bg-gradient-to-br from-brand-wine to-card p-5 sm:p-6 border-ring/25">
              <div className="min-w-0 flex-1 space-y-2">
                <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-primary-text">
                  <Flame className="size-4" /> PROGRESSO DO DIA
                </p>
                <h3 className="font-display text-2xl">
                  {goals.length
                    ? `Você completou ${done} de ${goals.length} metas`
                    : "Nenhuma meta publicada hoje"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {goals.length
                    ? `Ainda há ${goals.filter((g) => g.progress < g.target).reduce((n, g) => n + g.bonus, 0)} pontos de bônus disponíveis.`
                    : "Continue estudando para acumular pontos da competição."}
                </p>
                <Meter value={goals.length ? completionPercent(done, goals.length) : 0} />
              </div>
              <Target className="hidden size-20 text-primary-text/50 sm:block" strokeWidth={1.25} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {goals.map((g) => (
                <GoalCard key={g.id} goal={g} groupId={group.id} />
              ))}
            </div>
            <div className="text-sm text-muted-foreground">
              As duas metas são sorteadas automaticamente a cada dia e são iguais para todos os
              membros. O bônus é concedido uma vez por meta e dia. Questões diferentes valem 2
              pontos; flashcards diferentes revisados valem 1 ponto. A contagem diária considera o
              horário de Brasília e a chegada da resposta ao servidor.
            </div>
          </>
        )}
      </div>
    );
  const data = ranking.data;
  const me = data?.me;
  const podium = data?.podium ?? [];
  const next = podium[2];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="study-section-title">Classificação</h2>
          <p className="text-sm text-muted-foreground">
            {data?.start
              ? `${dateLabel(data.start)} a ${dateLabel(data.day)}`
              : "Competição do grupo"}
          </p>
        </div>
        <div
          className="flex gap-1 rounded-full border border-border bg-card p-1"
          role="group"
          aria-label="Período da classificação"
        >
          {(["week", "month", "all"] as const).map((p) => (
            <Button
              size="sm"
              variant={period === p ? "secondary" : "ghost"}
              aria-pressed={period === p}
              key={p}
              onClick={() => {
                setPage(0);
                setPeriod(p);
              }}
            >
              {periodLabels[p]}
            </Button>
          ))}
        </div>
      </div>
      {ranking.isPending ? (
        <LoadingBlock kind="table" label="Carregando classificação…" />
      ) : ranking.isError && !ranking.data ? (
        <LoadError retry={() => void ranking.refetch()} />
      ) : (
        data && (
          <>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
              <section className="paper-card overflow-hidden bg-gradient-to-b from-card to-brand-wine/40 p-4 sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground tracking-wide">
                  <Trophy className="size-5 text-primary-text" /> PÓDIO{" "}
                  {period === "week" ? "DA SEMANA" : period === "month" ? "DO MÊS" : "GERAL"}
                </h3>
                {podium.length ? (
                  <div className="flex items-end justify-center gap-2 sm:gap-4 pt-5">
                    {[1, 0, 2].map((i) => (
                      <PodiumCard key={i} item={podium[i]} index={i} />
                    ))}
                  </div>
                ) : (
                  <div className="py-12 text-center text-sm text-muted-foreground">
                    <Trophy className="mx-auto mb-3 size-10 text-primary-text" />O pódio será
                    preenchido com os primeiros pontos.
                  </div>
                )}
              </section>
              <section className="paper-card space-y-3 p-5">
                <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground">
                  <Target className="size-5 text-primary-text" /> SUA POSIÇÃO
                </p>
                <div className="font-display text-5xl">
                  {me && me.points > 0 ? `${me.rank}º` : "—"}
                </div>
                <p className="text-xl font-semibold">{me?.points ?? 0} pontos</p>
                {me && next && me.rank > next.rank && (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Faltam {Math.max(1, next.points - me.points + 1)} pontos para superar o
                      terceiro participante.
                    </p>
                    <Meter value={completionPercent(me.points, next.points + 1)} />
                  </>
                )}
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <span>Metas de hoje</span>
                  <strong>
                    {done}/{goals.length}
                  </strong>
                </div>
                <Button className="w-full" onClick={() => onTab("goals")}>
                  Ver metas <ArrowRight />
                </Button>
              </section>
            </div>
            <section className="paper-card overflow-hidden">
              <div className="flex justify-between items-center p-4">
                <h3 className="study-section-title">Todos os participantes</h3>
                <span className="text-xs text-muted-foreground">{data.total} membros</span>
              </div>
              {data.items.map((r) => (
                <div
                  key={r.user_id}
                  className={`flex items-center gap-3 px-4 py-3 border-t border-border ${r.user_id === owner ? "bg-brand-wine/60" : ""}`}
                >
                  <span className="w-7 shrink-0 text-sm font-semibold text-muted-foreground">
                    {r.points > 0 ? `${r.rank}º` : "—"}
                  </span>
                  <ProfileAvatar name={r.name} path={r.avatar_path} />
                  <span className="flex-1 min-w-0 break-words font-medium">
                    {r.name}{" "}
                    {r.user_id === owner && <small className="text-muted-foreground">(você)</small>}
                  </span>
                  <strong className="whitespace-nowrap">
                    {r.points} <small className="text-muted-foreground">pts</small>
                  </strong>
                </div>
              ))}
              {(page > 0 || data.total > 24) && (
                <div className="flex justify-between gap-2 p-3 border-t border-border">
                  <Button
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((v) => v - 1)}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    disabled={(page + 1) * 24 >= data.total}
                    onClick={() => setPage((v) => v + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              )}
            </section>
            <p className="text-xs text-muted-foreground">
              Empates ocupam a mesma posição. Apenas membros ativos aparecem na classificação. As
              metas concluídas adicionam o bônus automaticamente.
            </p>
          </>
        )
      )}
    </div>
  );
}

function PodiumCard({ item, index }: { item: Ranked | undefined; index: number }) {
  const style = [
    { c: "#e5bd72", h: 86 },
    { c: "#b5bac6", h: 58 },
    { c: "#bd8a62", h: 42 },
  ][index]!;
  const color = item
    ? (["#e5bd72", "#b5bac6", "#bd8a62"][Math.min(2, item.rank - 1)] ?? style.c)
    : style.c;
  return (
    <div
      className="flex w-full max-w-40 min-w-0 flex-col items-center gap-2 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
      style={{ color }}
    >
      {item ? (
        <>
          {index === 0 ? <Crown className="size-6" /> : <Medal />}
          <div className="rounded-full border-2 p-1" style={{ borderColor: color }}>
            <ProfileAvatar
              name={item.name}
              path={item.avatar_path}
              className="size-12 sm:size-16 text-lg"
            />
          </div>
          <strong className="max-w-full truncate text-sm text-foreground">{item.name}</strong>
          <strong>
            {item.points} <small>pts</small>
          </strong>
        </>
      ) : (
        <span className="text-muted-foreground text-xs">—</span>
      )}
      <div
        className="grid w-full place-items-center rounded-t-xl border border-b-0 font-display text-xl"
        style={{ height: style.h, borderColor: color + "66", backgroundColor: color + "16" }}
      >
        {item?.rank ?? index + 1}º
      </div>
    </div>
  );
}
function GoalCard({ goal: g, groupId }: { goal: Goal; groupId: string }) {
  const anyTopic = g.area === "*";
  const done = g.progress >= g.target;
  return (
    <article className="paper-card flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div
          className={`p-3 rounded-xl ${done ? "bg-success-soft text-success-foreground" : "bg-brand-wine text-primary-text"}`}
        >
          {g.kind === "question" ? <ClipboardList /> : <Layers />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">
            {g.kind === "question" ? "QUESTÕES" : "FLASHCARDS"}
          </p>
          <h3 className="font-semibold break-words">
            {anyTopic ? "Qualquer assunto" : g.subject || g.area}
          </h3>
          <p className="text-xs text-muted-foreground break-words">
            {anyTopic ? "Estude qualquer área" : g.subject ? g.area : "Qualquer assunto da área"}
          </p>
        </div>
        <span
          className={`chip shrink-0 ${done ? "text-success-foreground bg-success-soft" : "bg-brand-wine text-primary-text"}`}
        >
          +{g.bonus} pts
        </span>
      </div>
      <div className="mt-auto space-y-2">
        <div className="flex justify-between text-sm">
          <strong>
            {g.progress} de {g.target}
          </strong>
          <span className="text-muted-foreground">{completionPercent(g.progress, g.target)}%</span>
        </div>
        <Meter value={completionPercent(g.progress, g.target)} done={done} />
        <div className="flex flex-wrap justify-between gap-2 items-center">
          {done ? (
            <span className="text-xs text-success-foreground flex items-center gap-1">
              <CheckCircle2 className="size-4" /> Concluída · bônus recebido
            </span>
          ) : (
            <>
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock3 className="size-4" /> Até 23:59
              </span>
              <Button size="sm" variant="outline" asChild>
                {g.kind === "question" ? (
                  <Link
                    to="/banco-publico"
                    search={{
                      area: anyTopic ? [] : [g.area],
                      subject: g.subject ? [g.subject] : [],
                    }}
                  >
                    Estudar <ArrowRight />
                  </Link>
                ) : (
                  <Link
                    to="/flashcards"
                    search={{ area: anyTopic ? "" : g.area, subject: g.subject }}
                  >
                    Estudar <ArrowRight />
                  </Link>
                )}
              </Button>
            </>
          )}
        </div>
        {!done && g.kind === "deck" && g.source === "catalog" && (
          <p className="text-xs text-muted-foreground">
            Se ainda não tiver um baralho nesse tema, crie um na área de flashcards ou compartilhe
            um com o grupo.
          </p>
        )}
        {!done && g.kind === "deck" && g.source === "group" && (
          <Button variant="ghost" size="sm" asChild>
            <Link
              to="/comunidade"
              search={{ group: groupId, groupTab: true, groupView: "materials" }}
            >
              Ver baralhos do grupo
            </Link>
          </Button>
        )}
        {!done && g.kind === "deck" && g.source === "public" && (
          <Button variant="ghost" size="sm" asChild>
            <Link
              to="/comunidade"
              search={{ deckTab: true, deckArea: g.area, deckSubject: g.subject }}
            >
              Buscar baralhos da comunidade
            </Link>
          </Button>
        )}
      </div>
    </article>
  );
}
