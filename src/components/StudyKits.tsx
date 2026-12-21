import { StudyIconBadge, StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import type { StudyIconId, StudyIconTarget } from "@/lib/study-icons";
import { SharedKitPdfs } from "@/components/SharedKitPdfs";
import {
  KIT_PDF_SHARE_LIMIT,
  importedKitPdfsKey,
  listImportedKitPdfs,
  listSharedKitPdfs,
  shareKitWithPdfs,
  sharedKitPdfTopic,
  sharedKitPdfsKey,
} from "@/lib/kit-pdf-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ArrowUp, Link2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { KitViewSearch, StudyContentTab } from "@/lib/study-navigation";
import { StudyKitFiles } from "@/components/StudyKitFiles";
import {
  kitPdfTopic,
  kitPdfsKey,
  linkKitPdf,
  unlinkKitPdf,
  useKitPdfs,
} from "@/lib/study-kit-pdfs";
import { listStudyPdfs, type StudyPdf } from "@/lib/study-pdfs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { QuestionCard } from "@/components/QuestionCard";
import { usePublicBank } from "@/lib/public-bank";
import {
  isUnlinked,
  materialLinkCatalog,
  resolveMaterialLink,
  UNDECIDED,
  type MaterialLink,
} from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { useInvalidateSummaryCatalog } from "@/lib/summary-catalog";
import {
  KIT_PAGE,
  kitCounts,
  kitItemKey,
  kitNames,
  kitQuery,
  kitTopicKey,
  kitTopics,
  kitRpc,
  type KitItem,
  type SharedKit,
  type StudyKit,
} from "@/lib/study-kits";

type KitIconTarget = Extract<StudyIconTarget, { kitId: string }>;

function KitIconButton({
  title,
  icon,
  onEdit,
}: {
  title: string;
  icon: StudyIconId;
  onEdit: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className="relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title="Alterar ícone"
      aria-label={`Alterar ícone do kit: ${title}`}
      aria-haspopup="dialog"
      onClick={(event) => onEdit(event.currentTarget)}
    >
      <StudyIconBadge id={icon} />
    </button>
  );
}

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Não foi possível concluir a operação.";
const kinds = ["summary", "pdf", "deck", "question"] as const;
type EditorKind = (typeof kinds)[number];
const sectionNames: Record<EditorKind, string> = {
  pdf: "Arquivos",
  summary: "Resumos",
  deck: "Flashcards",
  question: "Questões públicas",
};
const pane = "max-h-[90dvh] overflow-y-auto sm:max-w-3xl";
const materialLine =
  "flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0";
const itemTopic = (item: KitItem) =>
  [item.area, item.subject].filter((name, i, all) => !!name && all.indexOf(name) === i).join(" › ");

function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return term;
}

function ItemLabel({ item }: { item: KitItem }) {
  return (
    <span className="min-w-0 break-words">
      <span className="block font-medium">{item.title}</span>
      <span className="block text-sm text-muted-foreground">
        {kitNames[item.kind]}
        {itemTopic(item) && ` · ${itemTopic(item)}`}
        {!item.available && " · Indisponível"}
      </span>
    </span>
  );
}

