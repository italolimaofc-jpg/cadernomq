import { Flag } from "lucide-react";
import { useState, type RefObject } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { REPORT_CATS, sendReport } from "@/lib/reports";
import { cn } from "@/lib/utils";

export function ReportButton({ questionId, controlledOpen, onControlledOpenChange, returnFocus, onSent }: { questionId: string; controlledOpen?: boolean; onControlledOpenChange?: (open: boolean) => void; returnFocus?: RefObject<HTMLButtonElement | null>; onSent?: () => void }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onControlledOpenChange ?? setLocalOpen;
  const [cat, setCat] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function submit() {
    setBusy(true);
    try { await sendReport(questionId, cat, text.trim()); toast.success("Relato enviado! A equipe irá revisar."); setSent(true); onSent?.(); setOpen(false); setCat(""); setText(""); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {controlledOpen === undefined && <DialogTrigger asChild>
        <button className="quiet-action hover:text-destructive">
          <Flag className="size-[18px]" aria-hidden="true" />
          {sent ? "Erro reportado" : "Reportar erro"}
        </button>
      </DialogTrigger>}
        <DialogContent onCloseAutoFocus={returnFocus ? (event) => { event.preventDefault(); returnFocus.current?.focus(); } : undefined}>
          <DialogHeader><DialogTitle>Reportar erro na questão</DialogTitle></DialogHeader>
          <div className="flex flex-wrap gap-2">
            {REPORT_CATS.map((c) => <button key={c} type="button" className={cn("chip", cat === c && "chip-active")} onClick={() => setCat(c)}>{c}</button>)}
          </div>
          <textarea className="note-box" rows={4} placeholder="Descreva o que está incorreto (opcional)…" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn-primary" disabled={!cat || busy} onClick={() => void submit()}>{busy ? "Enviando…" : "Enviar relato"}</button>
        </DialogContent>
    </Dialog>
  );
}
