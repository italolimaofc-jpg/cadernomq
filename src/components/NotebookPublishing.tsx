import { LoadingBlock } from "@/components/ui/skeleton";
import { Globe, Lock } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useNotebookPublication, useNotebookPublishing } from "@/lib/notebook-community";
import { questionCountLabel } from "@/lib/notebooks";

export function NotebookPublishing({ userId, id }: { userId: string; id: string }) {
  const status = useNotebookPublication(userId, id);
  const actions = useNotebookPublishing(userId, id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const published = !!status.data?.publicationId;

  async function confirm() {
    if (!status.data || status.isFetching || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (status.data.publicationId) {
        await actions.unpublish(status.data.publicationId);
        toast.success("Caderno retirado da Comunidade.");
      } else {
        await actions.publish(status.data);
        toast.success("Caderno publicado na Comunidade.");
      }
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível atualizar a publicação.");
      await status.refetch();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (status.isPending) return <LoadingBlock kind="text" label="Consultando publicação…" />;
  if (!status.data) return <p role="status" className="text-sm">Publicação indisponível. <button type="button" className="underline"
    onClick={() => void status.refetch()}>Tentar novamente</button></p>;

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
      <p className="flex items-center gap-2 text-sm font-medium">
        {published ? <Globe aria-hidden="true" className="size-4 shrink-0" /> : <Lock aria-hidden="true" className="size-4 shrink-0" />}
        {published ? "Publicado na Comunidade" : "Caderno privado"}
      </p>
      <Dialog open={open} onOpenChange={next => {
        if (pending.current) return;
        if (next) {
          setError("");
          void status.refetch();
        }
        setOpen(next);
      }}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className="min-h-11">
            {published ? "Despublicar" : "Publicar na Comunidade"}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-[min(28rem,calc(100%-2rem))]">
          <DialogHeader>
            <DialogTitle>{published ? "Despublicar caderno" : "Publicar caderno"}</DialogTitle>
            <DialogDescription>
              {published
                ? "A versão compartilhada sairá da Comunidade. As cópias já feitas continuarão nas contas dos estudantes."
                : "A Comunidade receberá uma versão com o título, a capa e as questões do Banco Público. Para atualizar a versão compartilhada, despublique e publique novamente."}
            </DialogDescription>
          </DialogHeader>
          {status.isFetching && !busy ? <p role="status" className="text-sm">Conferindo publicação…</p> : !published && (
            <div className="space-y-1 text-sm">
              <p>Banco Público · {questionCountLabel(status.data.publicCount)} na versão compartilhada</p>
              {status.data.excludedCount > 0 && (
                <p className="font-medium">Meu Banco · {questionCountLabel(status.data.excludedCount)} {status.data.excludedCount === 1 ? "ficará de fora" : "ficarão de fora"}</p>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {status.isError && <p role="alert" className="text-sm text-destructive">Não foi possível conferir a publicação.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="button" className="min-h-11" disabled={busy || status.isFetching || status.isError}
              onClick={() => void confirm()}>{busy ? "Salvando…" : published ? "Despublicar caderno" : "Publicar caderno"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
