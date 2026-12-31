import { LoadingLine } from "@/components/ui/skeleton";
import { ModalityPicker } from "@/components/ModalityPicker";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { preparedExam, clearPreparedExam } from "@/lib/exam-filters";
import { createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, RotateCcw, X } from "lucide-react";
import { SwipeList } from "@/components/SwipeList";
import { grade, useSession, useStore, type Question } from "@/lib/store";
import { buildSimulado, filterSimuladoQuestions } from "@/lib/simulado";
import {
  isSimuladoExpired,
  readSimuladoDrafts,
  removeSimuladoDraft,
  saveSimuladoDraft,
  simuladoAnsweredCount,
  type SimuladoDraft,
} from "@/lib/simulado-draft";
import { SaveQuestionToNotebook } from "@/components/SaveQuestionToNotebook";
import { usePublicBank, pickSimulado, usePublicSimuladoTotal } from "@/lib/public-bank";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { parsePublicSearch } from "@/lib/public-query";
import { SimuladoCards } from "@/components/SimuladoCards";
import { QuestionCard } from "@/components/QuestionCard";
import { usePublicHighlights } from "@/lib/public-highlights";
import { FacetPicker } from "@/components/FacetPicker";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { PUBLIC_TAGS_UNAVAILABLE } from "@/lib/public-tags";

