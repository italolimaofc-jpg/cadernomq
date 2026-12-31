import { isNativeShell } from "@/lib/platform";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { JsonImporter } from "@/components/JsonImporter";
import { validateQuestion, type DraftType } from "@/lib/validate";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { InsertTableButton, TextWithTables } from "@/components/RichText";
import { ImagePicker } from "@/components/ImagePicker";
import PROMPT from "@/assets/prompt-json-import.txt?raw";
import { AiSettings } from "@/components/ByokDialog";
import { useAiSettings } from "@/lib/use-ai-settings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, FileJson, Plus } from "lucide-react";

export const Route = createFileRoute("/adicionar")({
  head: () => ({
    meta: [
      { title: "Adicionar questão — Caderno" },
      { name: "description", content: "Cadastre questões manualmente no seu caderno." },
      { property: "og:title", content: "Adicionar questão — Caderno" },
      { property: "og:description", content: "Cadastre questões manualmente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Adicionar,
});

function Adicionar() {
  const hash = useRouterState({ select: (s) => s.location.hash });
  const ai = useAiSettings();
  const {
    bankStatus,
    addQuestions,
    replaceImportedQuestion,
    questions,
    tags,
    attempts,
    notes,
    highlights,
  } = useStore();
  const [subject, setSubject] = useState("");
  const [area, setArea] = useState("");
  const [statement, setStatement] = useState("");
  const [tipo, setTipo] = useState<DraftType>("Fechadas");
  const [opts, setOpts] = useState<string[]>(blankFor("Fechadas").texts);
  const [answer, setAnswer] = useState("");
  const [explanation, setExplanation] = useState("");
  const [issue, setIssue] = useState("");
  const [saving, setSaving] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const subjects = [...new Set(questions.map((q) => q.subject))].sort();
  const areas = [...new Set(questions.map((q) => q.area))].sort();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const built = buildOptions(tipo, opts, answer);
    const err = validateQuestion({
      statement,
      subject: subject || area || "Geral",
      options: built.options,
      answer: built.answer ?? "",
      tipo,
    });
    setIssue(err ?? "");
    if (err) {
      toast.error(err);
      return;
    }
    const { options } = built;
    setSaving(true);
    try {
      const r = await addQuestions(
        [
          {
            area: area.trim() || "Geral",
            subject: subject.trim() || area.trim() || "Geral",
            statement: statement.trim(),
            options,
            answer: built.answer,
            explanation: explanation.trim() || null,
            images,
          },
        ],
        "Adicionadas manualmente",
      );
      if (!r.added) {
        toast.error("Essa questão já existe no seu banco.");
        return;
      }
      toast.success("Questão adicionada");
      setStatement("");
      setExplanation("");
      setImages([]);
      const b = blankFor(tipo);
      setOpts(b.texts);
      setAnswer("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  if (bankStatus !== "ready") {
    return (
      <PrivateBankStatus kind="editor" status={bankStatus} className="py-16 text-center text-muted-foreground" />
    );
  }

  return (
    <div className="question-creation mx-auto min-w-0 max-w-2xl space-y-4">
      <header className="border-b border-border pb-4">
        <Link to={isNativeShell ? "/" : "/meu-banco"} className="study-back-link mb-2">
          <ArrowLeft aria-hidden="true" /> Meu Banco
        </Link>
        <h1 className="study-title">Adicionar questão</h1>
        <p>Destino privado · Meu Banco</p>
      </header>
      <Tabs
        key={hash}
        defaultValue={hash === "json" ? "json" : "manual"}
        className="min-w-0 space-y-3"
      >
        <TabsList
          aria-label="Como adicionar questões"
          className="grid w-full grid-cols-2 overflow-visible sm:flex"
        >
          <TabsTrigger value="manual" className="gap-2 px-2">
            <Plus className="size-4" aria-hidden="true" /> Cadastro manual
          </TabsTrigger>
          <TabsTrigger value="json" className="gap-2 px-2">
            <FileJson className="size-4" aria-hidden="true" /> Importar JSON
          </TabsTrigger>
        </TabsList>
        <TabsContent value="manual" className="min-w-0">
          <form
            aria-describedby={issue ? "question-issue" : undefined}
            onSubmit={save}
            className="study-form space-y-4"
          >
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-sm text-muted-foreground">Área</span>
                <input
                  className="field"
                  list="areas"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Ex.: Cardiologia"
                />
                <datalist id="areas">
                  {areas.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label className="block">
                <span className="mb-1 block text-sm text-muted-foreground">Assunto</span>
                <input
                  className="field"
                  list="subjects"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex.: Hipertensão arterial"
                />
                <datalist id="subjects">
                  {subjects.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
            </div>
            <div className="space-y-1">
              <label htmlFor="question-statement" className="block text-sm text-muted-foreground">
                Enunciado
              </label>
              <textarea
                id="question-statement"
                required
                aria-invalid={!!issue && !statement.trim()}
                aria-describedby={issue ? "question-issue" : undefined}
                className="field block"
                rows={5}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
              />
              <InsertTableButton lists onInsert={(t) => setStatement((v) => v + t)} />
            </div>
            <div>
              <span className="mb-1 block text-sm text-muted-foreground">Imagens (opcional)</span>
              <ImagePicker images={images} onChange={setImages} />
            </div>
            <TypeFields
              tipo={tipo}
              onTipo={setTipo}
              texts={opts}
              onTexts={setOpts}
              answer={answer}
              onAnswer={setAnswer}
            />
            <div className="space-y-1">
              <label htmlFor="question-explanation" className="block text-sm text-muted-foreground">
                {tipo === "Discursivas" ? "Resposta modelo" : "Explicação (opcional)"}
              </label>
              <textarea
                id="question-explanation"
                className="field block"
                rows={3}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
              />
              <InsertTableButton onInsert={(t) => setExplanation((v) => v + t)} />
            </div>
            {issue && (
              <p role="alert" id="question-issue">
                {issue}
              </p>
            )}
            <details>
              <summary className="min-h-11 cursor-pointer">Prévia da questão</summary>
              <div className="reading whitespace-pre-line"><TextWithTables text={statement} hl={[]} field="s" associationColumns /></div>
              <p className="reading whitespace-pre-line">{explanation}</p>
            </details>
            <button type="submit" className="btn-primary min-h-11" disabled={saving}>
              {saving ? "Salvando…" : "Salvar questão"}
            </button>
          </form>
        </TabsContent>
        <TabsContent value="json" className="min-w-0 space-y-4">
          <JsonImporter
            existing={questions.map((q) => ({
              ...q,
              tags: tags[q.id],
              history: !!(attempts[q.id] || notes[q.id] || highlights[q.id]?.length),
            }))}
            onReplace={replaceImportedQuestion}
            onImport={(items, name) => addQuestions(items, name)}
          />
          <details className="border-y border-border py-2">
            <summary className="min-h-11 cursor-pointer rounded-sm py-2 font-medium">
              Prompt para gerar JSON com IA
            </summary>
            <div className="space-y-3 pb-2">
              <p className="text-sm text-muted-foreground">
                Use o prompt com seu PDF em uma ferramenta de IA. Salve a resposta em .json e envie
                o arquivo. Prefira lotes de até 30 questões.
              </p>
              <button
                type="button"
                className="chip min-h-11"
                onClick={() =>
                  navigator.clipboard.writeText(PROMPT).then(
                    () => toast.success("Prompt copiado"),
                    () => toast.error("Não foi possível copiar"),
                  )
                }
              >
                Copiar prompt
              </button>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-sm text-muted-foreground">
                {PROMPT}
              </pre>
            </div>
          </details>
          <AiSettings settings={ai} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
