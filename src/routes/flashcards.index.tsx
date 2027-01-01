import { LoadingBlock, LoadingLine } from "@/components/ui/skeleton";
import { EditorialPageHeading } from "@/components/EditorialPageHeading";
import type { MaterialLink } from "@/lib/study-material-link";
import { FlashcardLoadStatus } from "@/components/FlashcardLoadStatus";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { useServerFn } from "@tanstack/react-start";
import { useAiSettings } from "@/lib/use-ai-settings";
import { AiSettings } from "@/components/ByokDialog";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  ChevronRight,
  FileUp,
  Plus,
  Search,
  Sparkles,
  FolderTree,
  List,
} from "lucide-react";
import { useFlashcards, type Deck } from "@/lib/flashcards";
import { FlashcardHierarchyTree, hierarchyIndent } from "@/components/FlashcardHierarchyTree";
import {
  collectDeckCounters,
  emptyDeckCounters,
  searchHierarchy,
  deckHierarchyPath,
  compareHierarchicalDeckNames,
} from "@/lib/flashcard-deck-hierarchy";
import { isNativeShell } from "@/lib/platform";
import { StudyIconEditButton, StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import { studyIconTargetKey, type StudyIconTarget } from "@/lib/study-icons";
import { buildHierarchyIconResolver, folderIconTarget } from "@/lib/flashcard-hierarchy-icons";
import { OfflineFlashcards } from "@/components/OfflineFlashcards";
import { useSession } from "@/lib/store";
import { useStore } from "@/lib/store";
import { usePublicStats, fetchPublicPage } from "@/lib/public-bank";
import { parsePublicSearch } from "@/lib/public-query";
import { isDue } from "@/lib/srs";
import { DeckImporter } from "@/components/DeckImporter";
import { BlankFlashcardManager } from "@/components/BlankFlashcardManager";
import { FlashcardDeckBulkManager } from "@/components/FlashcardDeckBulkManager";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { AiCardPreview } from "@/components/AiCardPreview";
import { FlashcardStats } from "@/components/FlashcardStats";
import { generateFlashcardsFromErrors, type GeneratedCard } from "@/lib/flashcards.functions";

export const Route = createFileRoute("/flashcards/")({
  validateSearch: (s: Record<string, unknown>): { area?: string; subject?: string } => ({
    ...(typeof s["area"] === "string" ? { area: s["area"].slice(0, 160) } : {}),
    ...(typeof s["subject"] === "string" ? { subject: s["subject"].slice(0, 200) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Flashcards — Caderno" },
      {
        name: "description",
        content: "Aprenda, revise e domine os conteúdos com flashcards e repetição espaçada.",
      },
      { property: "og:title", content: "Flashcards — Caderno" },
      { property: "og:description", content: "Aprenda, revise e domine os conteúdos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FlashcardsHome,
});

function FlashcardsHome() {
  const { session } = useSession();
  const owner = session?.user.id ?? null;
  const icons = useStudyIcons(owner);
  const [iconEdit, setIconEdit] = useState<{
    owner: string;
    target: Extract<StudyIconTarget, { deckId: string } | { folderPath: readonly string[] }>;
  } | null>(null);
  const iconTrigger = useRef<HTMLButtonElement>(null);
  const ai = useAiSettings();
  const generateErrors = useServerFn(generateFlashcardsFromErrors);
  const {
    ready,
    decksReady,
    loadError,
    decks,
    overview: cards,
    createDeck,
    importDeckImages,
    addCards,
  } = useFlashcards("overview");
  const hierarchyIcons = useMemo(
    () => buildHierarchyIconResolver(decks, icons.explicit),
    [decks, icons.explicit],
  );
  const editingDeckId =
    iconEdit && "deckId" in iconEdit.target ? iconEdit.target.deckId : undefined;
  const editingDeck = editingDeckId ? decks.find((d) => d.id === editingDeckId) : undefined;
  const inheritedIcon =
    !isNativeShell && iconEdit
      ? "folderPath" in iconEdit.target
        ? hierarchyIcons.fallbackFolder(iconEdit.target.folderPath)
        : editingDeck
          ? hierarchyIcons.fallbackDeck(editingDeck)
          : undefined
      : undefined;
  const store = useStore();
  const pub = usePublicStats();
  const [showImport, setShowImport] = useState(false);
  const [showBlankManager, setShowBlankManager] = useState(false);
  const [showDeckManager, setShowDeckManager] = useState(false);
  const [aiSubject, setAiSubject] = useState<string | null>(null);
  const [aiCards, setAiCards] = useState<GeneratedCard[] | null>(null);
  const [generating, setGenerating] = useState(false);

  const haveStats = ready && !loadError;
  const now = useMemo(() => Date.now(), [cards]);
  const deckCounters = useMemo(() => collectDeckCounters(cards, now), [cards, now]);
  const due = cards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null, now));
  const dominados = cards.filter((c) => c.mastery === "dominado");
  const novos = cards.filter((c) => c.mastery === "novo");
  const [q, setQ] = useState("");
  const goalFilters = Route.useSearch();
  const [areaFilter, setAreaFilter] = useState(goalFilters.area ?? "");
  const [topicFilter, setTopicFilter] = useState(goalFilters.subject ?? "");
  const [diff, setDiff] = useState("Todas");
  const [sort, setSort] = useState("recentes");
  const [deckView, setDeckView] = useState<"tree" | "flat">("tree");
  const [flatLimit, setFlatLimit] = useState(120);
  const filterKey =
    q.trim() || areaFilter || topicFilter || diff !== "Todas"
      ? JSON.stringify([q, areaFilter, topicFilter, diff])
      : "";
  useEffect(() => setFlatLimit(120), [filterKey, sort, deckView]);
  const shown = useMemo(() => {
    const info = new Map(
      decks.map((d) => {
        const stat = deckCounters.get(d.id) ?? emptyDeckCounters();
        const avg = stat.difficultyCount ? stat.difficultyTotal / stat.difficultyCount : 0;
        const label = !avg ? "" : avg < 1.67 ? "Fácil" : avg < 2.34 ? "Média" : "Difícil";
        return [d.id, { avg, label }] as const;
      }),
    );
    const t = q.trim().toLowerCase();
    return decks
      .filter(
        (d) =>
          (!areaFilter || d.area === areaFilter) && (!topicFilter || d.subject === topicFilter),
      )
      .filter((d) => !t || searchHierarchy(d, t))
      .filter((d) => !haveStats || diff === "Todas" || info.get(d.id)?.label === diff)
      .sort((a, b) =>
        sort === "az"
          ? compareHierarchicalDeckNames(a, b)
          : sort === "za"
            ? compareHierarchicalDeckNames(b, a)
            : sort === "antigos"
              ? a.created_at.localeCompare(b.created_at)
              : sort === "dificil" && haveStats
                ? info.get(b.id)!.avg - info.get(a.id)!.avg
                : b.created_at.localeCompare(a.created_at),
      );
  }, [decks, deckCounters, q, diff, sort, haveStats, areaFilter, topicFilter]);

  /** Wrong-answer ranking across private + public banks (min. 3 answered per subject). */
  const ranking = useMemo(() => {
    type Agg = {
      area: string;
      subject: string;
      total: number;
      correct: number;
      wrong: { statement: string; explanation: string | null }[];
    };
    const bySubject = new Map<string, Agg>();
    const feed = (
      qs: {
        id: string;
        area: string;
        subject: string;
        statement: string;
        explanation: string | null;
      }[],
      attempts: Record<string, { correct: boolean }>,
    ) => {
      for (const q of qs) {
        const a = attempts[q.id];
        if (!a) continue;
        const key = `${q.area}::${q.subject}`;
        const agg = bySubject.get(key) ?? {
          area: q.area,
          subject: q.subject,
          total: 0,
          correct: 0,
          wrong: [],
        };
        agg.total++;
        if (a.correct) agg.correct++;
        else if (agg.wrong.length < 40)
          agg.wrong.push({ statement: q.statement, explanation: q.explanation });
        bySubject.set(key, agg);
      }
    };
    feed(store.questions, store.attempts);
    for (const t of pub.data?.topics ?? []) {
      const key = `${t.area}::${t.subject}`;
      const agg = bySubject.get(key) ?? {
        area: t.area,
        subject: t.subject,
        total: 0,
        correct: 0,
        wrong: [],
      };
      agg.total += Number(t.total);
      agg.correct += Number(t.right);
      bySubject.set(key, agg);
    }
    return [...bySubject.values()]
      .filter((a) => a.total >= 3 && a.correct < a.total)
      .map((a) => ({ ...a, pct: Math.round((a.correct / a.total) * 100) }))
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 6);
  }, [store.questions, store.attempts, pub.data]);

  async function saveToDeck(
    deckId: string | null,
    deckName: string,
    drafts: Parameters<typeof addCards>[1],
    origin = "ia",
    link: MaterialLink | null = null,
  ) {
    if (!deckId && !link) throw new Error("Escolha o vínculo do novo baralho.");
    const id = deckId ?? (await createDeck({ name: deckName, ...link })).id;
    await addCards(id, drafts, origin);
  }

  async function genFromErrors(key: string) {
    const agg = ranking.find((r) => `${r.area}::${r.subject}` === key);
    if (!agg) return;
    setGenerating(true);
    setAiSubject(key);
    setAiCards(null);
    try {
      const publicErrors = await fetchPublicPage(
        parsePublicSearch({ area: [agg.area], subject: [agg.subject], status: "Erradas" }),
      );
      const questions = [
        ...agg.wrong,
        ...publicErrors.questions.map((q) => ({
          statement: q.statement,
          explanation: q.explanation,
        })),
      ].slice(0, 40);
      const cards = await generateErrors({
        data: {
          area: agg.area,
          subject: agg.subject,
          count: Math.min(10, Math.max(3, questions.length)),
          questions,
          byok: ai.byok,
        },
      });
      if (!cards.length) throw new Error("A IA não retornou cartões.");
      setAiCards(cards);
    } catch (err) {
      ai.reportError(err);
      setAiSubject(null);
    } finally {
      setGenerating(false);
    }
  }

  function renderDeckRow(d: Deck, depth: number) {
    const stats = deckCounters.get(d.id) ?? emptyDeckCounters();
    const done = stats.mastered;
    const dueN = stats.due;
    const target = { deckId: d.id, title: d.name };
    const classification = [...new Set([d.area || "Sem vínculo", d.subject || "Sem vínculo"])];
    return (
      <li
        key={d.id}
        className="flashcard-shelf-row deck-hierarchy-indent"
        style={hierarchyIndent(depth)}
      >
        <StudyIconEditButton
          className="flashcard-shelf-icon"
          badgeClassName="size-11 rounded-lg bg-brand-wine"
          icon={isNativeShell ? icons.resolve(target) : hierarchyIcons.resolveDeck(d)}
          label={`Alterar ícone do baralho: ${d.name}`}
          disabled={!owner}
          onEdit={(trigger) => {
            if (!owner) return;
            iconTrigger.current = trigger;
            setIconEdit({ owner, target });
          }}
        />
        <Link
          to="/flashcards/$deckId"
          params={{ deckId: d.id }}
          aria-label={`Abrir baralho: ${ankiDeckLeafName(d.name)}`}
          title={deckHierarchyPath(d).join(" › ")}
          className="flashcard-shelf-link"
        >
          <div className="min-w-0">
            <p
              className="flashcard-shelf-name font-display font-semibold"
              title={deckHierarchyPath(d).join(" › ")}
            >
              {ankiDeckLeafName(d.name)}
            </p>
            <div className="flashcard-shelf-meta">
              <span>{classification.join(" · ")}</span>
              <span aria-hidden="true">·</span>
              <span>
                {!haveStats ? (
                  loadError ? (
                    "cartões a confirmar"
                  ) : (
                    <LoadingLine label="Carregando cartões…" className="w-20" />
                  )
                ) : (
                  `${stats.cards} ${stats.cards === 1 ? "cartão" : "cartões"}`
                )}
              </span>
              {haveStats && dueN > 0 && (
                <span className="flashcard-shelf-due">{dueN} para revisar</span>
              )}
            </div>
          </div>
          {haveStats && (
            <div className="flashcard-shelf-progress">
              <p className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span>Dominados</span>
                <span className="text-success tabular-nums">
                  {done}/{stats.cards}
                </span>
              </p>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: stats.cards ? `${(done / stats.cards) * 100}%` : 0 }}
                />
              </div>
            </div>
          )}
          <ChevronRight
            className="flashcard-shelf-chevron size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </Link>
      </li>
    );
  }

  return (
    <div className="mx-auto flashcards-catalog max-w-6xl space-y-6 sm:space-y-8">
      <header className="editorial-flashcards-header">
        <div className="web-only">
          <EditorialPageHeading
            kicker="Memória / Revisão espaçada"
            title="Flashcards"
            description="Revise o que aprendeu, um cartão de cada vez."
            art="baralho"
          />
        </div>
        <div className="native-only">
          <h1 className="study-title">Flashcards</h1>
        </div>
      </header>

      {loadError && <FlashcardLoadStatus scope={loadError} />}

      {haveStats && due.length > 0 && (
        <section
          className="paper-card flex min-w-0 flex-wrap items-center justify-between gap-3 p-4 sm:p-6"
          aria-labelledby="revisar-hoje"
        >
          <div className="min-w-0">
            <h2 id="revisar-hoje" className="study-section-title">
              Revisar hoje
            </h2>
            <p className="mt-1 text-muted-foreground">
              {due.length === 1
                ? "1 cartão novo ou vencido para revisar."
                : `${due.length} cartões novos ou vencidos para revisar.`}
            </p>
          </div>
          <Link
            to="/flashcards/estudar/$deckId"
            params={{ deckId: "hoje" }}
            className="btn-primary min-h-11 gap-2"
          >
            Começar revisão <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      )}

      <dl className="review-metrics grid grid-cols-3 gap-x-3 gap-y-3 border-y border-border py-3 tabular-nums md:grid-cols-6">
        {[
          { n: cards.length, l: "Cartões" },
          { n: decks.length, l: "Baralhos" },
          { n: due.length, l: "Para revisar hoje" },
          { n: due.filter((c) => c.next_due !== null).length, l: "Vencidos" },
          { n: dominados.length, l: "Dominados" },
          { n: novos.length, l: "Não estudados" },
        ].map(({ n, l }) => (
          <div key={l} className="flex min-w-0 flex-col">
            <dt className="text-sm text-muted-foreground">{l}</dt>
            <dd className="font-display text-2xl">
              {!loadError && (l === "Baralhos" ? !decksReady : !ready) ? (
                <LoadingLine className="h-5 w-12" label={`Carregando ${l.toLowerCase()}…`} />
              ) : l === "Baralhos" ? (
                decksReady && !(loadError === "decks" && !decks.length) ? (
                  n
                ) : (
                  "—"
                )
              ) : haveStats ? (
                n
              ) : (
                "—"
              )}
            </dd>
          </div>
        ))}
      </dl>

      <section className="space-y-3" aria-labelledby="flashcards-decks">
        <div className="flashcard-shelf-header flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="flashcards-decks" className="study-section-title">
              Baralhos
            </h2>
            {decksReady && (
              <p className="mt-1 text-sm text-muted-foreground">
                {decks.length} {decks.length === 1 ? "baralho" : "baralhos"}
                {haveStats && ` · ${cards.length} ${cards.length === 1 ? "cartão" : "cartões"}`}
              </p>
            )}
          </div>
          <div className="flashcard-shelf-actions flex min-w-0 flex-wrap items-center gap-2">
            <Link
              to="/flashcards/novo"
              aria-label="Criar flashcards"
              className="btn-primary flashcard-shelf-action"
            >
              <Plus className="size-4 shrink-0" aria-hidden="true" />
              Criar flashcards
            </Link>
            <Link to="/flashcards/ia" className="flashcard-shelf-action flashcard-shelf-secondary">
              <Sparkles className="size-4 shrink-0" aria-hidden="true" /> Gerar com IA
            </Link>
            <button
              type="button"
              className="flashcard-shelf-action flashcard-shelf-secondary"
              aria-expanded={showImport}
              onClick={() => setShowImport((v) => !v)}
            >
              <FileUp className="size-4 shrink-0" aria-hidden="true" /> Importar JSON, ZIP ou Anki
            </button>
          </div>
        </div>
        {owner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
            <div>
              <p className="font-semibold">Gerenciar cartões com lacunas</p>
              <p className="text-muted-foreground">
                Encontre cartões com [...] em todos os seus baralhos privados.
              </p>
            </div>
            <button
              type="button"
              className="chip min-h-11"
              onClick={() => setShowBlankManager(true)}
            >
              Localizar lacunas
            </button>
          </div>
        )}
        {owner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
            <div>
              <p className="font-semibold">Gerenciar baralhos em lote</p>
              <p className="text-muted-foreground">
                Edite títulos, vínculos e descrições ou exclua baralhos selecionados.
              </p>
            </div>
            <button
              type="button"
              className="chip min-h-11"
              onClick={() => setShowDeckManager(true)}
            >
              Selecionar baralhos
            </button>
          </div>
        )}
        {owner && showDeckManager && (
          <FlashcardDeckBulkManager
            key={owner}
            owner={owner}
            onClose={() => setShowDeckManager(false)}
          />
        )}
        {owner && showBlankManager && (
          <BlankFlashcardManager owner={owner} onClose={() => setShowBlankManager(false)} />
        )}
        {showImport && (
          <DeckImporter
            decks={decks}
            onCreate={async (name, link, hierarchyPath) =>
              (await createDeck({ name, ...link, ...(hierarchyPath ? { hierarchyPath } : {}) })).id
            }
            onImport={async (id, parsed) => {
              if (parsed.images.length) await importDeckImages(id, parsed);
              else await saveToDeck(id, parsed.deck, parsed.cards, "json");
            }}
          />
        )}
        {decks.length > 0 && (
          <div className="flashcard-shelf-filters" role="group" aria-label="Filtrar baralhos">
            <label className="flashcard-shelf-search">
              Buscar baralho
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  className="field pl-9"
                  aria-label="Buscar baralho"
                  placeholder="Buscar por nome…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </label>
            <label className="text-sm">
              Área
              <select
                className="field"
                value={areaFilter}
                onChange={(e) => {
                  setAreaFilter(e.target.value);
                  setTopicFilter("");
                }}
              >
                <option value="">Todas</option>
                {[...new Set(decks.map((d) => d.area))]
                  .filter(Boolean)
                  .sort()
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            </label>
            <label className="text-sm">
              Assunto
              <select
                className="field"
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {[
                  ...new Set(
                    decks.filter((d) => !areaFilter || d.area === areaFilter).map((d) => d.subject),
                  ),
                ]
                  .filter(Boolean)
                  .sort()
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            </label>
            <label className="text-sm">
              Dificuldade
              <select
                aria-label="Dificuldade"
                disabled={!haveStats}
                className="field text-sm"
                value={diff}
                onChange={(e) => setDiff(e.target.value)}
              >
                {["Todas", "Fácil", "Média", "Difícil"].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Ordenar baralhos
              <select
                aria-label="Ordenar baralhos"
                className="field text-sm"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="recentes">Mais recentes</option>
                <option value="antigos">Mais antigos</option>
                <option value="az">Nome A–Z</option>
                <option value="za">Nome Z–A</option>
                <option value="dificil" disabled={!haveStats}>
                  Mais difíceis
                </option>
              </select>
            </label>
          </div>
        )}
        {!decksReady && !loadError && decks.length === 0 ? (
          <LoadingBlock kind="decks" label="Carregando seus baralhos…" />
        ) : decks.length === 0 ? (
          !loadError && (
            <p className="text-sm text-muted-foreground">
              Nenhum baralho ainda. Crie o primeiro, gere com IA ou importe um JSON.
            </p>
          )
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum baralho encontrado.</p>
        ) : (
          <div className="space-y-3">
            {!isNativeShell && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">Organização dos baralhos</p>
                  <p className="text-xs text-muted-foreground">
                    Hierarquia original do Anki, sem mudar áreas e assuntos.
                  </p>
                </div>
                <div
                  className="flex gap-1 rounded-lg border border-border p-1"
                  role="group"
                  aria-label="Visualização dos baralhos"
                >
                  <button
                    type="button"
                    className={
                      deckView === "tree" ? "chip bg-brand-wine text-primary-text" : "chip"
                    }
                    aria-pressed={deckView === "tree"}
                    onClick={() => setDeckView("tree")}
                  >
                    <FolderTree className="size-4" aria-hidden="true" /> Pastas
                  </button>
                  <button
                    type="button"
                    className={
                      deckView === "flat" ? "chip bg-brand-wine text-primary-text" : "chip"
                    }
                    aria-pressed={deckView === "flat"}
                    onClick={() => setDeckView("flat")}
                  >
                    <List className="size-4" aria-hidden="true" /> Lista
                  </button>
                </div>
              </div>
            )}
            {!isNativeShell && deckView === "tree" ? (
              <FlashcardHierarchyTree
                ownerKey={owner ?? ""}
                decks={shown}
                counters={deckCounters}
                haveStats={haveStats}
                filterKey={filterKey}
                renderDeckRow={renderDeckRow}
                resolveFolderIcon={hierarchyIcons.resolveFolder}
                onEditFolderIcon={(path, trigger) => {
                  if (!owner) return;
                  iconTrigger.current = trigger;
                  setIconEdit({ owner, target: folderIconTarget(path) });
                }}
              />
            ) : (
              <>
                <ul className="flashcard-shelf-list divide-y divide-border">
                  {shown
                    .slice(0, isNativeShell ? shown.length : flatLimit)
                    .map((d) => renderDeckRow(d, 0))}
                </ul>
                {!isNativeShell && flatLimit < shown.length && (
                  <button
                    type="button"
                    className="chip min-h-11"
                    onClick={() => setFlatLimit((old) => old + 120)}
                  >
                    Mostrar mais · {flatLimit.toLocaleString("pt-BR")} de{" "}
                    {shown.length.toLocaleString("pt-BR")} baralhos
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {iconEdit && iconEdit.owner === owner && (
          <StudyIconPicker
            key={studyIconTargetKey(iconEdit.target)}
            target={iconEdit.target}
            current={
              icons.explicit(iconEdit.target) ?? inheritedIcon ?? icons.resolve(iconEdit.target)
            }
            ownIcon={icons.explicit(iconEdit.target) ?? null}
            inheritedIcon={inheritedIcon}
            onSave={(id) => icons.update(iconEdit.target, id)}
            onClose={() => {
              setIconEdit(null);
              requestAnimationFrame(() => iconTrigger.current?.focus({ preventScroll: true }));
            }}
          />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="flashcards-stats">
        <h2 id="flashcards-stats" className="study-section-title">
          Estatísticas
        </h2>
        {!ready && !loadError && (
          <LoadingBlock kind="flashcardStats" label="Carregando estatísticas…" />
        )}
        {haveStats && <FlashcardStats cards={cards} />}
      </section>

      <section
        className="space-y-3 border-t border-border pt-4"
        aria-labelledby="flashcards-errors"
      >
        <h2 id="flashcards-errors" className="study-section-title">
          Aprenda com seus erros
        </h2>
        <AiSettings settings={ai} />
        {store.bankStatus !== "ready" ? (
          <PrivateBankStatus
            kind="table"
            status={store.bankStatus}
            className="text-sm text-muted-foreground"
          />
        ) : !ranking.length && pub.isLoading ? (
          <LoadingBlock kind="table" label="Carregando classificação…" />
        ) : !ranking.length && pub.isError && !pub.data ? (
          <p role="alert">Não foi possível consultar o desempenho do Banco Público.</p>
        ) : ranking.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Responda pelo menos 3 questões de um assunto para acompanhar seu aproveitamento aqui.
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {ranking.map((row) => {
              const key = `${row.area}::${row.subject}`;
              return (
                <li
                  key={key}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {row.subject}{" "}
                      <span className="text-sm text-muted-foreground">· {row.area}</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {row.total} questões ·{" "}
                      <span className={row.pct < 60 ? "text-primary-text" : undefined}>
                        {row.pct}% de aproveitamento
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="quiet-action underline underline-offset-4 disabled:opacity-50"
                    aria-label={
                      generating && aiSubject === key
                        ? undefined
                        : `Gerar flashcards de ${row.subject}`
                    }
                    disabled={generating || !ai.canUse}
                    onClick={() => genFromErrors(key)}
                  >
                    {generating && aiSubject === key ? "Gerando…" : "Gerar flashcards"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {aiSubject && aiCards && (
          <AiCardPreview
            cards={aiCards}
            area={ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.area ?? "Geral"}
            subject={
              ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.subject ?? "Geral"
            }
            decks={decks}
            defaultDeckName={`Revisão: ${ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.subject ?? "dificuldades"}`}
            onSave={(id, name, drafts, link) => saveToDeck(id, name, drafts, "erros", link)}
            onDiscard={() => {
              setAiSubject(null);
              setAiCards(null);
            }}
          />
        )}
      </section>
      <OfflineFlashcards key={session?.user.id} owner={session?.user.id ?? null} collapsible />
    </div>
  );
}
