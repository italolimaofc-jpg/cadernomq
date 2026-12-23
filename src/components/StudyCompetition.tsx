import { useRef, useState } from "react";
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
  Plus,
  Target,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { groupRpc, type Group } from "@/lib/study-groups";
import { usePublicQuestionMeta } from "@/lib/public-bank";
import { ProfileAvatar } from "@/components/ProfileIdentity";
import { toast } from "sonner";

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
    [page, setPage] = useState(0),
    [creating, setCreating] = useState(false);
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
          {group.role !== "member" && goalQuery.data && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nova meta
            </Button>
          )}
        </div>
        {goalQuery.isPending ? (
          <p role="status" className="status-panel">
            Carregando metas…
          </p>
        ) : goalQuery.isError ? (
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {goals.map((g) => (
                <GoalCard key={g.id} goal={g} />
              ))}
            </div>
            <div className="text-sm text-muted-foreground">
              O bônus é concedido uma vez por meta e dia. Questões diferentes valem 2 pontos;
              flashcards diferentes revisados valem 1 ponto. A contagem diária considera o horário
              de Brasília e a chegada da resposta ao servidor.
            </div>
          </>
        )}
        {creating && goalQuery.data && (
          <CreateGoal
            group={group}
            today={goalQuery.data.day}
            close={() => setCreating(false)}
            saved={async () => {
              await goalQuery.refetch();
              setCreating(false);
            }}
          />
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
        <p role="status" className="status-panel">
          Carregando classificação…
        </p>
      ) : ranking.isError ? (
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
function GoalCard({ goal: g }: { goal: Goal }) {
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
          <h3 className="font-semibold break-words">{g.subject || g.area}</h3>
          <p className="text-xs text-muted-foreground break-words">
            {g.subject ? g.area : "Qualquer assunto da área"}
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
                    search={{ area: [g.area], subject: g.subject ? [g.subject] : [] }}
                  >
                    Estudar <ArrowRight />
                  </Link>
                ) : (
                  <Link to="/flashcards" search={{ area: g.area, subject: g.subject }}>
                    Estudar <ArrowRight />
                  </Link>
                )}
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

function CreateGoal({
  group,
  today,
  close,
  saved,
}: {
  group: Group;
  today: string;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const meta = usePublicQuestionMeta();
  const [kind, setKind] = useState<GoalKind>("question"),
    [area, setArea] = useState(""),
    [subject, setSubject] = useState(""),
    [target, setTarget] = useState(30),
    [bonus, setBonus] = useState(50),
    [day, setDay] = useState(today),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const areas = [
    ...new Set((meta.data ?? []).filter((m) => m.kind === "area").map((m) => m.value)),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const subjects = [
    ...new Set(
      (meta.data ?? [])
        .filter((m) => m.kind === "subject" && m.parent === area)
        .map((m) => m.value),
    ),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await groupRpc("study_competition_create_goal", {
        p_group: group.id,
        p_day: day,
        p_kind: kind,
        p_area: area,
        p_subject: subject,
        p_target: target,
        p_bonus: bonus,
      });
      toast.success("Meta publicada.");
      await saved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível publicar a meta.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Nova meta diária</DialogTitle>
          <DialogDescription>
            Defina uma atividade específica e quantos pontos ela vale.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset className="space-y-2">
            <legend className="text-sm">Atividade</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["question", "deck"] as const).map((k) => (
                <label
                  key={k}
                  className={`flex items-center gap-2 rounded-xl border p-3 ${kind === k ? "border-ring bg-primary/5" : "border-border"}`}
                >
                  <input
                    type="radio"
                    name="activity"
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  {k === "question" ? (
                    <ClipboardList className="size-5" />
                  ) : (
                    <Layers className="size-5" />
                  )}
                  {k === "question" ? "Questões" : "Flashcards"}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm space-y-1">
            Área
            <select
              className="field"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setSubject("");
              }}
              required
            >
              <option value="">
                {meta.isPending ? "Carregando áreas…" : "Selecione uma área"}
              </option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm space-y-1">
            Assunto
            <select
              className="field"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={!area}
            >
              <option value="">Todos os assuntos</option>
              {subjects.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm space-y-1">
              Quantidade
              <input
                className="field"
                type="number"
                min={1}
                max={300}
                required
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
              />
            </label>
            <label className="block text-sm space-y-1">
              Pontos de bônus
              <input
                className="field"
                type="number"
                min={1}
                max={200}
                required
                value={bonus}
                onChange={(e) => setBonus(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="block text-sm space-y-1">
            Data
            <input
              className="field"
              type="date"
              min={today}
              value={day}
              required
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            A meta publicada é fixa e termina às 23:59 no horário de Brasília. O bônus é único por
            participante; não altera pontos de revisão anteriores.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancelar
            </Button>
            <Button disabled={busy || !area || meta.isError} type="submit">
              {busy ? "Publicando…" : "Publicar meta"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
