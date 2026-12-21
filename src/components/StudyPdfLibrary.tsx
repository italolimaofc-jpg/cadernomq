import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FilePlus2, FileText, LockKeyhole, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PdfSplitViewer } from "@/components/PdfSplitViewer";
import { useSession } from "@/lib/store";
import { materialLinkCatalog } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import {
  deleteStudyPdf,
  isStudyPdfNotInstalled,
  listStudyPdfs,
  readStudyPdf,
  reserveStudyPdf,
  saveStudyPdfPage,
  suggestPdfTitle,
  uploadStudyPdf,
  validateStudyPdf,
  type PdfDetails,
  type PdfUpload,
  type StudyPdf,
  type StudyPdfScope,
  studyPdfTopicsKey,
} from "@/lib/study-pdfs";

const pdfLibraryPrefix = (owner: string) => ["study-pdfs", owner] as const;
const libraryKey = (owner: string, scope?: StudyPdfScope) =>
  [...pdfLibraryPrefix(owner), scope?.area ?? null, scope?.subject ?? null] as const;
const sortPt = (a: string, b: string) => a.localeCompare(b, "pt-BR");
const noDetail: PdfDetails = { title: "", area: null, subject: null };
type Uploader = { pending?: StudyPdf };

function PdfTopicFields({
  value,
  setValue,
}: {
  value: PdfDetails;
  setValue: (value: PdfDetails) => void;
}) {
  const catalog = useStudyMaterialCatalog();
  const areas = useMemo(() => materialLinkCatalog(catalog.facets), [catalog.facets]);
  const topics = value.area ? [...(areas.get(value.area) ?? [])].sort(sortPt) : [];
  return (
    <>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>Área (opcional)</span>
          <select
            className="field"
            value={value.area ?? ""}
            disabled={catalog.pending}
            onChange={(event) =>
              setValue({ ...value, area: event.target.value || null, subject: null })
            }
          >
            <option value="">{catalog.pending ? "Carregando…" : "Sem área"}</option>
            {[...areas.keys()].sort(sortPt).map((area) => (
              <option key={area}>{area}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>Assunto (opcional)</span>
          <select
            className="field"
            value={value.subject ?? ""}
            disabled={!value.area || catalog.pending}
            onChange={(event) => setValue({ ...value, subject: event.target.value || null })}
          >
            <option value="">Sem assunto</option>
            {topics.map((topic) => (
              <option key={topic}>{topic}</option>
            ))}
          </select>
        </label>
      </div>
      {catalog.partial && (
        <p role="status" className="text-xs text-muted-foreground">
          Algumas áreas não puderam ser carregadas. Você ainda pode enviar sem vínculo.{" "}
          <Button variant="link" type="button" className="p-0" onClick={catalog.retry}>
            Tentar novamente
          </Button>
        </p>
      )}
    </>
  );
}

function UploadPdf({
  owner,
  pending,
  scope,
  onClose,
  onChange,
}: {
  owner: string;
  pending?: StudyPdf | undefined;
  scope?: StudyPdfScope | undefined;
  onClose: () => void;
  onChange: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [detail, setDetail] = useState<PdfDetails>(
    pending ?? {
      ...noDetail,
      area: scope?.area ?? null,
      subject: scope?.subject ?? null,
    },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reserved = useRef<PdfUpload | undefined>(pending);
  const [reservationMade, setReservationMade] = useState(!!pending);
  const sending = useRef(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!file || !detail.title.trim() || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await validateStudyPdf(file);
      const upload = reserved.current ?? { id: crypto.randomUUID(), size_bytes: file.size };
      reserved.current = upload;
      if (!reservationMade && !pending) {
        await reserveStudyPdf(owner, upload, detail);
        setReservationMade(true);
      }
      await uploadStudyPdf(owner, file, upload);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível enviar este PDF. Tente novamente.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
      onChange();
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !sending.current) onClose();
      }}
    >
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (sending.current) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (sending.current) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{pending ? "Concluir envio" : "Adicionar PDF"}</DialogTitle>
          <DialogDescription>
            {pending
              ? "Selecione o mesmo PDF para retomar o envio."
              : "Até 20 MB por arquivo. Só você poderá abrir o PDF."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void send(event)} className="min-w-0 space-y-4">
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <label className="block space-y-1 text-sm font-medium">
              <span>Arquivo PDF</span>
              <input
                className="field block"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => {
                  const next = event.currentTarget.files?.[0];
                  setFile(next);
                  setError("");
                  if (!reservationMade && next) {
                    if (reserved.current && reserved.current.size_bytes !== next.size)
                      reserved.current = undefined;
                    setDetail((before) => ({ ...before, title: suggestPdfTitle(next.name) }));
                  }
                }}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Título</span>
              <input
                className="field"
                value={detail.title}
                required
                maxLength={180}
                disabled={reservationMade}
                onChange={(event) => setDetail({ ...detail, title: event.target.value })}
              />
            </label>
            {!reservationMade &&
              (scope ? (
                <p className="text-sm text-muted-foreground">
                  Vínculo: {[scope.area, scope.subject].filter(Boolean).join(" · ")}
                </p>
              ) : (
                <PdfTopicFields value={detail} setValue={setDetail} />
              ))}
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              Enviando arquivo…
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy || !file || !detail.title.trim()}>
              Enviar PDF
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Reader({
  owner,
  pdf,
  page,
  remember,
  close,
}: {
  owner: string;
  pdf: StudyPdf;
  page: number;
  remember: (page: number) => Promise<void>;
  close: () => void;
}) {
  const [error, setError] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const chosen = useQuery({
    queryKey: ["study-pdf-file", owner, pdf.id],
    queryFn: () => readStudyPdf(owner, pdf),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) close();
      }}
    >
      <DialogContent className="max-w-5xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="break-words">{pdf.title}</DialogTitle>
          <DialogDescription>
            PDF privado. Ao avançar ou voltar, sua página é salva.
          </DialogDescription>
        </DialogHeader>
        {chosen.isPending ? (
          <p role="status" className="text-sm">
            Carregando PDF…
          </p>
        ) : chosen.isError ? (
          <div className="space-y-3">
            <p role="alert">Não foi possível abrir o PDF.</p>
            <Button type="button" variant="outline" onClick={() => void chosen.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : (
          <PdfSplitViewer
            file={chosen.data}
            initialPage={page}
            onPageChange={(next) => {
              void remember(next)
                .then(() => {
                  if (active.current) setError(false);
                })
                .catch(() => {
                  if (active.current) setError(true);
                });
            }}
          />
        )}
        {error && (
          <p role="status" className="text-sm text-destructive">
            Não foi possível salvar a última página no servidor.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function StudyPdfLibrary({ scope }: { scope?: StudyPdfScope | undefined } = {}) {
  const owner = useSession().session?.user.id;
  return owner ? (
    <PdfLibraryForUser owner={owner} scope={scope} key={JSON.stringify(libraryKey(owner, scope))} />
  ) : (
    <section className="mx-auto max-w-5xl space-y-3">
      <h1 className="study-title">Arquivos</h1>
      <p className="text-muted-foreground">
        Entre na sua conta para usar sua biblioteca privada de PDFs.
      </p>
    </section>
  );
}

function PdfLibraryForUser({ owner, scope }: { owner: string; scope?: StudyPdfScope | undefined }) {
  const client = useQueryClient();
  const [upload, setUpload] = useState<Uploader>();
  const [open, setOpen] = useState<StudyPdf>();
  const [remove, setRemove] = useState<StudyPdf>();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const pages = useRef(new Map<string, number>());
  const queues = useRef(new Map<string, Promise<void>>());
  const key = libraryKey(owner, scope);
  const list = useInfiniteQuery({
    queryKey: key,
    initialPageParam: 0,
    getNextPageParam: (last: Awaited<ReturnType<typeof listStudyPdfs>>) => last.next,
    retry: false,
    queryFn: ({ pageParam, signal }) => listStudyPdfs(owner, pageParam, signal, scope),
  });
  const docs = [
    ...new Map(
      list.data?.pages.flatMap((page) => page.rows.map((doc) => [doc.id, doc] as const)),
    ).values(),
  ];
  const refresh = () => {
    void client.invalidateQueries({ queryKey: pdfLibraryPrefix(owner) });
    void client.invalidateQueries({ queryKey: studyPdfTopicsKey(owner) });
  };
  function remember(id: string, page: number) {
    pages.current.set(id, page);
    const prev = queues.current.get(id) ?? Promise.resolve();
    const op = prev.catch(() => {}).then(() => saveStudyPdfPage(owner, id, page));
    queues.current.set(id, op);
    void op
      .finally(() => {
        if (queues.current.get(id) === op) queues.current.delete(id);
      })
      .catch(() => {});
    return op;
  }
  async function confirmDelete(pdf: StudyPdf) {
    if (removing) return;
    setRemoving(true);
    setError("");
    try {
      await deleteStudyPdf(owner, pdf);
      pages.current.delete(pdf.id);
      setRemove(undefined);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível excluir o PDF.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section className="mx-auto min-w-0 max-w-5xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {scope ? (
            <h2 className="study-section-title">Arquivos</h2>
          ) : (
            <h1 className="study-title">Todos os arquivos</h1>
          )}
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            <LockKeyhole className="size-4 shrink-0" aria-hidden="true" /> Sua biblioteca privada de
            PDFs{scope ? ` · ${[scope.area, scope.subject].filter(Boolean).join(" · ")}` : ""}
          </p>
        </div>
        {list.isSuccess && (
          <Button type="button" onClick={() => setUpload({})}>
            <FilePlus2 /> Adicionar PDF
          </Button>
        )}
      </header>
      {list.isPending ? (
        <p role="status" className="text-muted-foreground">
          Carregando arquivos…
        </p>
      ) : list.isError && !docs.length ? (
        <div className="paper-card space-y-3 p-5">
          <p role="alert">
            {isStudyPdfNotInstalled(list.error)
              ? "A biblioteca de PDFs ainda não está ativa neste ambiente."
              : "Não foi possível carregar os arquivos."}
          </p>
          <Button type="button" variant="outline" onClick={() => void list.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : !docs.length ? (
        <div className="paper-card space-y-2 p-5">
          <FileText className="size-6 text-primary-text" aria-hidden="true" />
          <p className="font-medium">
            {scope ? "Nenhum PDF neste tema" : "Nenhum PDF na biblioteca"}
          </p>
          <p className="text-sm text-muted-foreground">
            Adicione um PDF para ler aqui e voltar à última página.
          </p>
        </div>
      ) : (
        <ul className="m-0 grid min-w-0 list-none gap-3 p-0 md:grid-cols-2">
          {docs.map((pdf) => (
            <li key={pdf.id} className="paper-card flex min-w-0 flex-col gap-3 p-4">
              <div className="flex min-w-0 items-start gap-3">
                <FileText className="mt-0.5 size-5 shrink-0 text-primary-text" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold">{pdf.title}</h2>
                  <p className="break-words text-xs text-muted-foreground">
                    {[pdf.area, pdf.subject].filter(Boolean).join(" · ") || "Sem vínculo"} ·{" "}
                    {(pdf.size_bytes / 1048576).toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                      minimumFractionDigits: 1,
                    })}{" "}
                    MB
                  </p>
                  {!pdf.ready && (
                    <p className="mt-1 text-xs text-muted-foreground">Envio não concluído</p>
                  )}
                </div>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                {pdf.ready ? (
                  <Button type="button" variant="outline" onClick={() => setOpen(pdf)}>
                    <BookOpen /> Abrir PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setUpload({ pending: pdf })}
                  >
                    Concluir envio
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Excluir ${pdf.title}`}
                  onClick={() => {
                    setRemove(pdf);
                    setError("");
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "Carregando…" : "Mostrar mais"}
        </Button>
      )}
      {list.isFetchNextPageError && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar mais arquivos.
        </p>
      )}
      {upload && (
        <UploadPdf
          key={upload.pending?.id ?? "novo"}
          owner={owner}
          pending={upload.pending}
          scope={scope}
          onClose={() => setUpload(undefined)}
          onChange={refresh}
        />
      )}
      {open && (
        <Reader
          key={open.id}
          owner={owner}
          pdf={open}
          page={pages.current.get(open.id) ?? open.last_page}
          remember={(page) => remember(open.id, page)}
          close={() => {
            setOpen(undefined);
            refresh();
          }}
        />
      )}
      <AlertDialog
        open={!!remove}
        onOpenChange={(visible) => {
          if (!visible && !removing) {
            setRemove(undefined);
            setError("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir PDF?</AlertDialogTitle>
            <AlertDialogDescription>
              O arquivo sai da sua biblioteca e a última página lida será apagada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={(event) => {
                event.preventDefault();
                if (remove) void confirmDelete(remove);
              }}
            >
              {removing ? "Excluindo…" : "Excluir PDF"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
