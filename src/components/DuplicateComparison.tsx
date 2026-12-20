import { useEffect, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { registerNativeBack } from "@/lib/native-back";
import type { Version } from "@/lib/duplicate-review";

function QuestionVersion({ label, item }: { label: string; item: Version }) {
  const metadata = [item.area, item.subject, item.instituicao ?? item.banca, item.ano, item.source].filter(Boolean).join(" · ");
  return <article className="min-w-0 rounded-xl border border-border bg-card p-3 sm:p-4">
    <h3 className="font-semibold text-primary-text">{label}</h3>
    {metadata && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{metadata}</p>}
    {item.history && <p className="mt-1 text-xs text-primary-text">Tem respostas ou anotações</p>}
    <p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.statement}</p>
    {Array.isArray(item.options) && <ul className="mt-2 space-y-1 text-sm">
      {item.options.map((o, i) => <li key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{typeof o === "string" ? o : `${o?.letter ?? ""}) ${o?.text ?? ""}`}</li>)}
    </ul>}
    {item.answer && <p className="mt-2 text-sm"><strong>Gabarito:</strong> {item.answer}</p>}
    {!!item.images?.length && <div className="mt-2 flex flex-wrap gap-2">{item.images.map((url, i) =>
      /^https?:\/\/|^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(url)
        ? <img key={i} src={url} alt={`Imagem ${i + 1} da questão`} className="max-h-48 max-w-full rounded object-contain" loading="lazy" referrerPolicy="no-referrer" />
        : <span key={i} className="text-xs text-muted-foreground">Imagem anexada</span>)}</div>}
    {!!item.tags?.length && <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">Tags: {item.tags.join(", ")}</p>}
    {item.explanation && <details className="mt-2 text-sm"><summary className="cursor-pointer">Ver comentário</summary><p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.explanation}</p></details>}
  </article>;
}
export function DuplicateComparison({ left, right, labels, choice, onChoose, onClose, busy, summary, extras, children }: {
  left: Version; right: Version; labels: [string, string]; choice: 0 | 1 | null; onChoose: (choice: 0 | 1) => void;
  onClose: () => void; busy?: boolean; summary: string; extras?: ReactNode; children: ReactNode;
}) {
  const name = useId();
  const [visible, setVisible] = useState(0);
  const short = labels.map(label => label.replace("A versão do banco", "Do banco").replace("A versão ", "Versão ").replace(" do arquivo", ""));
  useEffect(() => registerNativeBack(() => { if (!busy) onClose(); }), [onClose, busy]);
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="flex h-[min(52rem,calc(100dvh-2rem))] max-w-5xl flex-col gap-2 overflow-y-auto p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-9 text-left">
        <DialogTitle>Comparar questões repetidas</DialogTitle>
        <DialogDescription>{summary}</DialogDescription>
      </DialogHeader>
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:hidden">
        {short.map((label, index) => <Button key={index} type="button" variant={visible === index ? "secondary" : "outline"}
          className="min-h-11" aria-pressed={visible === index} aria-label={`Mostrar ${labels[index]}`}
          onClick={() => setVisible(index)}>{label}</Button>)}
      </div>
      <div className="grid min-h-32 flex-1 grid-rows-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {[left, right].map((item, index) => <div key={index} tabIndex={0} role="region" aria-label={labels[index]}
          className={`min-w-0 overflow-y-auto overscroll-contain rounded-xl focus-visible:outline-ring ${visible === index ? "" : "hidden sm:block"}`}>
          <QuestionVersion label={labels[index]!} item={item} />
        </div>)}
      </div>
      {extras}
      <p role="status" className="text-sm font-medium">{choice === null ? "Escolha uma versão" : "Escolha atual · " + labels[choice]}</p>
      <fieldset disabled={busy} className="grid min-w-0 shrink-0 grid-cols-2 gap-2">
        <legend className="sr-only">Qual versão você quer manter?</legend>
        {short.map((label, index) => <div key={index} className="min-w-0">
          <label className="flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-border px-2 text-sm font-medium has-checked:border-primary-text has-checked:bg-muted">
            <input type="radio" name={name} aria-label={`Manter ${labels[index]?.toLocaleLowerCase("pt-BR")}`} className="size-4 shrink-0 accent-primary" checked={choice === index} onChange={() => onChoose(index as 0 | 1)} />
            Manter {label.toLocaleLowerCase("pt-BR")}
          </label>
        </div>)}
      </fieldset>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:px-1 border-t border-border pt-2 [&>button]:min-h-11 [&>button]:h-auto [&>button]:whitespace-normal">{children}</div>
    </DialogContent>
  </Dialog>;
}
export function DuplicateDeleteActions({ busy, choice, onSkip, onConfirm }: {
  busy: boolean; choice: 0 | 1 | null; onSkip: () => void; onConfirm: () => void;
}) {
  return <>
    <p className="w-full text-xs text-muted-foreground">As respostas e anotações da cópia excluída não serão transferidas.</p>
    <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onSkip}>Pular grupo</Button>
    <Button type="button" variant="destructive" className="min-h-11" disabled={choice === null || busy} onClick={onConfirm}>
      {busy ? "Excluindo…" : "Confirmar exclusão da outra versão"}
    </Button>
  </>;
}
