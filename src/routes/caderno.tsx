import { createFileRoute } from "@tanstack/react-router";
import { Bookmark, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { QuestionCard } from "@/components/QuestionCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useNotebookActions, useNotebooks, type Notebook, type NotebookQuestionRef } from "@/lib/notebooks";
import { usePublicBank } from "@/lib/public-bank";
import { retryPrivateBank, useSession, useStore } from "@/lib/store";

export const Route = createFileRoute("/caderno")({
  head: () => ({ meta: [{ title: "Caderno — Caderno de Questões" }] }),
  component: Caderno,
});

const PAGE_SIZE = 12;
type DialogMode = "create" | "rename" | "delete";

function Caderno() {
  const uid = useSession().session?.user.id;
  return uid ? <AccountNotebooks key={uid} uid={uid} /> : null;
}

function AccountNotebooks({ uid }: { uid: string }) {
  const query = useNotebooks(uid);
  if (query.data) return <NotebookShelf uid={uid} notebooks={query.data} />;
  return <div className="mx-auto min-w-0 max-w-6xl space-y-4">
    <h1 className="study-title">Caderno</h1>
    {query.isError ? <div className="status-panel space-y-2">
      <p role="alert">Não foi possível carregar os cadernos da sua conta.</p>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => void query.refetch()}>Tentar novamente</Button>
    </div> : <p role="status" className="status-panel">Carregando seus cadernos…</p>}
  </div>;
}

