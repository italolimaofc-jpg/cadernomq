import { useRef, useState, type RefObject } from "react";
import { AlertTriangle, Flag, Layers, MoreVertical, Pencil, RotateCcw, Sparkles, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmAction } from "./ConfirmAction";
import { ReportButton } from "./ReportButton";
import { ShareDialog, useShareToGroup } from "./ShareToGroupButton";

export type ConfirmQuestionAction = { scope: string; run: () => Promise<unknown> };
export type AttentionQuestionAction = { required: boolean; set: (required: boolean) => Promise<unknown> };

export function QuestionActionMenu({
  questionId, statement, trigger, onEdit, redo, retry, remove, attention, onFlashcard, onDeepen, reportable, allowTools,
}: {
  questionId: string;
  statement: string;
  trigger: RefObject<HTMLButtonElement | null>;
  onEdit?: (() => void) | undefined;
  redo?: ConfirmQuestionAction | undefined;
  retry?: (() => void) | undefined;
  remove?: ConfirmQuestionAction | undefined;
  attention?: AttentionQuestionAction | undefined;
  onFlashcard?: (() => void) | undefined;
  onDeepen: () => void;
  reportable?: boolean | undefined;
  allowTools: boolean;
}) {
  const [confirm, setConfirm] = useState<"redo" | "remove" | null>(null);
  const [report, setReport] = useState(false);
  const [reported, setReported] = useState(false);
  const [flagBusy, setFlagBusy] = useState(false);
  const flagLock = useRef(false);
  const share = useShareToGroup();
  const management = !!(onEdit || redo || retry || remove || attention);
  if (!management && !allowTools) return null;
  async function toggleAttention() {
    if (!attention || flagLock.current) return;
    flagLock.current = true;
    setFlagBusy(true);
    try {
      await attention.set(!attention.required);
      toast.success(attention.required ? "Sinalização retirada." : "Questão sinalizada para atenção.");
    } catch {
      toast.error("Não foi possível atualizar a sinalização da questão.");
    } finally {
      flagLock.current = false;
      setFlagBusy(false);
    }
  }
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} type="button" variant="ghost" size="icon" aria-label="Mais ações da questão" title="Mais ações da questão">
            <MoreVertical aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          {redo ? <DropdownMenuItem onSelect={() => setConfirm("redo")}><RotateCcw aria-hidden="true" />Refazer questão</DropdownMenuItem> : retry && <DropdownMenuItem onSelect={retry}><RotateCcw aria-hidden="true" />Refazer questão</DropdownMenuItem>}
          {onEdit && <DropdownMenuItem onSelect={onEdit}><Pencil aria-hidden="true" />Editar questão</DropdownMenuItem>}
          {remove && <DropdownMenuItem onSelect={() => setConfirm("remove")} className="text-destructive [&>svg]:text-destructive"><Trash2 aria-hidden="true" />Excluir questão</DropdownMenuItem>}
          {allowTools && management && <DropdownMenuSeparator />}
          {allowTools && <>
            <DropdownMenuItem disabled={!onFlashcard} onSelect={() => onFlashcard?.()}><Layers aria-hidden="true" />Gerar flashcard</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDeepen}><Sparkles aria-hidden="true" />Aprofundar</DropdownMenuItem>
            {reportable && <DropdownMenuItem onSelect={() => setReport(true)}><Flag aria-hidden="true" />{reported ? "Erro reportado" : "Reportar erro"}</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => void share.start()}><Users aria-hidden="true" />Compartilhar no grupo</DropdownMenuItem>
          </>}
          {attention && <>
            {allowTools && <DropdownMenuSeparator />}
            <DropdownMenuItem disabled={flagBusy} onSelect={() => void toggleAttention()}>
              <AlertTriangle aria-hidden="true" />
              {attention.required ? "Retirar sinalização" : "Sinalizar atenção"}
            </DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
      {redo && <ConfirmAction label="Refazer questão" scope={redo.scope} action={redo.run} controlledOpen={confirm === "redo"} onControlledOpenChange={(open) => setConfirm(open ? "redo" : null)} returnFocus={trigger} />}
      {remove && <ConfirmAction label="Excluir questão" scope={remove.scope} action={remove.run} controlledOpen={confirm === "remove"} onControlledOpenChange={(open) => setConfirm(open ? "remove" : null)} returnFocus={trigger} />}
      {allowTools && reportable && <ReportButton key={questionId} questionId={questionId} controlledOpen={report} onControlledOpenChange={setReport} returnFocus={trigger} onSent={() => setReported(true)} />}
      {allowTools && share.open && <ShareDialog key={share.open} kind={reportable ? "question" : "private_question"} id={questionId} title={statement} owner={share.open} close={share.close} returnFocus={trigger} />}
    </>
  );
}
