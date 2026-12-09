import { useRef, useState } from "react";
import { BookmarkPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useNotebookActions, useNotebooks, type NotebookBank } from "@/lib/notebooks";
import { useSession } from "@/lib/store";

export function SaveNotebookBatch({ bank, ids }: { bank: NotebookBank; ids: readonly string[] }) {
  const userId = useSession().session?.user.id;
  if (!userId || !ids.length) return null;
  return <BatchDialog key={userId} userId={userId} bank={bank} ids={ids} />;
}

function BatchDialog({ userId, bank, ids }: { userId: string; bank: NotebookBank; ids: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const list = useNotebooks(open ? userId : "");
  const actions = useNotebookActions(userId);
  const destination = list.data?.find(item => choice ? item.id === choice : item.isDefault);
  const count = selection.length;

  return (
    <Dialog open={open} onOpenChange={next => {
      if (pending.current) return;
      if (next) {
        setSelection([...new Set(ids)]);
        setChoice("");
        setError("");
      }
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="min-h-11">
          <BookmarkPlus aria-hidden="true" /> Salvar em caderno
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-[min(28rem,calc(100%-2rem))]">
        <DialogHeader>
          <DialogTitle>Salvar em caderno</DialogTitle>
          <DialogDescription>
            Escolha o caderno para salvar {count} {count === 1 ? "questão selecionada" : "questões selecionadas"}. As que já estiverem nele não serão duplicadas.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (pending.current || !destination || !count) return;
          pending.current = true;
          setBusy(true);
          setError("");
          try {
            await actions.saveQuestions(destination.id, bank, selection);
            toast.success(`Seleção salva em “${destination.name}”.`);
            setOpen(false);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Não foi possível salvar a seleção.");
          } finally {
            pending.current = false;
            setBusy(false);
          }
        }}>
          {list.isPending && <p role="status" className="text-sm text-muted-foreground">Carregando seus cadernos…</p>}
          {list.isError && <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar os cadernos.{" "}
            <button type="button" className="underline underline-offset-4" onClick={() => void list.refetch()}>Tentar novamente</button>
          </p>}
          {list.data && <label className="grid gap-1 text-sm">
            Caderno de destino
            <select className="field w-full" value={destination?.id ?? ""} disabled={busy}
              onChange={event => { setChoice(event.target.value); setError(""); }}>
              {!destination && <option value="" disabled>Escolha outro caderno</option>}
              {list.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" disabled={busy}
              onClick={() => { if (!pending.current) setOpen(false); }}>Cancelar</Button>
            <Button type="submit" className="min-h-11" disabled={busy || list.isError || !destination || !count}>
              {busy ? "Salvando…" : count === 1 ? "Salvar questão" : "Salvar questões"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