function KitEditor({
  userId,
  kit,
  close,
  saved,
}: {
  userId: string;
  kit: StudyKit | null;
  close: () => void;
  saved: (id: string) => Promise<void>;
}) {
  const [id] = useState(() => kit?.id ?? crypto.randomUUID());
  const [title, setTitle] = useState(kit?.title ?? "");
  const [description, setDescription] = useState(kit?.description ?? "");
  const [items, setItems] = useState(kit?.items ?? []);
  const [kind, setKind] = useState<EditorKind>("summary");
  const [query, setQuery] = useState("");
  const term = useSearchTerm(query);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const locked = useRef(false);
  const queryClient = useQueryClient();
  const [persistedId, setPersistedId] = useState(kit?.id ?? "");
  const kitPdfs = useKitPdfs(userId, persistedId);
  const [appliedPdfs, setAppliedPdfs] = useState<Record<string, { pdf: StudyPdf; add: boolean }>>(
    {},
  );
  const [pdfChanges, setPdfChanges] = useState<Record<string, { pdf: StudyPdf; add: boolean }>>({});
  const existing = new Map((persistedId ? (kitPdfs.data ?? []) : []).map((pdf) => [pdf.id, pdf]));
  for (const { pdf, add } of Object.values(appliedPdfs)) {
    if (add) existing.set(pdf.id, pdf);
    else existing.delete(pdf.id);
  }
  const selected = new Map(existing);
  for (const { pdf, add } of Object.values(pdfChanges)) {
    if (add) selected.set(pdf.id, pdf);
    else selected.delete(pdf.id);
  }
  const pdfs = useInfiniteQuery({
    queryKey: ["study-pdfs", userId, null, null],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => listStudyPdfs(userId, pageParam, signal),
    getNextPageParam: (last) => last.next,
    enabled: kind === "pdf",
    retry: false,
  });
  const searchable = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const visiblePdfs = [
    ...new Map(
      pdfs.data?.pages.flatMap(({ rows }) =>
        rows
          .filter((pdf) => pdf.ready && pdf.user_id === userId)
          .filter((pdf) =>
            searchable([pdf.title, pdf.area, pdf.subject].join(" ")).includes(searchable(term)),
          )
          .map((pdf) => [pdf.id, pdf] as const),
      ),
    ).values(),
  ];
  const results = useQuery({
    queryKey: ["study-kit-selector", userId, kind, term],
    enabled: kind !== "pdf" && (kind !== "question" || term.length >= 3),
    queryFn: ({ signal }) => {
      if (kind === "pdf") throw new Error("Use a biblioteca de PDFs.");
      return kitRpc("study_kit_find", { p_kind: kind, p_search: term }, signal);
    },
  });
  function stagePdf(pdf: StudyPdf, add: boolean) {
    setPdfChanges((changes) => {
      const next = { ...changes };
      if (existing.has(pdf.id) === add) delete next[pdf.id];
      else next[pdf.id] = { pdf, add };
      return next;
    });
  }
  const reorder = (at: number, step: number) =>
    setItems((rows) => {
      const target = at + step;
      if (target < 0 || target >= rows.length) return rows;
      const next = [...rows];
      [next[target], next[at]] = [rows[at]!, rows[target]!];
      return next;
    });
  async function save() {
    if (!title.trim() || locked.current) return;
    locked.current = true;
    setBusy(true);
    setFailure("");
    let persisted: string | undefined;
    let failedPdf: string | undefined;
    try {
      const key = await kitRpc("study_kit_save", {
        p_id: id,
        p_title: title.trim(),
        p_description: description,
        p_items: items.map(({ id, kind }) => ({ id, kind })),
      });
      persisted = key;
      setPersistedId(key);
      const changes = Object.values(pdfChanges);
      for (const { pdf, add } of [
        ...changes.filter((x) => x.add),
        ...changes.filter((x) => !x.add),
      ]) {
        failedPdf = pdf.title;
        if (add) await linkKitPdf(userId, key, pdf.id);
        else await unlinkKitPdf(userId, key, pdf.id);
        setAppliedPdfs((prev) => ({ ...prev, [pdf.id]: { pdf, add } }));
        setPdfChanges((prev) => {
          const pending = { ...prev };
          delete pending[pdf.id];
          return pending;
        });
      }
      failedPdf = undefined;
      if (changes.length)
        await queryClient.invalidateQueries({ queryKey: kitPdfsKey(userId, key) });
      await saved(key);
    } catch (e) {
      if (persisted && failedPdf) {
        setFailure(
          `O kit foi salvo, mas não foi possível concluir a alteração de “${failedPdf}”. Revise os arquivos ou tente salvar novamente para completar os vínculos.`,
        );
        void queryClient.invalidateQueries({ queryKey: kitPdfsKey(userId, persisted) });
        void queryClient.invalidateQueries({ queryKey: kitQuery(userId) });
      } else {
        setFailure(errorText(e));
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className={pane}>
        <DialogHeader>
          <DialogTitle>{kit ? "Editar kit" : "Novo kit"}</DialogTitle>
          <DialogDescription>
            Monte a coleção com materiais do seu acervo e do Banco Público. Salvar não publica.
          </DialogDescription>
        </DialogHeader>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                Nome do kit
                <input
                  className="field w-full"
                  required
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                Descrição curta
                <input
                  className="field w-full"
                  maxLength={600}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>
            <div className="grid min-w-0 gap-4 md:grid-cols-2">
              <section className="paper-card min-w-0 p-3" aria-label="Adicionar materiais">
                <h3 className="study-section-title">Adicionar materiais</h3>
                <div className="my-2 flex flex-wrap gap-1">
                  {kinds.map((k) => (
                    <Button
                      key={k}
                      type="button"
                      size="sm"
                      variant={kind === k ? "default" : "outline"}
                      aria-pressed={kind === k}
                      onClick={() => {
                        setKind(k);
                        setQuery("");
                      }}
                    >
                      {sectionNames[k]}
                    </Button>
                  ))}
                </div>
                <input
                  aria-label="Buscar material"
                  placeholder="Título, área ou assunto"
                  className="field w-full"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="max-h-64 overflow-y-auto">
                  {kind === "pdf" ? (
                    <div className="space-y-2 py-2">
                      <p className="text-sm text-muted-foreground">
                        Selecione PDFs da sua biblioteca. O vínculo é privado.
                      </p>
                      {persistedId && kitPdfs.isPending ? (
                        <p role="status">Carregando os PDFs do kit…</p>
                      ) : persistedId && kitPdfs.isError ? (
                        <>
                          <p role="alert">Não foi possível carregar os vínculos do kit.</p>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void kitPdfs.refetch()}
                          >
                            Recarregar vínculos
                          </Button>
                        </>
                      ) : pdfs.isPending ? (
                        <p role="status">Carregando PDFs da biblioteca…</p>
                      ) : pdfs.isError && !pdfs.data ? (
                        <>
                          <p role="alert">Não foi possível abrir a biblioteca.</p>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void pdfs.refetch()}
                          >
                            Tentar novamente
                          </Button>
                        </>
                      ) : (
                        <>
                          {visiblePdfs.length ? (
                            visiblePdfs.map((pdf) => (
                              <div className={materialLine} key={pdf.id}>
                                <span className="min-w-0 break-words">
                                  <span className="block font-medium">{pdf.title}</span>
                                  <span className="block text-sm text-muted-foreground">
                                    {["PDF", pdf.area, pdf.subject].filter(Boolean).join(" · ")}
                                  </span>
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={selected.has(pdf.id)}
                                  aria-label={
                                    selected.has(pdf.id)
                                      ? `${pdf.title} incluído`
                                      : `Adicionar PDF: ${pdf.title}`
                                  }
                                  onClick={() => stagePdf(pdf, true)}
                                >
                                  {selected.has(pdf.id) ? "Adicionado" : "Adicionar"}
                                </Button>
                              </div>
                            ))
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              {pdfs.hasNextPage
                                ? "Nenhum PDF correspondente nas páginas carregadas."
                                : term
                                  ? "Nenhum PDF corresponde à busca."
                                  : "Envie um PDF em Área de Estudo → Arquivos para vinculá-lo aqui."}
                            </p>
                          )}
                          {pdfs.hasNextPage && (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={pdfs.isFetchingNextPage}
                              onClick={() => void pdfs.fetchNextPage()}
                            >
                              {pdfs.isFetchingNextPage ? "Carregando…" : "Mostrar mais PDFs"}
                            </Button>
                          )}
                          {pdfs.isFetchNextPageError && (
                            <p role="alert">Não foi possível carregar mais PDFs.</p>
                          )}
                        </>
                      )}
                    </div>
                  ) : kind === "question" && term.length < 3 ? (
                    <p className="my-3 text-sm text-muted-foreground">
                      Digite pelo menos 3 caracteres.
                    </p>
                  ) : results.isPending ? (
                    <p role="status">Buscando…</p>
                  ) : results.isError ? (
                    <p role="alert">{errorText(results.error)}</p>
                  ) : results.data?.length ? (
                    results.data.map((item) => {
                      const picked = items.some((x) => kitItemKey(x) === kitItemKey(item));
                      return (
                        <div className={materialLine} key={kitItemKey(item)}>
                          <ItemLabel item={item} />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={picked || items.length >= 200}
                            aria-label={`Adicionar ${item.title}`}
                            onClick={() =>
                              setItems((x) =>
                                x.some((y) => kitItemKey(y) === kitItemKey(item))
                                  ? x
                                  : [...x, item],
                              )
                            }
                          >
                            {picked ? "Adicionado" : "Adicionar"}
                          </Button>
                        </div>
                      );
                    })
                  ) : (
                    <p className="my-3 text-sm text-muted-foreground">
                      Nenhum material encontrado.
                    </p>
                  )}
                </div>
              </section>
              <section className="paper-card min-w-0 p-3" aria-label="Materiais do kit">
                <h3 className="study-section-title">Seu kit</h3>
                <p className="my-2 text-sm text-muted-foreground">
                  {kitCounts(items)} · {selected.size} {selected.size === 1 ? "PDF" : "PDFs"}
                </p>
                <ol className="max-h-64 overflow-y-auto">
                  {items.map((item, i) => (
                    <li className={materialLine} key={kitItemKey(item)}>
                      <ItemLabel item={item} />
                      <div className="flex flex-wrap">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={!i}
                          aria-label={`Subir ${item.title}`}
                          onClick={() => reorder(i, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={i === items.length - 1}
                          aria-label={`Descer ${item.title}`}
                          onClick={() => reorder(i, 1)}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remover ${item.title}`}
                          onClick={() =>
                            setItems((x) => x.filter((y) => kitItemKey(y) !== kitItemKey(item)))
                          }
                        >
                          <X />
                        </Button>
                      </div>
                    </li>
                  ))}
                  {[...selected.values()].map((pdf) => (
                    <li className={materialLine} key={`pdf:${pdf.id}`}>
                      <span className="min-w-0 break-words">
                        <span className="block font-medium">{pdf.title}</span>
                        <span className="block text-sm text-muted-foreground">
                          {["PDF", pdf.area, pdf.subject].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover PDF: ${pdf.title}`}
                        onClick={() => stagePdf(pdf, false)}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </fieldset>
          {failure && (
            <p role="alert" className="text-destructive">
              {failure}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy ? "Salvando…" : "Salvar kit privado"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function KitQuestion({ item, close }: { item: KitItem; close: () => void }) {
  const ids = useMemo(() => [item.id], [item.id]);
  const bank = usePublicBank({}, true, ids);
  const question = bank.questions[0];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className={pane}>
        <DialogHeader>
          <DialogTitle>Questão do Banco Público</DialogTitle>
          <DialogDescription>
            Uma referência do kit. A tentativa desta conta é gravada no Banco Público.
          </DialogDescription>
        </DialogHeader>
        {bank.error ? (
          <p role="alert">Não foi possível carregar a questão.</p>
        ) : !bank.ready ? (
          <p role="status">Carregando questão…</p>
        ) : question ? (
          <QuestionCard
            q={question}
            index={0}
            attempt={bank.attempts[question.id]}
            onAnswer={(selected, ms, response) => {
              void bank
                .answer(question, selected, response, ms)
                .catch((e) => toast.error(errorText(e)));
            }}
            layout="study"
          />
        ) : (
          <p>Esta questão não está mais disponível.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function KitShare({
  kit,
  userId,
  done,
  close,
}: {
  kit: StudyKit;
  userId: string;
  done: () => Promise<void>;
  close: () => void;
}) {
  const [mode, setMode] = useState<"link" | "community">(kit.visibility ?? "link");
  const [edition, setEdition] = useState(kit.edition);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [pdfIds, setPdfIds] = useState<string[]>([]);
  const pdfList = useKitPdfs(userId, kit.id);
  const requestId = useRef<string>(undefined);
  const operation = useRef(false);
  const pdfs = (pdfList.data ?? []).filter((pdf) => pdf.ready);
  const selectedPdfs = pdfs.filter((pdf) => pdfIds.includes(pdf.id));
  const pdfSelectionValid = pdfIds.length === selectedPdfs.length;
  function choosePdf(id: string, include: boolean) {
    setChecked(false);
    requestId.current = undefined;
    setPdfIds((current) =>
      include
        ? current.length < KIT_PDF_SHARE_LIMIT && !current.includes(id)
          ? [...current, id]
          : current
        : current.filter((value) => value !== id),
    );
  }
  async function action(revoke: boolean) {
    if (
      operation.current ||
      (!revoke && (!checked || !pdfSelectionValid || (!kit.items.length && !pdfIds.length)))
    )
      return;
    operation.current = true;
    setBusy(true);
    setFailure("");
    try {
      if (revoke) {
        await kitRpc("study_kit_withdraw", { p_id: kit.id, p_remove: false });
        setEdition(null);
      } else {
        if (selectedPdfs.length) {
          requestId.current ??= crypto.randomUUID();
          setEdition(await shareKitWithPdfs(userId, kit.id, mode, selectedPdfs, requestId.current));
          requestId.current = undefined;
          setPdfIds([]);
        } else {
          setEdition(await kitRpc("study_kit_share", { p_id: kit.id, p_visibility: mode }));
        }
        setChecked(false);
      }
      await done();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  const link = edition ? new URL(`/comunidade?kit=${edition}`, window.location.origin).href : "";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Compartilhar kit</DialogTitle>
          <DialogDescription>
            {kit.title}. A edição publicada não muda enquanto você edita seu kit privado.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {kitCounts(kit.items)}. Histórico, anotações pessoais e notas de revisão não serão
            incluídos.
          </p>
          <label className="block space-y-1 text-sm">
            Quem pode encontrar o kit?
            <select
              className="field w-full"
              value={mode}
              disabled={busy}
              onChange={(e) => {
                setMode(e.target.value === "community" ? "community" : "link");
                setChecked(false);
                requestId.current = undefined;
              }}
            >
              <option value="link">Somente quem tiver o link (não listado)</option>
              <option value="community">Publicar na Comunidade</option>
            </select>
          </label>
          {edition && (
            <div className="space-y-2">
              <label className="block text-sm">
                Link da edição ativa
                <input readOnly value={link} className="field w-full" />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      toast.success("Link copiado.");
                    } catch {
                      toast.error("Selecione e copie o link acima.");
                    }
                  }}
                >
                  Copiar link
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void action(true)}
                >
                  Retirar publicação
                </Button>
              </div>
            </div>
          )}
          <ul className="max-h-32 space-y-1 overflow-y-auto text-sm">
            {kit.items.map((i) => (
              <li key={kitItemKey(i)}>
                <ItemLabel item={i} />
              </li>
            ))}
          </ul>
          <fieldset disabled={busy} className="min-w-0 space-y-2">
            <legend className="text-sm font-semibold">PDFs desta edição (opcional)</legend>
            <p className="text-xs text-muted-foreground">
              Somente os PDFs marcados acompanham a edição. O original e sua página de leitura
              continuam privados.
            </p>
            {pdfList.isPending ? (
              <p role="status" className="text-xs text-muted-foreground">
                Verificando PDFs do kit…
              </p>
            ) : pdfList.isError ? (
              <p className="text-xs text-muted-foreground">
                Não foi possível listar os PDFs do kit. Você ainda pode compartilhar sem arquivos.
              </p>
            ) : !pdfs.length ? (
              <p className="text-xs text-muted-foreground">
                Nenhum PDF disponível na aba Arquivos.
              </p>
            ) : (
              <div className="max-h-36 space-y-2 overflow-y-auto">
                {pdfs.map((pdf) => (
                  <label key={pdf.id} className="flex min-w-0 items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={pdfIds.includes(pdf.id)}
                      disabled={!pdfIds.includes(pdf.id) && pdfIds.length >= KIT_PDF_SHARE_LIMIT}
                      onChange={(event) => choosePdf(pdf.id, event.target.checked)}
                    />
                    <span className="min-w-0 break-words">{pdf.title}</span>
                  </label>
                ))}
                <p className="text-xs text-muted-foreground">
                  {pdfIds.length} de até {KIT_PDF_SHARE_LIMIT} PDFs selecionados.
                </p>
              </div>
            )}
          </fieldset>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={checked}
              disabled={busy}
              onChange={(e) => setChecked(e.target.checked)}
            />
            Tenho permissão para compartilhar os materiais e arquivos selecionados.{" "}
            {edition ? "A nova edição substitui o link publicado." : ""}
          </label>
          {failure && (
            <p role="alert" className="text-destructive">
              {failure}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={close}>
              Fechar
            </Button>
            <Button
              disabled={
                busy || !checked || !pdfSelectionValid || (!kit.items.length && !pdfIds.length)
              }
              onClick={() => void action(false)}
            >
              {edition ? "Publicar nova edição" : "Compartilhar edição"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const kitTabs = [
  { key: "resumo", label: "Resumos", kind: "summary" },
  { key: "arquivos", label: "Arquivos", kind: null },
  { key: "flashcards", label: "Flashcards", kind: "deck" },
  { key: "questoes", label: "Questões", kind: "question" },
] as const;

function KitContents({
  owner,
  kit,
  view,
  onView,
  openSummary,
  openQuestion,
  icon,
  editIcon,
  edit,
  share,
  remove,
}: {
  owner: string;
  kit: StudyKit;
  view: KitViewSearch;
  onView: (search: KitViewSearch, replace?: boolean) => void;
  openSummary: (item: KitItem, trigger: HTMLButtonElement) => void;
  openQuestion: (item: KitItem, trigger: HTMLButtonElement) => void;
  icon: StudyIconId;
  editIcon: (trigger: HTMLButtonElement) => void;
  edit: () => void;
  share: () => void;
  remove: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [kit.id]);
  const files = useKitPdfs(owner, kit.id);
  const importedFiles = useQuery({
    queryKey: importedKitPdfsKey(owner, kit.id),
    queryFn: ({ signal }) => listImportedKitPdfs(owner, kit.id, signal),
    enabled: kit.imported,
    retry: false,
  });
  const topics = useMemo(
    () =>
      kitTopics([
        ...kit.items,
        ...(files.data ?? []).map(kitPdfTopic),
        ...(importedFiles.data ?? []).map(sharedKitPdfTopic),
      ]),
    [kit.items, files.data, importedFiles.data],
  );
  const topic = topics.some((candidate) => candidate.key === view.kitTopic)
    ? view.kitTopic
    : undefined;
  const tab = view.kitView ?? "resumo";
  const changeTopic = (kitTopic?: string) =>
    onView({ studyKit: kit.id, kitView: tab, kitTopic }, true);
  const items = kit.items.filter((item) => !topic || kitTopicKey(item) === topic);
  const pdfCount = (files.data?.length ?? 0) + (importedFiles.data?.length ?? 0);
  const counts = [
    kit.items.length || !pdfCount ? kitCounts(kit.items) : null,
    pdfCount ? `${pdfCount} ${pdfCount === 1 ? "PDF" : "PDFs"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const visibleSharedPdfs = (importedFiles.data ?? []).filter(
    (pdf) => !topic || kitTopicKey(sharedKitPdfTopic(pdf)) === topic,
  );
  return (
    <article className="min-w-0 space-y-5">
      <nav aria-label="Localização" className="text-sm text-muted-foreground">
        <button className="study-back-link min-h-11" type="button" onClick={() => onView({})}>
          <ArrowLeft aria-hidden="true" /> Área de Estudo / Meus kits
        </button>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <KitIconButton title={kit.title} icon={icon} onEdit={editIcon} />
            <h1 ref={heading} tabIndex={-1} className="study-title min-w-0 break-words">
              {kit.title}
            </h1>
          </div>
          {kit.description && (
            <p className="mt-2 break-words text-muted-foreground">{kit.description}</p>
          )}
          <p className="mt-1 text-sm text-muted-foreground">{counts}</p>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Ações do kit">
          <Button variant="outline" onClick={edit}>
            Editar kit
          </Button>
          <Button variant="outline" onClick={share}>
            <Link2 /> Compartilhar
          </Button>
          <Button variant="ghost" onClick={remove}>
            Remover kit
          </Button>
        </div>
      </header>
      <label className="block w-full space-y-1 text-sm sm:max-w-sm">
        <span>Assunto</span>
        <select
          className="field min-h-11 w-full"
          value={topic ?? ""}
          onChange={(e) => changeTopic(e.target.value || undefined)}
        >
          <option value="">Todos os assuntos</option>
          {topics.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Tabs
        value={tab}
        onValueChange={(kitView) => {
          if (kitTabs.some((entry) => entry.key === kitView))
            onView(
              { studyKit: kit.id, kitView: kitView as StudyContentTab, kitTopic: topic },
              true,
            );
        }}
        className="min-w-0 space-y-4"
      >
        <TabsList
          aria-label="Conteúdos deste kit"
          className="flex w-full min-w-0 items-stretch gap-0 overflow-x-auto border-b border-border"
        >
          {kitTabs.map(({ key, label }) => (
            <TabsTrigger
              key={key}
              value={key}
              className="min-h-11 rounded-none border-x-0 border-t-0 border-b-2 px-2 data-[state=active]:border-primary-text data-[state=active]:bg-transparent data-[state=active]:text-primary-text sm:px-4"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {kitTabs.map(({ key, kind, label }) => {
          if (!kind)
            return (
              <TabsContent key={key} value={key} className="min-w-0 space-y-3">
                <StudyKitFiles
                  owner={owner}
                  kitId={kit.id}
                  files={files}
                  topic={topic}
                  onShowAll={() => changeTopic()}
                  sharedFiles={
                    visibleSharedPdfs.length ? (
                      <SharedKitPdfs owner={owner} files={visibleSharedPdfs} />
                    ) : undefined
                  }
                />
                {kit.imported && importedFiles.isPending && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Consultando PDFs da edição…
                  </p>
                )}
                {kit.imported && importedFiles.isError && (
                  <div className="space-y-1">
                    <p role="alert" className="text-sm text-muted-foreground">
                      Não foi possível consultar os PDFs da edição.
                    </p>
                    <Button variant="link" onClick={() => void importedFiles.refetch()}>
                      Tentar novamente
                    </Button>
                  </div>
                )}
              </TabsContent>
            );
          const visible = items.filter((item) => item.kind === kind);
          return (
            <TabsContent key={key} value={key} className="min-w-0 space-y-3">
              {visible.length ? (
                <ul aria-label={label} className="space-y-2">
                  {visible.map((item) => (
                    <li
                      className="paper-card flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
                      key={kitItemKey(item)}
                    >
                      <ItemLabel item={item} />
                      {item.available &&
                        (item.kind === "deck" ? (
                          <div className="flex flex-wrap gap-2">
                            <Button asChild variant="outline">
                              <Link
                                to="/flashcards/estudar/$deckId"
                                params={{ deckId: item.id }}
                                search={{
                                  studyKit: kit.id,
                                  kitView: "flashcards",
                                  kitTopic: topic,
                                }}
                              >
                                Estudar
                              </Link>
                            </Button>
                            <Button asChild variant="ghost">
                              <Link
                                to="/flashcards/$deckId"
                                params={{ deckId: item.id }}
                                search={{
                                  studyKit: kit.id,
                                  kitView: "flashcards",
                                  kitTopic: topic,
                                }}
                              >
                                Abrir baralho
                              </Link>
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="outline"
                            onClick={(event) =>
                              item.kind === "summary"
                                ? openSummary(item, event.currentTarget)
                                : openQuestion(item, event.currentTarget)
                            }
                          >
                            {item.kind === "summary" ? "Abrir resumo" : "Resolver questão"}
                          </Button>
                        ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="status-panel space-y-2">
                  <p>
                    Não há {label.toLowerCase()} {topic ? "deste assunto neste kit" : "neste kit"}.
                  </p>
                  {topic && (
                    <Button variant="outline" onClick={() => changeTopic()}>
                      Ver todos os assuntos
                    </Button>
                  )}
                </div>
              )}
              {kind === "question" && (
                <p className="text-sm text-muted-foreground">
                  Apenas questões do Banco Público adicionadas a este kit.
                </p>
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </article>
  );
}

export function StudyKitShelf({
  userId,
  view,
  onView,
  openSummary,
}: {
  userId: string;
  view: KitViewSearch;
  onView: (search: KitViewSearch, replace?: boolean) => void;
  openSummary: (item: KitItem, trigger: HTMLButtonElement) => void;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: kitQuery(userId),
    queryFn: ({ signal }) => kitRpc("study_kits_list", {}, signal),
  });
  const [edit, setEdit] = useState<StudyKit | null | undefined>(undefined);
  const selected = view.studyKit;
  const [share, setShare] = useState(false);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<KitItem | null>(null);
  const questionTrigger = useRef<HTMLButtonElement>(null);
  const icons = useStudyIcons(userId);
  const [iconEdit, setIconEdit] = useState<{ owner: string; target: KitIconTarget } | null>(null);
  const iconTrigger = useRef<HTMLButtonElement>(null);
  const editKitIcon = (row: StudyKit, trigger: HTMLButtonElement) => {
    iconTrigger.current = trigger;
    setIconEdit({ owner: userId, target: { kitId: row.id, title: row.title } });
  };
  const kit = query.data?.find((k) => k.id === selected);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: kitQuery(userId) }),
      queryClient.invalidateQueries({ queryKey: ["study-kit-discover", userId] }),
    ]);
  };
  return (
    <section
      id="kits-de-estudo"
      aria-label="Kits de estudo"
      className={selected ? "min-w-0 space-y-3" : "min-w-0 space-y-3 border-t border-border pt-5"}
    >
      {!selected && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="kits-heading" className="study-section-title">
              Kits de estudo
            </h2>
            <p className="text-sm text-muted-foreground">Coleções que você montou ou importou.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/comunidade" search={{ kitTab: true }}>
                Explorar kits
              </Link>
            </Button>
            <Button disabled={query.isError} onClick={() => setEdit(null)}>
              <Plus />
              Criar kit
            </Button>
          </div>
        </div>
      )}
      {query.isPending ? (
        <p role="status">Carregando kits…</p>
      ) : query.isError ? (
        <div role="alert" className="status-panel space-y-2">
          <p>{errorText(query.error)}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : selected ? (
        kit ? (
          <KitContents
            key={`${userId}:${kit.id}`}
            owner={userId}
            kit={kit}
            view={view}
            onView={onView}
            openSummary={openSummary}
            openQuestion={(item, trigger) => {
              questionTrigger.current = trigger;
              setQuestion(item);
            }}
            icon={icons.resolve({ kitId: kit.id, title: kit.title })}
            editIcon={(trigger) => editKitIcon(kit, trigger)}
            edit={() => setEdit(kit)}
            share={() => setShare(true)}
            remove={() => setRemove(true)}
          />
        ) : (
          <div className="status-panel space-y-2">
            <p>Kit não encontrado no seu acervo.</p>
            <Button variant="outline" onClick={() => onView({})}>
              Voltar aos kits
            </Button>
          </div>
        )
      ) : query.data.length ? (
        <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
          {query.data.map((row) => (
            <li
              key={row.id}
              className="paper-card relative flex min-w-0 items-start gap-2 p-4 transition-colors hover:border-ring/50 hover:bg-muted focus-within:border-ring/50 focus-within:bg-muted"
            >
              <KitIconButton
                title={row.title}
                icon={icons.resolve({ kitId: row.id, title: row.title })}
                onEdit={(trigger) => editKitIcon(row, trigger)}
              />
              <button
                type="button"
                className="min-w-0 flex-1 space-y-1 text-left after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                aria-label={`Abrir kit: ${row.title}`}
                onClick={() => onView({ studyKit: row.id })}
              >
                <span className="block break-words font-display text-xl">{row.title}</span>
                <span className="tag">{row.imported ? "Importado" : "Criado por você"}</span>
                <span className="block text-sm text-muted-foreground">{kitCounts(row.items)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="status-panel">
          Você ainda não tem kits. Monte o primeiro ou importe pela Comunidade.
        </p>
      )}
      {iconEdit?.owner === userId && (
        <StudyIconPicker
          key={iconEdit.target.kitId}
          target={iconEdit.target}
          current={icons.resolve(iconEdit.target)}
          onSave={(id) => icons.update(iconEdit.target, id)}
          onClose={() => {
            setIconEdit(null);
            requestAnimationFrame(() => iconTrigger.current?.focus({ preventScroll: true }));
          }}
        />
      )}
      {edit !== undefined && (
        <KitEditor
          key={`kit-editor:${userId}:${edit?.id ?? "novo"}`}
          userId={userId}
          kit={edit}
          close={() => setEdit(undefined)}
          saved={async (id) => {
            await refresh();
            if (id !== selected) onView({ studyKit: id });
            setEdit(undefined);
            toast.success("Kit salvo.");
          }}
        />
      )}
      {kit && share && (
        <KitShare kit={kit} userId={userId} close={() => setShare(false)} done={refresh} />
      )}
      {kit && remove && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setRemove(false);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remover kit?</DialogTitle>
              <DialogDescription>
                Os materiais continuam no seu acervo. A edição compartilhada, se existir, será
                retirada.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setRemove(false)} disabled={busy}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await kitRpc("study_kit_withdraw", { p_id: kit.id, p_remove: true });
                    await refresh();
                    onView({}, true);
                    setRemove(false);
                  } catch (e) {
                    toast.error(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Remover kit
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {question && kit && (
        <KitQuestion
          item={question}
          close={() => {
            setQuestion(null);
            requestAnimationFrame(() => questionTrigger.current?.focus());
          }}
        />
      )}
    </section>
  );
}

function KitImport({ kit, userId, close }: { kit: SharedKit; userId: string; close: () => void }) {
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [copyKit, setCopyKit] = useState(false);
  const [copyItems, setCopyItems] = useState(false);
  const [review, setReview] = useState(false);
  const [links, setLinks] = useState<Record<string, MaterialLink>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<{ id: string; skipped: number } | null>(null);
  const catalog = useStudyMaterialCatalog();
  const sharedFiles = useQuery({
    queryKey: sharedKitPdfsKey(userId, kit.id),
    queryFn: ({ signal }) => listSharedKitPdfs(userId, kit.id, signal),
    retry: false,
  });
  const cache = useQueryClient();
  const invalidateSummaries = useInvalidateSummaryCatalog(userId);
  const eligible = kit.items.filter((i) => i.available && i.kind !== "question");
  const linkOf = (item: KitItem) =>
    links[kitItemKey(item)] ??
    (!isUnlinked(item) ? resolveMaterialLink(item, catalog.facets) : null) ??
    UNDECIDED;
  const existing = !!kit.existing_kit && !copyKit;
  const done = eligible.every((i) => resolveMaterialLink(linkOf(i), catalog.facets));
  async function importar() {
    if (busy || (!existing && !done)) return;
    setBusy(true);
    setError("");
    try {
      const resolved = Object.fromEntries(
        eligible.flatMap((i) => {
          const v = resolveMaterialLink(linkOf(i), catalog.facets);
          return v ? [[kitItemKey(i), { area: v.area, subject: v.subject }]] : [];
        }),
      );
      const result = await kitRpc("study_kit_import", {
        p_edition: kit.id,
        p_request: request,
        p_links: resolved,
        p_copy_kit: copyKit,
        p_copy_items: copyItems,
      });
      setImported(result);
      void Promise.all([
        invalidateSummaries(),
        cache.invalidateQueries({ queryKey: kitQuery(userId) }),
        cache.invalidateQueries({ queryKey: ["study-decks", userId] }),
        cache.invalidateQueries({ queryKey: ["study-card-metadata", userId] }),
      ]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className={pane}>
        <DialogHeader>
          <DialogTitle>
            {imported ? "Kit no seu acervo" : review ? "Importar kit" : kit.title}
          </DialogTitle>
          <DialogDescription>
            {imported
              ? "Abra a seção Kits de estudo na sua Área de Estudo."
              : `Por ${kit.author} · ${kitCounts(kit.items)}`}
          </DialogDescription>
        </DialogHeader>
        {imported ? (
          <div className="space-y-3" role="status">
            <p>
              Resumos e baralhos importados também aparecem no vínculo escolhido. Seu progresso não
              foi alterado.
            </p>
            {!!sharedFiles.data?.length && (
              <p>
                Os PDFs fornecidos acompanham o kit na aba Arquivos enquanto a edição estiver
                publicada.
              </p>
            )}
            {imported.skipped > 0 && (
              <p>{imported.skipped} questões estavam indisponíveis e não foram incluídas.</p>
            )}
            <Button asChild>
              <Link
                to="/area-estudo"
                hash="kits-de-estudo"
                search={
                  sharedFiles.data?.length ? { studyKit: imported.id, kitView: "arquivos" } : {}
                }
              >
                Ir para meus kits
              </Link>
            </Button>
          </div>
        ) : (
          <div className="min-w-0 space-y-3">
            {!review && kit.description && <p className="break-words">{kit.description}</p>}
            {review && kit.existing_kit && (
              <div className="paper-card space-y-2 p-3">
                <p>Você já importou esta edição. Não vamos sobrescrever suas alterações.</p>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={copyKit}
                    onChange={(e) => {
                      setCopyKit(e.target.checked);
                      setRequest(crypto.randomUUID());
                    }}
                  />
                  Criar outro kit a partir desta edição
                </label>
                {copyKit && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={copyItems}
                      onChange={(e) => {
                        setCopyItems(e.target.checked);
                        setRequest(crypto.randomUUID());
                      }}
                    />
                    Criar cópias novas dos materiais (em vez de reutilizar)
                  </label>
                )}
              </div>
            )}
            {review && (
              <p className="text-sm text-muted-foreground">
                Questões públicas entram como referências. Respostas e revisões do autor não são
                copiadas.
              </p>
            )}
            <ul className="max-h-96 space-y-2 overflow-y-auto">
              {kit.items.map((item) => (
                <li key={kitItemKey(item)} className="paper-card p-3">
                  <ItemLabel item={item} />
                  {review && !existing && item.available && item.kind !== "question" && (
                    <div className="mt-2">
                      <StudyMaterialLinkFields
                        value={linkOf(item)}
                        disabled={busy}
                        catalog={catalog}
                        onChange={(value) =>
                          setLinks((old) => ({ ...old, [kitItemKey(item)]: value }))
                        }
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {sharedFiles.isError && (
              <p className="text-sm text-muted-foreground">
                Não foi possível carregar os PDFs da edição.{" "}
                <Button variant="link" onClick={() => void sharedFiles.refetch()}>
                  Tentar novamente
                </Button>
              </p>
            )}
            {sharedFiles.data?.length ? (
              <SharedKitPdfs owner={userId} files={sharedFiles.data} />
            ) : null}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={close}>
                Cancelar
              </Button>
              {review ? (
                <Button disabled={busy || (!existing && !done)} onClick={() => void importar()}>
                  {busy
                    ? "Importando…"
                    : existing
                      ? "Usar kit já importado"
                      : "Confirmar importação"}
                </Button>
              ) : (
                <Button onClick={() => setReview(true)}>Importar kit</Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CommunityKits({
  userId,
  edition,
}: {
  userId: string;
  edition?: string | undefined;
}) {
  const navigate = useNavigate({ from: "/comunidade" });
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [page, setPage] = useState(0);
  const term = useSearchTerm(search);
  const catalog = useStudyMaterialCatalog();
  const areas = [...materialLinkCatalog(catalog.facets).keys()].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  const list = useQuery({
    queryKey: ["study-kit-discover", userId, term, area, page],
    queryFn: ({ signal }) =>
      kitRpc(
        "study_kit_discover",
        { p_query: term, p_area: area, p_offset: page * KIT_PAGE },
        signal,
      ),
  });
  const detail = useQuery({
    queryKey: ["study-kit-preview", userId, edition],
    enabled: !!edition,
    queryFn: ({ signal }) => kitRpc("study_kit_preview", { p_edition: edition! }, signal),
  });
  const open = (id?: string) =>
    void navigate({
      search: id ? { kit: id, kitTab: true } : { kitTab: true },
      replace: false,
      resetScroll: false,
    });
  return (
    <section aria-label="Kits de estudo da Comunidade" className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
        <input
          className="field w-full"
          aria-label="Buscar kits"
          placeholder="Nome, autor, área ou assunto"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <select
          className="field w-full"
          aria-label="Área do kit"
          value={area}
          onChange={(e) => {
            setArea(e.target.value);
            setPage(0);
          }}
        >
          <option value="">Todas as áreas</option>
          {areas.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </div>
      {list.isPending ? (
        <p role="status">Buscando kits…</p>
      ) : list.isError ? (
        <div role="alert" className="status-panel">
          <p>{errorText(list.error)}</p>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : list.data.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.data.map((k) => (
            <li className="paper-card min-w-0 space-y-2 p-4" key={k.id}>
              <h3 className="break-words font-display text-xl">{k.title}</h3>
              <p className="text-sm text-muted-foreground">
                Por {k.author} · {kitCounts(k.items)}
              </p>
              <p className="line-clamp-2 break-words text-sm">{k.description}</p>
              <Button variant="outline" onClick={() => open(k.id)}>
                Ver prévia
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="status-panel">Nenhum kit encontrado.</p>
      )}
      {(page > 0 || (list.data?.length ?? 0) === KIT_PAGE) && (
        <div className="flex gap-2">
          <Button variant="outline" disabled={!page} onClick={() => setPage((p) => p - 1)}>
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={(list.data?.length ?? 0) < KIT_PAGE}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
      {edition &&
        (detail.data ? (
          <KitImport key={edition} kit={detail.data} userId={userId} close={() => open()} />
        ) : (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) open();
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Prévia do kit</DialogTitle>
                <DialogDescription>
                  {detail.isPending
                    ? "Carregando…"
                    : detail.isError
                      ? errorText(detail.error)
                      : "Esta edição não está disponível. O link pode ter sido retirado."}
                </DialogDescription>
              </DialogHeader>
              <Button variant="outline" onClick={() => open()}>
                Voltar
              </Button>
            </DialogContent>
          </Dialog>
        ))}
    </section>
  );
}
