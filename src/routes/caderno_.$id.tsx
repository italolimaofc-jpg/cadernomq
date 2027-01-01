import { LoadingBlock, LoadingLine } from "@/components/ui/skeleton";
import { createFileRoute, Link, useLocation, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Bookmark, ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { NotebookDialog } from "@/components/NotebookDialog";
import { NotebookBatchDialog } from "@/components/NotebookBatchDialog";
import { NotebookPublishing } from "@/components/NotebookPublishing";
import { QuestionCard } from "@/components/QuestionCard";
import { Button } from "@/components/ui/button";
import { questionCountLabel, useNotebookActions, useNotebookDetail, type NotebookDetail, type NotebookQuestionRef } from "@/lib/notebooks";
import { usePublicBank } from "@/lib/public-bank";
import { fetchPrivateQuestionPage, useSession, useStore } from "@/lib/store";
import { usePublicHighlights } from "@/lib/public-highlights";

export const Route = createFileRoute("/caderno_/$id")({
  head: () => ({ meta: [{ title: "Caderno" }] }),
  component: NotebookRoute,
});

const PAGE_SIZE = 12;

function NotebookRoute() {
  const uid = useSession().session?.user.id;
  const { id } = Route.useParams();
  return uid ? <AccountNotebook key={uid + ":" + id} uid={uid} id={id} /> : null;
}

function AccountNotebook({ uid, id }: { uid: string; id: string }) {
  const router = useRouter();
  const fromGallery = useLocation({ select: location => location.state.fromNotebookGallery });
  const query = useNotebookDetail(uid, id);

  function back() {
    if (fromGallery && router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/caderno", replace: true });
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[58rem] app-catalog-surface space-y-5">
      <Button variant="ghost" className="min-h-11" asChild>
        <Link to="/caderno" onClick={event => {
          if (!fromGallery || !router.history.canGoBack() || event.defaultPrevented ||
              event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          back();
        }}><ArrowLeft aria-hidden="true" /> Voltar aos cadernos</Link>
      </Button>
      {query.data ? <NotebookQuestionsPage uid={uid} notebook={query.data} onDelete={back} /> :
        query.isError ? <div className="status-panel space-y-2">
          <p role="alert">Não foi possível carregar este caderno.</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void query.refetch()}>Tentar novamente</Button>
        </div> : query.isPending ? <LoadingBlock kind="text" label="Carregando caderno…" /> :
          <p role="status" className="status-panel">Caderno indisponível.</p>}
    </div>
  );
}

function NotebookQuestionsPage({ uid, notebook, onDelete }: { uid: string; notebook: NotebookDetail; onDelete: () => void }) {
  const actions = useNotebookActions(uid);
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const pages = Math.max(1, Math.ceil(notebook.questions.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const refs = notebook.questions.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  async function remove(ref: NotebookQuestionRef) {
    try {
      await actions.setQuestion(notebook.id, ref, false);
      setPage(previous => Math.min(previous, Math.max(0, Math.ceil((notebook.questions.length - 1) / PAGE_SIZE) - 1)));
      toast.success("Questão removida do caderno.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível remover a questão.");
    }
  }

  return (
    <section className="study-notebook-enter min-w-0 space-y-4" aria-labelledby="caderno-atual">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0 flex-1">
          <h1 id="caderno-atual" className="study-title break-words">{notebook.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{questionCountLabel(notebook.questions.length)}</p>
        </div>
        <div className="flex gap-1">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setDialog("edit")}>
            <Pencil aria-hidden="true" /> Editar caderno
          </Button>
          {!notebook.isDefault && <Button type="button" size="icon" variant="ghost" aria-label="Excluir caderno"
            title="Excluir caderno" className="size-11" onClick={() => setDialog("delete")}>
            <Trash2 aria-hidden="true" />
          </Button>}
        </div>
      </header>
      <div className="flex flex-wrap gap-2">
        <NotebookBatchDialog userId={uid} notebook={notebook} />
        {notebook.questions.length > 0 && <NotebookBatchDialog userId={uid} notebook={notebook} remove />}
      </div>
      <NotebookPublishing userId={uid} id={notebook.id} />
      {refs.length === 0 ? (
        <p className="status-panel text-muted-foreground">Ainda não há questões neste caderno.</p>
      ) : <NotebookEntries uid={uid} refs={refs} page={currentPage} remove={ref => void remove(ref)} />}
      {pages > 1 && <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Páginas do caderno">
        <Button type="button" variant="outline" className="min-h-11" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft aria-hidden="true" /> Anterior</Button>
        <span className="text-sm text-muted-foreground">Página {currentPage + 1} de {pages}</span>
        <Button type="button" variant="outline" className="min-h-11" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>Próxima <ChevronRight aria-hidden="true" /></Button>
      </nav>}
      {dialog && <NotebookDialog userId={uid} mode={dialog} notebook={notebook} onClose={() => setDialog(null)} onDelete={onDelete} />}
    </section>
  );
}

type EntriesProps = { uid: string; refs: NotebookQuestionRef[]; page: number; remove: (ref: NotebookQuestionRef) => void };

function NotebookEntries(props: EntriesProps) {
  const ids = props.refs.filter(ref => ref.bank === "public").map(ref => ref.questionId);
  return ids.length ? <NotebookMixedEntries {...props} ids={ids} /> : <NotebookQuestions {...props} />;
}

function NotebookMixedEntries({ ids, ...props }: EntriesProps & { ids: string[] }) {
  const publicBank = usePublicBank({}, true, ids);
  return <NotebookQuestions {...props} publicBank={publicBank} />;
}

function NotebookQuestions({ uid, refs, page, remove, publicBank }: EntriesProps & { publicBank?: ReturnType<typeof usePublicBank> }) {
  const privateBank = useStore(false);
  const publicHighlights = usePublicHighlights(uid);
  const privateQuestions = useMemo(() => new Map(privateBank.questions.map(question => [question.id, question])), [privateBank.questions]);
  const uncachedPrivateIds = refs.filter(ref => ref.bank === "private" && !privateQuestions.has(ref.questionId))
    .map(ref => ref.questionId);
  const privatePage = useQuery({
    queryKey: ["notebook-private-questions", uid, uncachedPrivateIds],
    queryFn: ({ signal }) => fetchPrivateQuestionPage(uid, uncachedPrivateIds, signal),
    enabled: uncachedPrivateIds.length > 0,
    retry: false,
  });
  const loadedPrivate = new Map(privatePage.data?.map(row => [row.question.id, row]));
  const publicQuestions = new Map(publicBank?.questions.map(question => [question.id, question]));
  return <ol className="min-w-0 space-y-4">
    {refs.map((ref, index) => {
      const key = ref.bank + ":" + ref.questionId;
      const isPublic = ref.bank === "public";
      const cachedPrivate = privateQuestions.get(ref.questionId);
      const pagePrivate = loadedPrivate.get(ref.questionId);
      const question = isPublic ? publicQuestions.get(ref.questionId) : cachedPrivate ?? pagePrivate?.question;
      const attempt = isPublic ? publicBank?.attempts[ref.questionId]
        : privateBank.attempts[ref.questionId] ?? (cachedPrivate ? undefined : pagePrivate?.attempt);
      const bankName = isPublic ? "Banco Público" : "Meu Banco";
      const loading = isPublic ? (!publicBank?.ready || publicBank.isPlaceholderData) && !publicBank?.error : privatePage.isPending;
      const error = isPublic ? !publicBank?.ready && !!publicBank?.error : privatePage.isError;
      const action = <Button type="button" size="icon" variant="ghost" aria-label="Remover do caderno" title="Remover do caderno" className="size-11"
        onClick={() => remove(ref)}><Bookmark aria-hidden="true" className="fill-current" /></Button>;
      return <li key={key} className="min-w-0">
        {question ? <QuestionCard
          q={question}
          index={page * PAGE_SIZE + index + 1}
          attempt={attempt}
          highlights={isPublic ? publicHighlights.highlights[ref.questionId] ?? []
            : privateBank.highlights[ref.questionId] ?? pagePrivate?.highlights ?? []}
          onHighlights={(list) => isPublic
            ? publicHighlights.setHighlights(ref.questionId, list)
            : privateBank.setHighlights(ref.questionId, list)}
          notebookAction={<><span className="self-center text-xs text-muted-foreground">{bankName}</span>{action}</>}
          onAnswer={(selected, ms, response) => {
            if (isPublic) {
              const row = publicQuestions.get(ref.questionId);
              if (row) void publicBank?.answer(row, selected, response, ms).catch(() => toast.error("Não foi possível salvar a resposta."));
            } else {
              privateBank.answer(question, selected, ms, response, attempt);
            }
          }}
        /> : <div className="status-panel flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">{loading ? <LoadingLine label={`Carregando questão do ${bankName}…`} /> : error ? `Não foi possível carregar a questão do ${bankName}.` : `Questão indisponível no ${bankName}.`}</p>
          <div className="flex items-center gap-1">
            {error && <Button type="button" variant="ghost" className="min-h-11"
              onClick={() => isPublic ? void publicBank?.retry() : void privatePage.refetch()}>Tentar novamente</Button>}
            {action}
          </div>
        </div>}
      </li>;
    })}
  </ol>;
}
