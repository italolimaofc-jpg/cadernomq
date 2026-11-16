import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { deepenChat } from "@/lib/deepen.functions";
import type { Question } from "@/lib/store";
import { RichMessage } from "@/components/RichMessage";

type Prov = "caderno" | "gemini" | "openai" | "claude" | "groq" | "openrouter";
const PROVS: { id: Prov; label: string; ph?: string }[] = [
  { id: "caderno", label: "IA do Caderno" },
  { id: "gemini", label: "Google Gemini", ph: "gemini-2.5-flash" },
  { id: "openai", label: "ChatGPT (OpenAI)", ph: "gpt-4o-mini" },
  { id: "claude", label: "Claude (Anthropic)", ph: "claude-sonnet-4-5" },
  { id: "groq", label: "Groq", ph: "llama-3.3-70b-versatile" },
  { id: "openrouter", label: "OpenRouter", ph: "deepseek/deepseek-chat" },
];
type Msg = { role: "user" | "assistant"; content: string };

export function buildPrompt(q: Question) {
  const opts = (q.options ?? []).map((o) => `${o.letter}) ${o.text}`).join("\n");
  return `Aprofunde esta questão de ${q.area}${q.subject ? ` — ${q.subject}` : ""}.\n\nEnunciado:\n${q.statement}\n\n${opts ? `Alternativas:\n${opts}\n\n` : ""}Gabarito: ${q.answer || "não informado"}${q.explanation ? `\nComentário: ${q.explanation}` : ""}\n\nExplique: 1) o conceito central; 2) por que o gabarito está correto; 3) por que cada alternativa errada está incorreta; 4) armadilhas de prova e uma dica de memorização.`;
}

export function DeepenSheet({ q, open, onOpenChange }: { q: Question; open: boolean; onOpenChange: (o: boolean) => void }) {
  const run = useServerFn(deepenChat);
  const [prov, setProv] = useState<Prov>("caderno");
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lastAi = useRef<HTMLDivElement>(null);
  const prompt = buildPrompt(q);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("deepen-cfg") || "{}");
      if (s.prov) setProv(s.prov);
      setKeys(s.keys || {});
      setModels(s.models || {});
    } catch { /* ignore */ }
  }, []);
  const save = (p: Prov, k: Record<string, string>, m: Record<string, string>) =>
    localStorage.setItem("deepen-cfg", JSON.stringify({ prov: p, keys: k, models: m }));
  useEffect(() => {
    const last = msgs[msgs.length - 1];
    if (busy) { end.current?.scrollIntoView({ behavior: "smooth" }); return; }
    if (last?.role === "assistant") lastAi.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [msgs, busy]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (prov !== "caderno" && !keys[prov]) { setErr("Informe sua chave de API para este provedor."); return; }
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next); setInput(""); setErr(""); setBusy(true);
    try {
      const r = await run({ data: { provider: prov, key: keys[prov], model: models[prov] || undefined, messages: next } });
      setMsgs([...next, { role: "assistant", content: r.text || "(sem resposta)" }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Falha ao consultar a IA.");
      setMsgs(msgs);
    } finally { setBusy(false); }
  };

  const copy = async () => { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const enc = encodeURIComponent(prompt);
  const p = PROVS.find((x) => x.id === prov)!;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-3 overflow-hidden sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>✨ Aprofundar</SheetTitle>
          <p className="text-xs text-muted-foreground">{[q.area, q.subject].filter(Boolean).join(" · ")}</p>
        </SheetHeader>

        <div className="flex flex-wrap gap-2">
          <a className="chip" target="_blank" rel="noreferrer" href={`https://chatgpt.com/?q=${enc}`}>ChatGPT ↗</a>
          <a className="chip" target="_blank" rel="noreferrer" href={`https://claude.ai/new?q=${enc}`}>Claude ↗</a>
          <a className="chip" target="_blank" rel="noreferrer" href="https://gemini.google.com/app" onClick={() => void copy()}>Gemini ↗</a>
          <button className="chip" onClick={() => void copy()}>{copied ? "Copiado!" : "Copiar prompt"}</button>
        </div>
        <p className="-mt-1 text-xs text-muted-foreground">No Gemini o prompt é copiado: cole na conversa.</p>

        <div className="space-y-2 rounded border border-border p-2">
          <select className="w-full rounded border border-border bg-background p-2 text-sm" value={prov}
            onChange={(e) => { const v = e.target.value as Prov; setProv(v); save(v, keys, models); }}>
            {PROVS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          {prov !== "caderno" && (
            <div className="grid grid-cols-2 gap-2">
              <input type="password" className="rounded border border-border bg-background p-2 text-sm" placeholder="Sua chave de API"
                value={keys[prov] ?? ""} onChange={(e) => { const k = { ...keys, [prov]: e.target.value }; setKeys(k); save(prov, k, models); }} />
              <input className="rounded border border-border bg-background p-2 text-sm" placeholder={`Modelo (${p.ph})`}
                value={models[prov] ?? ""} onChange={(e) => { const m = { ...models, [prov]: e.target.value }; setModels(m); save(prov, keys, m); }} />
              <p className="col-span-2 text-xs text-muted-foreground">A chave fica salva só neste aparelho.</p>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {msgs.length === 0 && !busy && (
            <button className="btn-primary w-full" onClick={() => void send(prompt)}>Explicar esta questão</button>
          )}
          {msgs.map((m, i) => (i === 0 && m.role === "user" ? null : (
            m.role === "user"
              ? <div key={i} className="ml-8 whitespace-pre-wrap rounded bg-primary/15 p-3 text-sm">{m.content}</div>
              : <div key={i} ref={i === msgs.length - 1 ? lastAi : undefined} className="rounded bg-muted/40 p-3 text-sm"><RichMessage text={m.content} /></div>
          )))}
          {busy && <p className="text-sm text-muted-foreground">Pensando…</p>}
          {err && <p className="text-sm text-destructive">{err}</p>}
          <div ref={end} />
        </div>

        {msgs.length > 0 && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <input className="flex-1 rounded border border-border bg-background p-2 text-sm" placeholder="Pergunte algo sobre a questão…"
              value={input} onChange={(e) => setInput(e.target.value)} />
            <button className="btn-primary" disabled={busy || !input.trim()}>Enviar</button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
