import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PdfSplitViewer } from "@/components/PdfSplitViewer";
import { readSharedKitPdf, type SharedKitPdf } from "@/lib/kit-pdf-sharing";

function SharedPdfReader({
  owner,
  pdf,
  close,
}: {
  owner: string;
  pdf: SharedKitPdf;
  close: () => void;
}) {
  const file = useQuery({
    queryKey: ["study-kit-shared-pdf-contents", owner, pdf.id],
    queryFn: () => readSharedKitPdf(owner, pdf),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  return (
    <Dialog
      open
      onOpenChange={(on) => {
        if (!on) close();
      }}
    >
      <DialogContent className="max-w-5xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="break-words">{pdf.title}</DialogTitle>
          <DialogDescription>
            PDF da edição compartilhada. A leitura não altera o progresso do autor.
          </DialogDescription>
        </DialogHeader>
        {file.isPending ? (
          <p role="status">Carregando PDF…</p>
        ) : file.isError ? (
          <div className="space-y-2">
            <p role="alert">
              {file.error instanceof Error ? file.error.message : "Não foi possível abrir o PDF."}
            </p>
            <Button variant="outline" onClick={() => void file.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : (
          <PdfSplitViewer file={file.data} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SharedKitPdfs({
  owner,
  files,
  heading = "PDFs compartilhados nesta edição",
}: {
  owner: string;
  files: readonly SharedKitPdf[];
  heading?: string;
}) {
  const [open, setOpen] = useState<SharedKitPdf>();
  if (!files.length) return null;
  return (
    <section aria-label={heading} className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{heading}</h3>
      <p className="text-xs text-muted-foreground">
        Estes PDFs acompanham o kit enquanto a edição estiver publicada.
      </p>
      <ul className="space-y-2">
        {files.map((pdf) => (
          <li
            key={pdf.id}
            className="paper-card flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
          >
            <div className="flex min-w-0 items-start gap-2">
              <FileText className="mt-0.5 size-4 shrink-0 text-primary-text" aria-hidden="true" />
              <div className="min-w-0">
                <p className="break-words font-medium">{pdf.title}</p>
                <p className="break-words text-xs text-muted-foreground">
                  {[pdf.area, pdf.subject].filter(Boolean).join(" › ") || "Sem vínculo"}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              type="button"
              aria-label={`Abrir PDF ${pdf.title}`}
              onClick={() => setOpen(pdf)}
            >
              Abrir PDF
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <SharedPdfReader key={open.id} owner={owner} pdf={open} close={() => setOpen(undefined)} />
      )}
    </section>
  );
}
