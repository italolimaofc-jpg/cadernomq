import { ConfirmAction } from "./ConfirmAction";
import { useState } from "react";
import { toast } from "sonner";
import { DIFFICULTIES, useStore } from "@/lib/store";
import { SaveNotebookBatch } from "@/components/SaveNotebookBatch";
import { downloadJson } from "@/lib/export";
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

/** Actions for the selected questions. */
export function BulkBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { questions, tags, setTags, updateQuestions, deleteQuestions, reset } = useStore();
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [tag, setTag] = useState("");
  const [confirm, setConfirm] = useState(false);
  const run = async (fn: () => Promise<void> | void, msg: string) => {
    try {
      await fn();
      toast.success(msg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  return (
    <div className="paper-card mx-auto flex max-w-3xl flex-wrap items-center gap-2 p-3 text-sm">
      <span className="font-semibold">{ids.length} selecionada(s)</span>
      <SaveNotebookBatch bank="private" ids={ids} />
      <input
        className="tag-input w-32"
        aria-label="Nova área"
        placeholder="Nova área"
        value={area}
        onChange={(e) => setArea(e.target.value)}
      />
      <button
        className="chip"
        disabled={!area.trim()}
        onClick={() =>
          run(() => updateQuestions(ids, { area: area.trim() }), "Área alterada").then(() =>
            setArea(""),
          )
        }
      >
        Aplicar
      </button>
      <input
        className="tag-input w-32"
        aria-label="Novo assunto"
        placeholder="Novo assunto"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
      />
      <button
        className="chip"
        disabled={!subject.trim()}
        onClick={() =>
          run(() => updateQuestions(ids, { subject: subject.trim() }), "Assunto alterado").then(
            () => setSubject(""),
          )
        }
      >
        Aplicar
      </button>
      <select
        className="tag-input w-32 bg-transparent"
        value=""
        aria-label="Nova dificuldade"
        onChange={(e) => {
          const d = e.target.value;
          void run(
            () => updateQuestions(ids, { difficulty: d === "__none" ? null : d }),
            "Dificuldade alterada",
          );
        }}
      >
        <option value="" disabled>
          Dificuldade…
        </option>
        {DIFFICULTIES.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
        <option value="__none">Sem dificuldade</option>
      </select>
      <input
        className="tag-input w-28"
        aria-label="Etiqueta"
        placeholder="+ etiqueta"
        value={tag}
        onChange={(e) => setTag(e.target.value)}
      />
      <button
        className="chip"
        disabled={!tag.trim()}
        onClick={() =>
          run(
            () =>
              ids.forEach((id) => {
                const t = tags[id] ?? [];
                if (!t.includes(tag.trim())) setTags(id, [...t, tag.trim()]);
              }),
            "Etiqueta adicionada",
          ).then(() => setTag(""))
        }
      >
        Etiquetar
      </button>
      <ConfirmAction
        label="Zerar respostas"
        scope={"Remover as respostas de " + ids.length + " questões selecionadas no Meu Banco."}
        action={async () => {
          await reset(ids);
        }}
      />
      <button
        className="chip"
        onClick={() =>
          downloadJson(
            questions.filter((q) => ids.includes(q.id)),
            tags,
            "questoes-selecionadas.json",
          )
        }
      >
        Exportar
      </button>
      <button className="chip text-destructive" onClick={() => setConfirm(true)}>
        Excluir
      </button>
      <button className="ml-auto text-muted-foreground underline" onClick={onDone}>
        Limpar seleção
      </button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {ids.length} questão(ões)?</AlertDialogTitle>
            <AlertDialogDescription>
              No Meu Banco, isso apaga as questões, respostas e comentários. Não dá para desfazer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => run(() => deleteQuestions(ids), "Questões excluídas").then(onDone)}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