function NotebookShelf({ uid, notebooks }: { uid: string; notebooks: Notebook[] }) {
  const actions = useNotebookActions(uid);
  const defaultId = notebooks.find(item => item.isDefault)?.id ?? notebooks[0]!.id;
  const [selectedId, setSelectedId] = useState(defaultId);
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<DialogMode | null>(null);
  const [dialogTarget, setDialogTarget] = useState<Notebook | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const selected = notebooks.find(item => item.id === selectedId) ?? notebooks.find(item => item.id === defaultId)!;
  const pages = Math.max(1, Math.ceil(selected.questions.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const refs = selected.questions.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  function open(mode: DialogMode) {
    setName(mode === "rename" ? selected.name : "");
    setError("");
    setDialogTarget(mode === "rename" || mode === "delete" ? selected : null);
    setDialog(mode);
  }

  async function remove(notebook: Notebook, ref: NotebookQuestionRef) {
    try {
      await actions.setQuestion(notebook.id, ref, false);
      setPage(previous => Math.min(previous, Math.max(0, Math.ceil((notebook.questions.length - 1) / PAGE_SIZE) - 1)));
      toast.success("Questão removida do caderno.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível remover a questão.");
    }
  }

  return <div className="mx-auto min-w-0 max-w-6xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div className="min-w-0 space-y-2">
        <h1 className="study-title">Caderno</h1>
        <p className="text-muted-foreground">Organize e revise as questões que você salvou.</p>
        <p className="text-sm text-muted-foreground">Seus cadernos ficam salvos na sua conta para usar em outros dispositivos.</p>
      </div>
      <Button type="button" className="min-h-11" onClick={() => open("create")}>
        <Plus aria-hidden="true" /> Novo caderno
      </Button>
    </header>

    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav className="min-w-0 space-y-2" aria-label="Meus cadernos">
        <h2 className="study-section-title">Meus cadernos</h2>
        <div className="grid min-w-0 gap-1 sm:grid-cols-2 lg:grid-cols-1">
          {notebooks.map(notebook => <button type="button" key={notebook.id}
            aria-current={selected.id === notebook.id ? "true" : undefined}
            className={`chip flex min-h-11 min-w-0 items-center gap-2 text-start ${selected.id === notebook.id ? "chip-active" : ""}`}
            onClick={() => { setSelectedId(notebook.id); setPage(0); }}>
            <Bookmark aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{notebook.name}</span>
            <span className="shrink-0 text-xs tabular-nums">{notebook.questions.length}</span>
          </button>)}
        </div>
      </nav>

      <section className="min-w-0 space-y-4" aria-labelledby="caderno-atual">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
          <div className="min-w-0 flex-1">
            <h2 id="caderno-atual" className="study-section-title break-words">{selected.name}</h2>
            <p className="text-sm text-muted-foreground">{selected.questions.length} {selected.questions.length === 1 ? "questão" : "questões"}</p>
          </div>
          <div className="flex gap-1">
            {!selected.isDefault && <Button type="button" size="icon" variant="ghost" aria-label="Renomear caderno" title="Renomear caderno" className="size-11" onClick={() => open("rename")}>
              <Pencil aria-hidden="true" />
            </Button>}
            {!selected.isDefault && <Button type="button" size="icon" variant="ghost" aria-label="Excluir caderno" title="Excluir caderno" className="size-11" onClick={() => open("delete")}>
              <Trash2 aria-hidden="true" />
            </Button>}
          </div>
        </div>
        {refs.length === 0 ? (
          <p className="status-panel text-muted-foreground">Ainda não há questões aqui. Durante a resolução, use o marcador “Salvar questão em caderno”.</p>
        ) : (
          <NotebookEntries key={selected.id} refs={refs} page={currentPage} remove={ref => void remove(selected, ref)} />
        )}
        {pages > 1 && <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Páginas do caderno">
          <Button type="button" variant="outline" className="min-h-11" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft aria-hidden="true" /> Anterior</Button>
          <span className="text-sm text-muted-foreground">Página {currentPage + 1} de {pages}</span>
          <Button type="button" variant="outline" className="min-h-11" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>Próxima <ChevronRight aria-hidden="true" /></Button>
        </nav>}
      </section>
    </div>

    <Dialog open={dialog !== null} onOpenChange={open => { if (!open && !saving) setDialog(null); }}>
      <DialogContent className="max-w-[min(28rem,calc(100%-2rem))]">
        <DialogHeader>
          <DialogTitle>{dialog === "delete" ? "Excluir caderno" : dialog === "rename" ? "Renomear caderno" : "Novo caderno"}</DialogTitle>
          <DialogDescription>{dialog === "delete" ? `Excluir “${dialogTarget?.name ?? ""}” não apaga as questões dos bancos.` : "Escolha um nome para organizar suas questões."}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          if (saving || !dialog) return;
          setSaving(true);
          try {
            if (dialog === "delete" && dialogTarget) {
              await actions.remove(dialogTarget.id);
              setSelectedId(defaultId);
              setPage(0);
            } else if (dialog === "rename" && dialogTarget) {
              await actions.rename(dialogTarget.id, name);
            } else if (dialog === "create") {
              setSelectedId(await actions.create(name));
              setPage(0);
            }
            setDialog(null);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Não foi possível atualizar o caderno.");
          } finally {
            setSaving(false);
          }
        }}>
          {dialog !== "delete" && <label className="grid gap-1 text-sm">
            Nome do caderno
            <input className="field" value={name} onChange={event => { setName(event.target.value); setError(""); }} maxLength={60} required />
          </label>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={saving} onClick={() => setDialog(null)}>Cancelar</Button>
            <Button type="submit" variant={dialog === "delete" ? "destructive" : "default"} className="min-h-11" disabled={saving}>
              {saving ? "Salvando…" : dialog === "delete" ? "Excluir caderno" : dialog === "rename" ? "Salvar nome" : "Criar caderno"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

type EntriesProps = { refs: NotebookQuestionRef[]; page: number; remove: (ref: NotebookQuestionRef) => void };

function NotebookEntries(props: EntriesProps) {
  const ids = props.refs.filter(ref => ref.bank === "public").map(ref => ref.questionId);
  return ids.length ? <NotebookMixedEntries {...props} ids={ids} /> : <NotebookQuestions {...props} />;
}

function NotebookMixedEntries({ ids, ...props }: EntriesProps & { ids: string[] }) {
  const publicBank = usePublicBank({}, true, ids);
  return <NotebookQuestions {...props} publicBank={publicBank} />;
}

function NotebookQuestions({ refs, page, remove, publicBank }: EntriesProps & { publicBank?: ReturnType<typeof usePublicBank> }) {
  const privateBank = useStore();
  const privateQuestions = useMemo(() => new Map(privateBank.questions.map(question => [question.id, question])), [privateBank.questions]);
  const publicQuestions = new Map(publicBank?.questions.map(question => [question.id, question]));
  return <ol className="min-w-0 space-y-4">
    {refs.map((ref, index) => {
      const key = ref.bank + ":" + ref.questionId;
      const isPublic = ref.bank === "public";
      const question = isPublic ? publicQuestions.get(ref.questionId) : privateQuestions.get(ref.questionId);
      const bankName = isPublic ? "Banco Público" : "Meu Banco";
      const loading = isPublic ? (!publicBank?.ready || publicBank.isPlaceholderData) && !publicBank?.error : privateBank.bankStatus === "loading";
      const error = isPublic ? !publicBank?.ready && !!publicBank?.error : privateBank.bankStatus === "error";
      const action = <Button type="button" size="icon" variant="ghost" aria-label="Remover do caderno" title="Remover do caderno" className="size-11"
        onClick={() => remove(ref)}><Bookmark aria-hidden="true" className="fill-current" /></Button>;
      return <li key={key} className="min-w-0">
        {question ? <QuestionCard
          q={question}
          index={page * PAGE_SIZE + index + 1}
          attempt={isPublic ? publicBank?.attempts[ref.questionId] : privateBank.attempts[ref.questionId]}
          notebookAction={<><span className="self-center text-xs text-muted-foreground">{bankName}</span>{action}</>}
          onAnswer={(selected, ms, response) => {
            if (isPublic) {
              const row = publicQuestions.get(ref.questionId);
              if (row) void publicBank?.answer(row, selected, response, ms).catch(() => toast.error("Não foi possível salvar a resposta."));
            } else {
              privateBank.answer(question, selected, ms, response);
            }
          }}
        /> : <div className="status-panel flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">{loading ? `Carregando questão do ${bankName}…` : error ? `Não foi possível carregar a questão do ${bankName}.` : `Questão indisponível no ${bankName}.`}</p>
          <div className="flex items-center gap-1">
            {error && <Button type="button" variant="ghost" className="min-h-11"
              onClick={() => isPublic ? void publicBank?.retry() : void retryPrivateBank()}>Tentar novamente</Button>}
            {action}
          </div>
        </div>}
      </li>;
    })}
  </ol>;
}
