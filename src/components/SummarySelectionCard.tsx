import * as Dialog from "@radix-ui/react-dialog";
import type { Editor } from "@tiptap/react";
import { Layers, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import { QuestionToCard } from "./QuestionToCard";

function selectedText(editor: Editor) {
  if (editor.isDestroyed) return "";
  const { from, to, empty } = editor.state.selection;
  return empty ? "" : editor.state.doc.textBetween(from, to, "\n").trim();
}

export function SummarySelectionCard({ editor, area, subject }: {
  editor: Editor;
  area: string;
  subject: string;
}) {
  const [selection, setSelection] = useState(() => selectedText(editor));
  const [draft, setDraft] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const update = () => setSelection(selectedText(editor));
    update();
    editor.on("transaction", update);
    return () => { editor.off("transaction", update); };
  }, [editor]);

  const shown = draft !== null;
  useEffect(() => shown ? registerNativeBack(() => setDraft(null)) : undefined, [shown]);

  function open() {
    const text = selectedText(editor);
    if (text) setDraft(text);
  }

  return (
    <Dialog.Root open={shown} onOpenChange={value => { if (!value) setDraft(null); }}>
      <Button ref={trigger} type="button" variant="outline" size="sm" className="min-h-11 shrink-0 aria-disabled:opacity-60"
        title={selection ? "Criar flashcard deste trecho" : "Selecione um trecho para criar um flashcard"}
        aria-haspopup="dialog" aria-disabled={!selection} data-has-selection={!!selection}
        onPointerDown={event => { if (selection) event.preventDefault(); }} onClick={open}>
        <Layers aria-hidden="true" /> Criar flashcard
      </Button>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[109] bg-background/80" />
        <Dialog.Content className="fixed inset-x-2 top-1/2 z-[110] mx-auto max-h-[calc(100dvh-1rem)] max-w-xl -translate-y-1/2 space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-4 text-foreground shadow-2xl sm:inset-x-6 sm:p-5"
          onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
          <header className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <Dialog.Title className="font-display text-xl">Criar flashcard</Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">Edite e salve no baralho que você escolher.</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Fechar flashcard">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          {draft !== null && <QuestionToCard
            sourceKind="resumo"
            src={{ area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: "", options: [], answer: "", explanation: draft }}
            onClose={() => setDraft(null)}
          />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
