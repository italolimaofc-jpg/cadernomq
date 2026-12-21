import { useEffect, useRef, useState, type RefObject } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { deepenChat } from "@/lib/deepen.functions";
import type { Question } from "@/lib/store";
import { RichMessage } from "@/components/RichMessage";
import { useAiSettings } from "@/lib/use-ai-settings";
import { AiSettings } from "@/components/ByokDialog";
import { aiErrorMessage } from "@/lib/byok";
import { Button } from "@/components/ui/button";

type Msg = { role: "user" | "assistant"; content: string };

function buildPrompt(q: Question) {
  const opts = (q.options ?? []).map((o) => `${o.letter}) ${o.text}`).join("\n");
  return `Aprofunde esta questão de ${q.area}${q.subject ? ` — ${q.subject}` : ""}.\n\nEnunciado:\n${q.statement}\n\n${opts ? `Alternativas:\n${opts}\n\n` : ""}Gabarito: ${q.answer || "não informado"}${q.explanation ? `\nComentário: ${q.explanation}` : ""}\n\nExplique: 1) o conceito central; 2) por que o gabarito está correto; 3) por que cada alternativa errada está incorreta; 4) armadilhas de prova e uma dica de memorização.`;
}

export function DeepenSheet({
  q,
  open,
  onOpenChange,
  trigger,
}: {
  q: Question;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const run = useServerFn(deepenChat);
  const ai = useAiSettings();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [signature, setSignature] = useState<string>();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lastAi = useRef<HTMLDivElement>(null);
  const prompt = buildPrompt(q);

  useEffect(() => {
    const last = msgs[msgs.length - 1];
    if (busy) {
      end.current?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (last?.role === "assistant")
      lastAi.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [msgs, busy]);

  const restart = () => {
    setMsgs([]);
    setSignature(undefined);
    setErr("");
    setInput("");
  };

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!ai.canUse) {
      ai.setOpen(true);
      return;
    }
    if (msgs.length && (!signature || msgs.length >= 40)) {
      setErr("Não foi possível continuar este histórico. Reinicie a conversa.");
      return;
    }
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next);
    setInput("");
    setErr("");
    setBusy(true);
    try {
      const r = await run({ data: { byok: ai.byok, messages: next, signature } });
      setSignature(r.signature);
      setMsgs([...next, { role: "assistant", content: r.text || "(sem resposta)" }]);
    } catch (e) {
      setErr(aiErrorMessage(e));
      if (
        e instanceof Error &&
        (e.message.includes("AI_ADMIN_ONLY") || e.message.includes("BYOK_INVALID_KEY"))
      )
        ai.setOpen(true);
      setMsgs(msgs);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const enc = encodeURIComponent(prompt);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
        className="flex w-full flex-col gap-3 overflow-hidden sm:max-w-xl"
      >
        <SheetHeader>
          <SheetTitle>Aprofundar</SheetTitle>
          <p className="text-xs text-muted-foreground">
            {[q.area, q.subject].filter(Boolean).join(" · ")}
          </p>
        </SheetHeader>

        <div className="flex flex-wrap gap-2">
          <a
            className="chip"
            target="_blank"
            rel="noreferrer"
            href={`https://chatgpt.com/?q=${enc}`}
          >
            ChatGPT ↗
          </a>
          <a
            className="chip"
            target="_blank"
            rel="noreferrer"
            href={`https://claude.ai/new?q=${enc}`}
          >
            Claude ↗
          </a>
          <a
            className="chip"
            target="_blank"
            rel="noreferrer"
            href="https://gemini.google.com/app"
            onClick={() => void copy()}
          >
            Gemini ↗
          </a>
          <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? "Copiado!" : "Copiar prompt"}
          </Button>
        </div>
        <p className="-mt-1 text-xs text-muted-foreground">
          No Gemini o prompt é copiado: cole na conversa.
        </p>

        <AiSettings settings={ai} />

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {msgs.length === 0 && !busy && (
            <Button className="w-full" disabled={!ai.canUse} onClick={() => void send(prompt)}>
              Explicar esta questão
            </Button>
          )}
          {msgs.map((message, index) => {
            if (index === 0 && message.role === "user") return null;
            if (message.role === "user") {
              return (
                <div
                  key={index}
                  className="reading ml-4 whitespace-pre-wrap rounded-md bg-secondary p-3 sm:ml-8"
                >
                  {message.content}
                </div>
              );
            }
            return (
              <div
                key={index}
                ref={index === msgs.length - 1 ? lastAi : undefined}
                className="rounded-md bg-card p-3"
              >
                <RichMessage text={message.content} />
              </div>
            );
          })}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              Pensando…
            </p>
          )}
          {err && (
            <p role="alert" className="text-sm text-destructive">
              {err}
              {msgs.length > 0 && (
                <Button type="button" variant="outline" disabled={busy} onClick={restart}>
                  Reiniciar conversa
                </Button>
              )}
            </p>
          )}
          <div ref={end} />
        </div>

        {msgs.length > 0 && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <input
              className="field flex-1 text-sm"
              aria-label="Pergunta sobre a questão"
              placeholder="Pergunte algo sobre a questão…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <Button disabled={busy || !input.trim() || !ai.canUse}>Enviar</Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
