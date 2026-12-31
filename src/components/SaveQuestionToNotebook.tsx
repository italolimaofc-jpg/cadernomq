import { LoadingBlock } from "@/components/ui/skeleton";
import { useState } from "react";
import { Bookmark, Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { sameNotebookQuestion, useNotebookActions, useNotebooks, type NotebookBank } from "@/lib/notebooks";
import { useSession } from "@/lib/store";

export function SaveQuestionToNotebook({ bank, questionId }: { bank: NotebookBank; questionId: string }) {
  const uid = useSession().session?.user.id;
  if (!uid) return null;
  return <SaveAction key={uid} uid={uid} bank={bank} questionId={questionId} />;
}

function SaveAction({ uid, bank, questionId }: { uid: string; bank: NotebookBank; questionId: string }) {
  const query = useNotebooks(uid);
  const notebooks = query.data ?? [];
  const actions = useNotebookActions(uid);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const ref = { bank, questionId };
  const contains = (questions: typeof notebooks[number]["questions"]) =>
    questions.some(question => sameNotebookQuestion(question, ref));
  const saved = notebooks.some(notebook => contains(notebook.questions));
  const label = saved ? "Questão salva em caderno" : "Salvar questão em caderno";

  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className="size-11" aria-label={label} title={label} aria-pressed={saved} data-saved-question={saved} disabled={saving}>
          <Bookmark aria-hidden="true" className={saved ? "fill-current text-primary-text" : ""} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>Salvar em caderno</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {query.isPending && <LoadingBlock kind="list" label="Carregando cadernos…" />}
        {query.isError && <DropdownMenuItem onSelect={event => { event.preventDefault(); void query.refetch(); }}>
          Tentar carregar cadernos novamente
        </DropdownMenuItem>}
        <div className="max-h-64 overflow-y-auto">
          {notebooks.map(notebook => {
            const checked = contains(notebook.questions);
            return <DropdownMenuItem key={notebook.id} className="min-h-10 gap-2"
              aria-label={(checked ? "Remover de " : "Salvar em ") + notebook.name}
              onSelect={async () => {
                setSaving(true);
                try {
                  await actions.setQuestion(notebook.id, ref, !checked);
                  toast.success(checked ? "Questão removida do caderno." : "Questão salva no caderno.");
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o caderno.");
                } finally {
                  setSaving(false);
                }
              }}>
              <span className="min-w-0 flex-1 break-words">{notebook.name}</span>
              {checked && <Check aria-hidden="true" className="size-4 shrink-0" />}
            </DropdownMenuItem>;
          })}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-10 gap-2" disabled={!query.data} onSelect={() => {
          setName("");
          setError("");
          setCreating(true);
        }}>
          <Plus aria-hidden="true" className="size-4" /> Novo caderno
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={creating} onOpenChange={open => { if (!saving) setCreating(open); }}>
      <DialogContent className="max-w-[min(28rem,calc(100%-2rem))]">
        <DialogHeader>
          <DialogTitle>Novo caderno</DialogTitle>
          <DialogDescription>Esta questão será salva no novo caderno.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          try {
            await actions.create(name, ref);
            setCreating(false);
            toast.success("Caderno criado e questão salva.");
          } catch (error) {
            setError(error instanceof Error ? error.message : "Não foi possível criar o caderno.");
          } finally {
            setSaving(false);
          }
        }}>
          <label className="grid gap-1 text-sm">
            Nome do caderno
            <input className="field" value={name} maxLength={60} autoFocus
              onChange={event => { setName(event.target.value); setError(""); }} required />
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="min-h-11" disabled={saving}>{saving ? "Salvando…" : "Criar e salvar"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