export const Route = createFileRoute("/simulado")({
  head: () => ({
    meta: [
      { title: "Criar simulado — Caderno" },
      {
        name: "description",
        content: "Monte um simulado com questões do seu próprio banco, por área ou assunto.",
      },
      { property: "og:title", content: "Criar simulado" },
      { property: "og:description", content: "Simulados montados a partir das suas questões." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: ({ tags }: { tags?: string[] } & SearchSchemaInput) => ({
    tags: parsePublicSearch({ tags }).tags,
  }),
  component: Simulado,
});

const toggleSelection = (selected: string[], value: string) =>
  selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];

function Simulado() {
  const { session, accountVersion } = useSession();
  return session ? <SimuladoAccount key={accountVersion} owner={session.user.id} /> : null;
}

function SimuladoAccount({ owner }: { owner: string }) {
  const priv = useStore();
  const pub = usePublicBank({}, false);
  const publicHighlights = usePublicHighlights(owner);
  const [busy, setBusy] = useState(false);
  const [initial] = useState(() => preparedExam(owner));
  const [unanswered, setUnanswered] = useState(initial?.unanswered ?? false);
  const { tags } = Route.useSearch();
  const navigate = Route.useNavigate();
  useEffect(() => {
    clearPreparedExam();
    if (initial?.tags.length) void navigate({ search: { tags: initial.tags }, replace: true });
  }, [initial, navigate]);
  const [bankChoice, setBank] = useState<"privado" | "publico">(
    tags.length ? "publico" : (initial?.source ?? "privado"),
  );
  const bank = tags.length ? "publico" : bankChoice;
  const privateUnavailable = bank === "privado" && priv.bankStatus !== "ready";
  const setTags = (next: string[]) => void navigate({ search: { tags: next } });
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const answer = (
    source: SimuladoDraft["source"],
    q: Question,
    l: string,
    ms = 0,
    resp?: string,
  ) =>
    source === "privado"
      ? priv.answer(q, l, ms, resp)
      : void pub.answer(q as never, l, resp, ms).catch((e) => toast.error(e.message));
  const [areas, setAreas] = useState<string[]>(initial?.areas ?? []);
  const [subjects, setSubjects] = useState<string[]>(initial?.subjects ?? []);
  const [count, setCount] = useState(10);
  const [institutions, setInstitutions] = useState<string[]>(initial?.institutions ?? []);
  const [years, setYears] = useState<string[]>(initial?.years ?? []);
  const [modalidade,setModalidade] = useState<string[]>(initial?.modalidade ?? []);
  const [origem,setOrigem] = useState<string>(initial?.origem ?? "");
  const [draft, setDraft] = useState<SimuladoDraft | null>(null);
  const [saved, setSaved] = useState<SimuladoDraft[]>([]);
  const [storageError, setStorageError] = useState(false);
  const current = useRef<SimuladoDraft | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    function load() {
      try {
        setSaved(readSimuladoDrafts(window.localStorage, owner));
      } catch {
        setStorageError(true);
      }
    }
    load();
    window.addEventListener("storage", load);
    window.addEventListener("focus", load);
    const refresh = window.setInterval(load, 60_000);
    return () => {
      mounted.current = false;
      window.clearInterval(refresh);
      window.removeEventListener("storage", load);
      window.removeEventListener("focus", load);
    };
  }, [owner]);

  function updateDraft(next: SimuladoDraft | null) {
    current.current = next;
    setDraft(next);
    if (!next) return true;
    try {
      saveSimuladoDraft(window.localStorage, owner, next);
      setSaved(readSimuladoDrafts(window.localStorage, owner));
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }

  function openDraft(next: SimuladoDraft | null) {
    focusHeading.current = true;
    updateDraft(next);
    window.scrollTo(0, 0);
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  useEffect(() => {
    if (focusHeading.current) {
      heading.current?.focus();
      focusHeading.current = false;
    }
  }, [draft?.id]);

  function selectAreas(next: string[]) {
    setAreas(next);
    setSubjects((old) =>
      old.filter(
        (s) =>
          !next.length ||
          (bank === "publico"
            ? pub.meta.some((m) => m.kind === "subject" && m.value === s && next.includes(m.parent))
            : questions.some((q) => next.includes(q.area) && q.subject === s)),
      ),
    );
  }

  const allAreas = useMemo(
    () =>
      bank === "publico"
        ? pub.meta
            .filter((m) => m.kind === "area")
            .map((m) => m.value)
            .sort()
        : [...new Set(questions.map((q) => q.area))].sort(),
    [questions, bank, pub.meta],
  );
  const allSubjects = useMemo(
    () =>
      bank === "publico"
        ? [
            ...new Set(
              pub.meta
                .filter((m) => m.kind === "subject" && (!areas.length || areas.includes(m.parent)))
                .map((m) => m.value),
            ),
          ].sort()
        : [
            ...new Set(
              questions
                .filter((q) => !areas.length || areas.includes(q.area))
                .map((q) => q.subject),
            ),
          ].sort(),
    [questions, areas, bank, pub.meta],
  );
  const allInstitutions = useMemo(
    () =>
      bank === "publico"
        ? pub.meta
            .filter((m) => m.kind === "institution")
            .map((m) => m.value)
            .sort((a, b) => a.localeCompare(b, "pt-BR"))
        : [...new Set(questions.flatMap((q) => (q.banca ? [q.banca] : [])))].sort((a, b) =>
            a.localeCompare(b, "pt-BR"),
          ),
    [questions, bank, pub.meta],
  );
  const allYears = useMemo(
    () =>
      (bank === "publico"
        ? pub.meta.filter((m) => m.kind === "ano").map((m) => m.value)
        : [...new Set(questions.flatMap((q) => (q.ano == null ? [] : [String(q.ano)])))]
      ).sort((a, b) => Number(b) - Number(a)),
    [questions, bank, pub.meta],
  );
  const filters = parsePublicSearch({
    area: areas,
    subject: subjects,
    banca: institutions,
    ano: years,
    modalidade: bank==="publico" ? modalidade : [],
    origem: bank==="publico" ? origem : "",
    tags,
    status: unanswered ? "Não respondidas" : "Todas",
  });
  const countRemotely =
    bank === "publico" && !!(tags.length || institutions.length || years.length || modalidade.length || origem || unanswered);
  const remoteTotal = usePublicSimuladoTotal(filters, countRemotely);
  const available = countRemotely
    ? (remoteTotal.data ?? 0)
    : bank === "publico"
      ? pub.meta
          .filter(
            (m) =>
              m.kind === "subject" &&
              (!areas.length || areas.includes(m.parent)) &&
              (!subjects.length || subjects.includes(m.value)),
          )
          .reduce((n, m) => n + Number(m.n), 0)
      : filterSimuladoQuestions(questions, areas, subjects, institutions, years).length;
  const valid =
    Number.isInteger(count) &&
    count > 0 &&
    count <= available &&
    (bank !== "publico" || count <= 200) &&
    !privateUnavailable &&
    !(countRemotely && (remoteTotal.isFetching || remoteTotal.isError));
  async function generate() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const size = Math.max(1, Math.floor(Math.min(count, available)));
      const rows =
        bank === "publico"
          ? await pickSimulado(filters, size, unanswered)
          : buildSimulado(questions, areas, subjects, size, Math.random, institutions, years);
      if (!mounted.current) return;
      if (!rows.length) {
        toast.info("Nenhuma questão disponível para este simulado.");
        return;
      }
      openDraft({
        version: 1,
        id: crypto.randomUUID(),
        updatedAt: Date.now(),
        source: bank,
        exam: rows,
        attempts: {},
        settings: {
          areas,
          subjects,
          institutions,
          years,
          tags,
          unanswered: bank === "publico" && unanswered,
        },
      });
    } catch (e) {
      if (mounted.current)
        toast.error(e instanceof Error ? e.message : "Não foi possível gerar o simulado.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (draft) {
    const { exam, attempts } = draft;
    const res = Object.fromEntries(
      Object.entries(attempts).map(([id, attempt]) => [id, attempt.correct]),
    );
    const done = Object.keys(attempts).length;
    const answered = simuladoAnsweredCount(draft);
    const allSubmitted = answered === exam.length;
    const pending = draft.pendingDiscursive ?? {};
    const right = Object.values(res).filter(Boolean).length;
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-4">
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="study-title">
              Simulado
            </h1>
            <p role="status" className="mt-2 text-sm tabular-nums text-muted-foreground">
              {answered}/{exam.length} {exam.length === 1 ? "respondida" : "respondidas"} ·{" "}
              {done === exam.length
                ? right + " acertos"
                : allSubmitted
                  ? "autoavalie as discursivas para concluir"
                  : "correção ao concluir"}
              {done === exam.length ? ` · ${Math.round((right / exam.length) * 100)}%` : ""}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (
                done !== exam.length &&
                !updateDraft({ ...draft, updatedAt: Date.now() }) &&
                !window.confirm("Este simulado não pôde ser salvo. Deseja sair mesmo assim?")
              )
                return;
              openDraft(null);
            }}
          >
            <RotateCcw aria-hidden="true" />{" "}
            {done === exam.length ? "Novo simulado" : "Pausar simulado"}
          </Button>
        </header>
        {storageError && (
          <p role="alert" className="text-sm text-muted-foreground">
            Não foi possível salvar este progresso neste navegador. Não feche a página se quiser
            continuar.
          </p>
        )}
        <SwipeList className="space-y-6">
          {exam.map((q, i) => (
            <div key={q.id}>
              {!allSubmitted && (attempts[q.id] || pending[q.id]) ? (
                <p className="paper-card p-4" role="status">
                  Questão {i + 1} respondida. Correção ao concluir.
                </p>
              ) : (
                <QuestionCard
                  forceExam={!allSubmitted || !!pending[q.id]}
                  withholdFeedback={!allSubmitted}
                  key={attempts[q.id] ? "respondida" : pending[q.id] ? "autoavaliar" : "pendente"}
                  pendingDiscursiveResponse={allSubmitted ? pending[q.id]?.response : undefined}
                  deferDiscursive={
                    !allSubmitted && q.options.length === 0
                      ? (response, ms) => {
                          const previous = current.current;
                          if (
                            !previous ||
                            previous.id !== draft.id ||
                            previous.attempts[q.id] ||
                            previous.pendingDiscursive?.[q.id]
                          )
                            return;
                          updateDraft({
                            ...previous,
                            updatedAt: Date.now(),
                            pendingDiscursive: {
                              ...previous.pendingDiscursive,
                              [q.id]: { response, ms: ms ?? 0 },
                            },
                          });
                        }
                      : undefined
                  }
                  q={q}
                  index={i + 1}
                  attempt={attempts[q.id]}
                  notebookAction={
                    <SaveQuestionToNotebook
                      bank={draft.source === "publico" ? "public" : "private"}
                      questionId={q.id}
                    />
                  }
                  highlights={
                    (draft.source === "publico" ? publicHighlights.highlights : priv.highlights)[
                      q.id
                    ] ?? []
                  }
                  onHighlights={(list) =>
                    (draft.source === "publico"
                      ? publicHighlights.setHighlights
                      : priv.setHighlights)(q.id, list)
                  }
                  onAnswer={(selected, ms, response) => {
                    const previous = current.current;
                    if (!previous || previous.id !== draft.id || previous.attempts[q.id]) return;
                    const deferred = previous.pendingDiscursive?.[q.id];
                    const submittedResponse = deferred?.response ?? response;
                    answer(
                      previous.source,
                      q,
                      selected,
                      deferred?.ms ?? ms,
                      deferred?.response ?? response,
                    );
                    const remaining = { ...previous.pendingDiscursive };
                    delete remaining[q.id];
                    updateDraft({
                      ...previous,
                      ...(previous.pendingDiscursive ? { pendingDiscursive: remaining } : {}),
                      updatedAt: Date.now(),
                      attempts: {
                        ...previous.attempts,
                        [q.id]: {
                          selected,
                          ...(submittedResponse === undefined
                            ? {}
                            : { response: submittedResponse }),
                          correct: grade(q, selected).correct,
                          at: Date.now(),
                        },
                      },
                    });
                  }}
                />
              )}
              {done === exam.length && attempts[q.id] && (
                <button
                  type="button"
                  className="quiet-action mt-2"
                  onClick={() => {
                    const previous = current.current;
                    if (!previous || previous.id !== draft.id) return;
                    const next = { ...previous.attempts };
                    delete next[q.id];
                    updateDraft({ ...previous, attempts: next, updatedAt: Date.now() });
                  }}
                >
                  Tentar de novo
                </button>
              )}
            </div>
          ))}
        </SwipeList>
        {done === exam.length && <SimuladoCards exam={exam} res={res} />}
      </div>
    );
  }

  return (
    <div className="mx-auto exam-builder max-w-5xl space-y-6">
      <header className="border-b border-border pb-4">
        <h1 ref={heading} tabIndex={-1} className="study-title">
          Criar simulado
        </h1>
        <p className="mt-2 text-muted-foreground">
          Escolha o banco e os temas para praticar. Simulados incompletos ficam salvos neste
          navegador por 24 horas desde a última atividade.
        </p>
      </header>

      {storageError && (
        <p role="alert" className="text-sm text-muted-foreground">
          Não foi possível acessar os simulados salvos neste navegador.
        </p>
      )}
      {saved.length > 0 && (
        <section className="paper-card space-y-2 p-4" aria-labelledby="simulados-pendentes">
          <h2 id="simulados-pendentes" className="study-section-title">
            Simulados em andamento
          </h2>
          <p className="text-sm text-muted-foreground">
            Salvos neste navegador por 24 horas desde a última atividade.
          </p>
          <ul className="divide-y divide-border">
            {saved.map((item) => {
              const labels = [
                ...item.settings.areas,
                ...item.settings.subjects,
                ...item.settings.institutions,
                ...item.settings.years,
                ...item.settings.tags,
              ];
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {item.source === "publico" ? "Banco Público" : "Meu Banco"} ·{" "}
                      {simuladoAnsweredCount(item)}/{item.exam.length} respondidas
                    </p>
                    <p className="break-words text-sm text-muted-foreground">
                      {new Date(item.updatedAt).toLocaleString("pt-BR")}
                      {labels.length ? ` · ${labels.join(", ")}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || (item.source === "privado" && priv.bankStatus !== "ready")}
                      onClick={() => {
                        if (isSimuladoExpired(item)) {
                          toast.info("Este simulado expirou após 24 horas sem atividade.");
                          try {
                            setSaved(readSimuladoDrafts(window.localStorage, owner));
                          } catch {
                            setStorageError(true);
                          }
                          return;
                        }
                        openDraft({ ...item, updatedAt: Date.now() });
                      }}
                    >
                      Continuar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            "Remover este simulado em andamento? As respostas do banco serão mantidas.",
                          )
                        )
                          return;
                        try {
                          removeSimuladoDraft(window.localStorage, owner, item.id);
                          setSaved(readSimuladoDrafts(window.localStorage, owner));
                          setStorageError(false);
                        } catch {
                          setStorageError(true);
                        }
                      }}
                    >
                      Remover
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:gap-8">
        <section className="min-w-0 space-y-4" aria-labelledby="simulado-questoes">
          <h2 id="simulado-questoes" className="study-section-title">
            Selecionar questões
          </h2>
          <div
            role="group"
            aria-label="Banco de questões"
            className="flex flex-wrap border-b border-border"
          >
            {(["privado", "publico"] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="study-toggle"
                aria-pressed={bank === value}
                onClick={() => {
                  setBank(value);
                  selectAreas([]);
                  setSubjects([]);
                  setInstitutions([]);
                  setYears([]);
                  setModalidade([]);
                  setOrigem("");
                  if (value === "privado" && tags.length) setTags([]);
                }}
              >
                {value === "privado" ? "Meu Banco" : "Banco Público"}
              </button>
            ))}
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <FacetPicker
              disabled={privateUnavailable}
              label="Área"
              selected={areas}
              options={allAreas}
              onChange={(value) => selectAreas(toggleSelection(areas, value))}
              onClear={() => selectAreas([])}
            />
            <FacetPicker
              disabled={privateUnavailable}
              label="Assunto"
              selected={subjects}
              options={allSubjects}
              onChange={(value) => setSubjects(toggleSelection(subjects, value))}
              onClear={() => setSubjects([])}
            />
            <FacetPicker
              disabled={privateUnavailable || !allInstitutions.length}
              label="Instituição"
              selected={institutions}
              options={allInstitutions}
              onChange={(value) => setInstitutions(toggleSelection(institutions, value))}
              onClear={() => setInstitutions([])}
            />
            <FacetPicker
              disabled={privateUnavailable || !allYears.length}
              label="Ano"
              selected={years}
              options={allYears}
              onChange={(value) => setYears(toggleSelection(years, value))}
              onClear={() => setYears([])}
            />
          </div>
          {bank==="publico" && origem && <div className="flex items-center gap-2 rounded-md border border-border p-2 text-sm"><span className="min-w-0 flex-1 break-words">Caderno / edição: {origem}</span><button type="button" className="quiet-action" onClick={()=>setOrigem("")} aria-label="Remover caderno específico"><X size={16}/></button></div>}
          {bank==="publico" && <ModalityPicker meta={pub.meta} selected={modalidade} onChange={setModalidade}/>}
          {bank === "privado" &&
            !privateUnavailable &&
            (!allInstitutions.length || !allYears.length) && (
              <p className="text-sm text-muted-foreground">
                Ano e instituição ficam disponíveis quando constam nas questões do Meu Banco.
              </p>
            )}
          {(areas.length > 0 ||
            subjects.length > 0 ||
            institutions.length > 0 ||
            years.length > 0) && (
            <ul aria-label="Filtros selecionados" className="flex flex-wrap gap-2">
              {[
                { label: "área", values: areas, change: selectAreas },
                { label: "assunto", values: subjects, change: setSubjects },
                { label: "instituição", values: institutions, change: setInstitutions },
                { label: "ano", values: years, change: setYears },
              ].flatMap(({ label, values, change }) =>
                values.map((value) => (
                  <li key={`${label}:${value}`} className="max-w-full">
                    <button
                      type="button"
                      className="chip chip-active inline-flex min-h-11 items-center gap-2 text-start"
                      aria-label={`Remover ${label}: ${value}`}
                      onClick={() => change(toggleSelection(values, value))}
                    >
                      {value} <X className="size-4 shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                )),
              )}
            </ul>
          )}
          {bank === "publico" && (
            <>
              <PublicTagPicker tags={tags} onChange={setTags} areas={areas} subjects={subjects} />
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={unanswered}
                  onChange={(e) => setUnanswered(e.target.checked)}
                />
                Somente não respondidas
              </label>
            </>
          )}
        </section>

        <section
          className="paper-card min-w-0 space-y-4 p-4 sm:p-6"
          aria-labelledby="simulado-montar"
        >
          <h2 id="simulado-montar" className="study-section-title">
            Montar simulado
          </h2>
          <div className="space-y-1">
            <label htmlFor="exam-count" className="block text-sm text-muted-foreground">
              Número de questões
            </label>
            <input
              id="exam-count"
              type="number"
              min={1}
              disabled={privateUnavailable}
              max={Math.max(1, bank === "publico" ? Math.min(200, available) : available)}
              aria-describedby="exam-availability"
              className="field w-24 tabular-nums"
              value={count || ""}
              aria-invalid={!valid}
              onChange={(e) => setCount(Number(e.target.value))}
            />
          </div>

          {bank === "privado" && priv.bankStatus !== "ready" ? (
            <div id="exam-availability">
              <PrivateBankStatus
                kind="line"
                status={priv.bankStatus}
                className="text-sm text-muted-foreground"
              />
            </div>
          ) : (
            <p id="exam-availability" role="status" className="text-sm text-muted-foreground">
              {countRemotely && remoteTotal.isPending
                ? <LoadingLine label="Contando questões…" />
                : countRemotely && remoteTotal.isError
                  ? "A quantidade disponível não pôde ser consultada."
                  : `${available.toLocaleString("pt-BR")} ${available === 1 ? "questão disponível" : "questões disponíveis"}`}
            </p>
          )}

          {bank === "privado" && !privateUnavailable && !priv.questions.length && (
            <button className="quiet-action" onClick={() => setBank("publico")}>
              Meu Banco vazio · Usar Banco Público
            </button>
          )}
          {available > 0 && !valid && !remoteTotal.isFetching && (
            <p role="status">
              Informe um número inteiro entre 1 e{" "}
              {bank === "publico" ? Math.min(200, available) : available}.
            </p>
          )}
          {!allInstitutions.length && (
            <p className="text-sm">Instituição sem opções nesta seleção.</p>
          )}
          {!allYears.length && <p className="text-sm">Ano sem opções nesta seleção.</p>}
          {countRemotely &&
            remoteTotal.isError &&
            (remoteTotal.error.message === PUBLIC_TAGS_UNAVAILABLE ? (
              <p role="status" className="text-sm text-muted-foreground">
                {PUBLIC_TAGS_UNAVAILABLE}
              </p>
            ) : (
              <button
                type="button"
                className="quiet-action"
                onClick={() => void remoteTotal.refetch()}
              >
                Tentar contar questões novamente
              </button>
            ))}
          <Button className="min-h-11" disabled={!valid || busy} onClick={() => void generate()}>
            {busy ? "Sorteando…" : "Gerar simulado"} <ArrowRight aria-hidden="true" />
          </Button>
        </section>
      </div>
    </div>
  );
}
