import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { FilePlus2, FileText, Link2Off } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  kitPdfMigrationMissing,
  kitPdfsKey,
  kitPdfTopic,
  linkKitPdf,
  unlinkKitPdf,
  type useKitPdfs,
} from "@/lib/study-kit-pdfs";
import { kitTopicKey } from "@/lib/study-kits";
import { listStudyPdfs, type StudyPdf } from "@/lib/study-pdfs";
import { useStudyPdfPageMemory } from "@/lib/use-study-pdf-page-memory";

const StudyPdfReader = lazy(() =>
  import("@/components/StudyPdfLibrary").then(({ StudyPdfReader: Reader }) => ({
    default: Reader,
  })),
);

const labels = (pdf: StudyPdf) =>
  [pdf.area, pdf.subject]
    .filter((value, i, all) => !!value && all.indexOf(value) === i)
    .join(" · ");
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Não foi possível concluir a operação.";

function KitPdfPicker({
  owner,
  kitId,
  linked,
  close,
}: {
  owner: string;
  kitId: string;
  linked: ReadonlySet<string>;
  close: () => void;
}) {
  const client = useQueryClient();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState("");
  const lock = useRef(false);
  const list = useInfiniteQuery({
    queryKey: ["study-pdfs", owner, null, null],
    initialPageParam: 0,
    getNextPageParam: (last: Awaited<ReturnType<typeof listStudyPdfs>>) => last.next,
    queryFn: ({ pageParam, signal }) => listStudyPdfs(owner, pageParam, signal),
    retry: false,
  });
  const files = [
    ...new Map(
      list.data?.pages.flatMap(({ rows }) =>
        rows.filter((pdf) => pdf.ready).map((pdf) => [pdf.id, pdf] as const),
      ),
    ).values(),
  ];

  async function attach(pdf: StudyPdf) {
    if (lock.current || linked.has(pdf.id)) return;
    lock.current = true;
    setPending(pdf.id);
    setError("");
    try {
      await linkKitPdf(owner, kitId, pdf.id);
      await client.invalidateQueries({ queryKey: kitPdfsKey(owner, kitId) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setPending(undefined);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !lock.current) close();
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Vincular PDF ao kit</DialogTitle>
          <DialogDescription>
            Escolha um PDF da sua biblioteca. Vincular não compartilha o arquivo.
          </DialogDescription>
        </DialogHeader>
        {list.isPending ? (
          <p role="status">Carregando a biblioteca…</p>
        ) : list.isError && !list.data ? (
          <div className="space-y-2">
            <p role="alert">Não foi possível abrir a biblioteca.</p>
            <Button type="button" variant="outline" onClick={() => void list.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : (
          <>
            {!files.length ? (
              <p className="status-panel">
                {list.hasNextPage
                  ? "Nenhum PDF pronto nesta página."
                  : "Adicione um PDF em Área de Estudo → Arquivos para poder vinculá-lo."}
              </p>
            ) : (
              <ul aria-label="PDFs da biblioteca" className="space-y-2">
                {files.map((pdf) => (
                  <li
                    key={pdf.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border pb-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium break-words">{pdf.title}</p>
                      {labels(pdf) && (
                        <p className="text-sm text-muted-foreground">{labels(pdf)}</p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!!pending || linked.has(pdf.id)}
                      aria-label={
                        linked.has(pdf.id) ? `${pdf.title} já vinculado` : `Vincular ${pdf.title}`
                      }
                      onClick={() => void attach(pdf)}
                    >
                      {linked.has(pdf.id)
                        ? "Vinculado"
                        : pending === pdf.id
                          ? "Vinculando…"
                          : "Vincular"}
                    </Button>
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
              <p role="alert">Não foi possível carregar mais arquivos.</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function StudyKitFiles({
  owner,
  kitId,
  files,
  topic,
  sharedFiles,
  onShowAll,
}: {
  owner: string;
  kitId: string;
  files: ReturnType<typeof useKitPdfs>;
  topic?: string | undefined;
  sharedFiles?: ReactNode;
  onShowAll?: () => void;
}) {
  const client = useQueryClient();
  const [picker, setPicker] = useState(false);
  const [open, setOpen] = useState<StudyPdf>();
  const [unlinking, setUnlinking] = useState<string>();
  const [error, setError] = useState("");
  const lock = useRef(false);
  const pageMemory = useStudyPdfPageMemory(owner);
  const linked = new Set((files.data ?? []).map(({ id }) => id));
  const visible = (files.data ?? []).filter(
    (pdf) => !topic || kitTopicKey(kitPdfTopic(pdf)) === topic,
  );

  async function unlink(pdf: StudyPdf) {
    if (lock.current) return;
    lock.current = true;
    setUnlinking(pdf.id);
    setError("");
    try {
      await unlinkKitPdf(owner, kitId, pdf.id);
      await client.invalidateQueries({ queryKey: kitPdfsKey(owner, kitId) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setUnlinking(undefined);
    }
  }
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Os PDFs vinculados continuam na sua biblioteca privada.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={files.isPending || files.isError}
          onClick={() => setPicker(true)}
        >
          <FilePlus2 aria-hidden="true" /> Vincular PDF
        </Button>
      </div>
      {files.isPending ? (
        <p role="status">Carregando os PDFs do kit…</p>
      ) : files.isError ? (
        <div className="status-panel space-y-2">
          <p role="alert">
            {kitPdfMigrationMissing(files.error)
              ? "Os PDFs dos kits ainda não estão ativos neste ambiente."
              : "Não foi possível carregar os arquivos do kit."}
          </p>
          <Button type="button" variant="outline" onClick={() => void files.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : visible.length ? (
        <ul aria-label="PDFs vinculados" className="space-y-2">
          {visible.map((pdf) => (
            <li
              key={pdf.id}
              className="paper-card flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
            >
              <div className="flex min-w-0 items-start gap-2">
                <FileText aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary-text" />
                <div className="min-w-0">
                  <p className="font-medium break-words">{pdf.title}</p>
                  {labels(pdf) && <p className="text-sm text-muted-foreground">{labels(pdf)}</p>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Abrir PDF: ${pdf.title}`}
                  onClick={() => setOpen(pdf)}
                >
                  Abrir PDF
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!!unlinking}
                  aria-label={`Desvincular ${pdf.title} deste kit`}
                  onClick={() => void unlink(pdf)}
                >
                  <Link2Off aria-hidden="true" />{" "}
                  {unlinking === pdf.id ? "Desvinculando…" : "Desvincular"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !sharedFiles && (
          <div className="status-panel space-y-2">
            <p>{topic ? "Não há arquivos deste assunto neste kit." : "Nenhum PDF neste kit."}</p>
            {topic && onShowAll && (
              <Button type="button" variant="outline" onClick={onShowAll}>
                Ver todos os assuntos
              </Button>
            )}
          </div>
        )
      )}
      {sharedFiles}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {picker && (
        <KitPdfPicker owner={owner} kitId={kitId} linked={linked} close={() => setPicker(false)} />
      )}
      {open && (
        <Suspense fallback={<p role="status">Abrindo o leitor…</p>}>
          <StudyPdfReader
            key={open.id}
            owner={owner}
            pdf={open}
            page={pageMemory.lastPage(open)}
            remember={(page) => pageMemory.remember(open.id, page)}
            close={() => setOpen(undefined)}
          />
        </Suspense>
      )}
    </div>
  );
}
