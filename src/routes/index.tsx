import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { extractQuestions } from "@/lib/extract.functions";
import { renderPages } from "@/lib/pdf";
import { questionPdfBatches } from "@/lib/pdf-batches";
import { AiSettings } from "@/components/ByokDialog";
import { useAiSettings } from "@/lib/use-ai-settings";
import type { ExtractedQuestion } from "@/lib/extract.functions";
import { uploadImage } from "@/lib/images";
import { downloadJson, downloadTaxonomy } from "@/lib/export";
import { filterQuestions, sortQuestions, SORTS, STATUSES, type Sort, type Status } from "@/lib/filters";
import { EditQuestionDialog } from "@/components/EditQuestionDialog";
import { BulkBar } from "@/components/BulkBar";
import type { Question } from "@/lib/store";
import { QTYPES, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { DuplicateCleaner } from "@/components/DuplicateCleaner";
import { QuestionCard, SubjectFilter } from "@/components/QuestionCard";
import { FilterPanel } from "@/components/FilterPanel";
import { Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { orderByIds, shuffle } from "@/lib/shuffle";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Caderno de Questões — resolva questões do seu PDF" },
      { name: "description", content: "Envie um PDF de prova e resolva as questões, filtre por assunto e revise seus erros." },
      { property: "og:title", content: "Caderno de Questões" },
      { property: "og:description", content: "Transforme PDFs de provas em questões interativas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { questions, attempts, notes, setNote, highlights, setHighlights, tags, setTags, addQuestions, deleteQuestions, answer, clearAll } = useStore();
  const [withImages, setWithImages] = useState(true);
  const [editing, setEditing] = useState<Question | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string, v: boolean) => setSel((p) => { const n = new Set(p); v ? n.add(id) : n.delete(id); return n; });
  const extract = useServerFn(extractQuestions);
  const ai = useAiSettings();
  const [picked, setPicked] = useState<string[]>([]);
  const [area, setArea] = useState("Todos");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const areas = useMemo(() => [...new Set(questions.map((q) => q.area))].sort(), [questions]);
  const byArea = area === "Todos" ? questions : questions.filter((q) => q.area === area);
  const subjects = useMemo(() => [...new Set(byArea.map((q) => q.subject))].sort(), [byArea]);
  const [types, setTypes] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>("Todas");
  const [sort, setSort] = useState<Sort>("padrao");
  const [randomOrder, setRandomOrder] = useState<{ key: string; ids: string[] } | null>(null);
  const [shuffleRound, setShuffleRound] = useState(0);
  const filtersKey = JSON.stringify([area, types, picked, status]);
  const shuffledIds = randomOrder?.key === filtersKey ? randomOrder.ids : null;
  const baseSorted = useMemo(
    () => sortQuestions(filterQuestions(questions, attempts, { area, types, subjects: picked, status }), attempts, sort),
    [questions, attempts, area, types, picked, status, sort],
  );
  const list = useMemo(() => shuffledIds ? orderByIds(baseSorted, shuffledIds) : baseSorted, [baseSorted, shuffledIds]);
  const [groupBy, setGroupBy] = useState<"nenhum" | "area" | "assunto" | "pdf" | "etiqueta">("area");
  const handleShuffle = () => {
    setRandomOrder({ key: filtersKey, ids: shuffle(baseSorted.map((q) => q.id)) });
    setGroupBy("nenhum");
    setShuffleRound((r) => r + 1);
  };
  const groups = useMemo(() => {
    if (groupBy === "nenhum") return [["Todas", list]] as [string, typeof list][];
    const m = new Map<string, typeof list>();
    list.forEach((q) => {
      const keys =
        groupBy === "pdf" ? [q.source] : groupBy === "etiqueta" ? (tags[q.id]?.length ? tags[q.id] ?? [] : ["Sem etiqueta"]) : groupBy === "area" ? [q.area] : [q.subject];
      keys.forEach((k) => m.set(k, [...(m.get(k) ?? []), q]));
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [list, groupBy, tags]);
  const answered = questions.filter((q) => attempts[q.id]).length;
  const right = questions.filter((q) => attempts[q.id]?.correct).length;

  async function onFile(file: File) {
    try {
      setBusy("Lendo o PDF…");
      setProgress(0);
      const batches = await questionPdfBatches(file, ai.byok?.provider, (p) => setProgress(p * 25));
      const qs: ExtractedQuestion[] = [];
      for (const [i, batch] of batches.entries()) {
        setBusy(`Identificando questões · lote ${i + 1} de ${batches.length}…`);
        const timer = setInterval(() => setProgress((p) => p + (25 + 70 * (i + 1) / batches.length - p) * 0.04), 500);
        try { qs.push(...await extract({ data: { ...batch, byok: ai.byok } })); }
        finally { clearInterval(timer); }
      }
      setProgress(100);
      if (!qs.length) throw new Error("Nenhuma questão encontrada no PDF.");
      const pageUrls = new Map<number, string>();
      if (withImages) {
        const pages = [...new Set(qs.flatMap((q) => q.hasImage && q.page ? [q.page] : []))];
        if (pages.length) {
          setBusy("Salvando as imagens das páginas…");
          const blobs = await renderPages(file, pages);
          for (const [n, b] of blobs) pageUrls.set(n, await uploadImage(b));
        }
      }
      const r = await addQuestions(qs.map(({ page, hasImage, ...q }) => { const image = page ? pageUrls.get(page) : null; return { ...q, images: hasImage && image ? [image] : [] }; }), file.name);
      toast.success(`${r.added} questões adicionadas${r.skipped ? `; ${r.skipped} repetidas ignoradas` : ""}`);
    } catch (e) {
      ai.reportError(e);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <header>
          <h1 className="page-title">Meu Banco</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {questions.length} questões · {answered} respondidas · {right} acertos
          </p>
        </header>
        <details className="paper-card min-w-0 p-3 sm:p-4">
          <summary className="cursor-pointer font-semibold">Importar e gerenciar questões</summary>
          <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
            <input
              ref={input}
              type="file"
              accept="application/pdf"
              hidden
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
            <button
              className="btn-primary"
              disabled={!!busy || !ai.canUse}
              onClick={() => input.current?.click()}
            >
              {busy ? "Processando…" : "Enviar PDF"}
            </button>
            <AiSettings settings={ai} />
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                className={cn("chip", !withImages && "chip-active")}
                onClick={() => setWithImages(false)}
              >
                Só texto
              </button>
              <button
                className={cn("chip", withImages && "chip-active")}
                onClick={() => setWithImages(true)}
              >
                Com imagens
              </button>
            </div>
            {busy && (
              <div
                className="progress-track"
                role="progressbar"
                aria-valuenow={Math.round(progress)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="progress-fill" style={{ width: `${progress}%` }} />
              </div>
            )}
            {busy && (
              <p role="status" className="text-sm text-muted-foreground">
                {Math.round(progress)}% · {busy}
              </p>
            )}
            {questions.length > 0 && !busy && (
              <button
                className="self-start text-xs text-muted-foreground underline"
                onClick={() => downloadJson(questions, tags)}
              >
                Exportar banco (JSON)
              </button>
            )}
            {questions.length > 0 && !busy && (
              <DuplicateCleaner
                questions={questions}
                keepScore={(q) =>
                  (attempts[q.id] ? 2 : 0) +
                  (notes[q.id] || tags[q.id]?.length || highlights[q.id]?.length ? 1 : 0)
                }
                remove={deleteQuestions}
              />
            )}
            {questions.length > 0 && !busy && (
              <button
                className="self-start text-xs text-muted-foreground underline"
                onClick={() => confirm("Apagar todas as questões?") && clearAll()}
              >
                Apagar tudo
              </button>
            )}
          </div>
        </details>
      </section>

      {questions.length > 0 ? (
        <>
          <FilterPanel
            className="paper-card grid gap-4 p-4 sm:grid-cols-2"
            active={
              (area !== "Todos" ? 1 : 0) +
              types.length +
              picked.length +
              (status !== "Todas" ? 1 : 0)
            }
          >
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-muted-foreground">Área</p>
              <SubjectFilter
                subjects={areas}
                value={area}
                onChange={(a) => {
                  setArea(a);
                  setPicked([]);
                }}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-muted-foreground">Tipo</p>
              <SubjectFilter
                subjects={QTYPES}
                multi={types}
                onChange={(t) =>
                  setTypes((p) =>
                    t === "Todos" ? [] : p.includes(t) ? p.filter((x) => x !== t) : [...p, t],
                  )
                }
              />
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-muted-foreground">Assunto</p>
              <SubjectFilter
                subjects={subjects}
                multi={picked}
                onChange={(s) =>
                  setPicked((p) =>
                    s === "Todos" ? [] : p.includes(s) ? p.filter((x) => x !== s) : [...p, s],
                  )
                }
              />
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-muted-foreground">Status</p>
              <div className="flex flex-wrap gap-2 text-sm">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatus(s)}
                    className={cn("chip", status === s && "chip-active")}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </FilterPanel>
          <div className="question-toolbar text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Agrupar:</span>
              {(["nenhum", "area", "assunto", "pdf", "etiqueta"] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => setGroupBy(g)}
                  className={cn("chip", groupBy === g && "chip-active")}
                >
                  {g === "nenhum"
                    ? "Sem grupos"
                    : g === "area"
                      ? "Por área"
                      : g === "assunto"
                        ? "Por assunto"
                        : g === "pdf"
                          ? "Por PDF"
                          : "Por etiqueta"}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Ordenar:</span>
                <select
                  className="chip bg-background"
                  value={shuffledIds ? "random" : sort}
                  onChange={(e) => {
                    if (e.target.value === "random") handleShuffle();
                    else {
                      setRandomOrder(null);
                      setSort(e.target.value as Sort);
                      setShuffleRound((r) => r + 1);
                    }
                  }}
                >
                  {Object.entries(SORTS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                  <option value="random">Aleatória</option>
                </select>
              </label>
              <Button
                variant="outline"
                size="sm"
                onClick={handleShuffle}
                disabled={list.length < 2}
                aria-label="Embaralhar questões"
                title="Embaralhar questões"
              >
                <Shuffle />
                <span>Embaralhar</span>
              </Button>
              <button className="chip" onClick={() => setSel(new Set(list.map((q) => q.id)))}>
                Selecionar todas ({list.length})
              </button>
              {list.length > 0 && (
                <button
                  className="chip"
                  onClick={() => downloadJson(list, tags, "questoes-filtradas.json")}
                >
                  Exportar filtradas
                </button>
              )}
              <button className="chip" onClick={() => downloadTaxonomy(questions)}>
                Exportar assuntos/áreas
              </button>
            </div>
          </div>
          {sel.size > 0 && <BulkBar ids={[...sel]} onDone={() => setSel(new Set())} />}
          {editing && <EditQuestionDialog q={editing} onClose={() => setEditing(null)} />}
          <div className="mx-auto max-w-3xl space-y-6">
            {!list.length && (
              <p className="status-panel">Nenhuma questão encontrada com estes filtros.</p>
            )}
            {groups.map(([name, qs]) => (
              <details key={name} open className="group-section">
                {groupBy !== "nenhum" && (
                  <summary className="group-summary">
                    <GroupCheck ids={qs.map((q) => q.id)} sel={sel} onChange={(ids, v) => setSel((p) => { const n = new Set(p); ids.forEach((i) => (v ? n.add(i) : n.delete(i))); return n; })} />
                    <span className="font-display text-2xl">{groupBy === "etiqueta" && name !== "Sem etiqueta" ? `#${name}` : name}</span>
                    <span className="text-sm text-muted-foreground">
                      {qs.length} {qs.length === 1 ? "questão" : "questões"} · {qs.filter((q) => attempts[q.id]?.correct).length} acertos
                    </span>
                  </summary>
                )}
                <SwipeList className="mt-4 space-y-6" resetKey={`${filtersKey}-${sort}-${shuffleRound}`}>
                  {qs.map((q, i) => (
                    <QuestionCard key={q.id} q={q} index={i + 1} attempt={attempts[q.id]} onAnswer={(l, ms, resp) => answer(q, l, ms, resp)} note={notes[q.id]} onNote={(t) => setNote(q.id, t)} tags={tags[q.id] ?? []} onTags={(t) => setTags(q.id, t)} selected={sel.has(q.id)} onSelect={(v) => toggle(q.id, v)} onEdit={() => setEditing(q)} highlights={highlights[q.id] ?? []} onHighlights={(h) => setHighlights(q.id, h)} />
                  ))}
                </SwipeList>
              </details>
            ))}
          </div>
        </>
      ) : (
        <p className="status-panel mx-auto max-w-3xl">
          Nenhuma questão ainda. Envie seu primeiro PDF.
        </p>
      )}
    </div>
  );
}

function GroupCheck({ ids, sel, onChange }: { ids: string[]; sel: Set<string>; onChange: (ids: string[], v: boolean) => void }) {
  const n = ids.filter((i) => sel.has(i)).length;
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-primary"
      aria-label="Selecionar grupo"
      checked={n > 0 && n === ids.length}
      ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length; }}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(ids, e.target.checked)}
    />
  );
}
