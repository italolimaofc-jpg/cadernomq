import { useEffect, useRef, useState } from "react";
import { isCorrect, MAX_MS, type Attempt, type Question } from "@/lib/store";
import { cn } from "@/lib/utils";

export function QuestionCard({
  q,
  index,
  attempt,
  onAnswer,
  fresh,
  note,
  onNote,
  tags,
  onTags,
}: {
  q: Question;
  index: number;
  attempt?: Attempt | undefined;
  onAnswer: (letter: string, ms?: number) => void;
  fresh?: boolean;
  note?: string | undefined;
  onNote?: (t: string) => void;
  tags?: string[];
  onTags?: (t: string[]) => void;
}) {
  const [local, setLocal] = useState<string | null>(null);
  const selected = fresh ? local : (local ?? attempt?.selected ?? null);
  const done = selected !== null;
  // Timer starts when the card first scrolls into view.
  const ref = useRef<HTMLElement>(null);
  const seenAt = useRef<number | null>(null);
  useEffect(() => {
    if (done || !ref.current) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting && seenAt.current === null) seenAt.current = Date.now();
    }, { threshold: 0.3 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [done]);

  return (
    <article ref={ref} className="paper-card p-6 md:p-8">
      <header className="mb-4 flex items-center justify-between gap-3">
        <span className="font-display text-3xl text-primary">{String(index).padStart(2, "0")}</span>
        <span className="tag">{q.area}</span>
        {q.subject !== q.area && <span className="tag">{q.subject}</span>}
      </header>
      <p className="whitespace-pre-line text-[1.05rem] leading-relaxed">{q.statement}</p>
      <ul className="mt-5 space-y-2">
        {q.options.map((o) => {
          const right = isCorrect(q, o.letter);
          const picked = selected === o.letter;
          return (
            <li key={o.letter}>
              <button
                disabled={done}
                onClick={() => {
                  setLocal(o.letter);
                  const ms = seenAt.current ? Math.min(Date.now() - seenAt.current, MAX_MS) : undefined;
                  seenAt.current = null;
                  onAnswer(o.letter, ms);
                }}
                className={cn(
                  "option",
                  done && right && "option-right",
                  done && picked && !right && "option-wrong",
                )}
              >
                <span className="option-letter">{o.letter}</span>
                <span>{o.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {done && (
        <div className="mt-5 border-t border-border pt-4 text-sm">
          <p className={cn("font-semibold", isCorrect(q, selected) ? "text-success" : "text-destructive")}>
            {isCorrect(q, selected) ? "Você acertou!" : `Resposta correta: ${q.answer ?? "não informada"}`}
          </p>
          {q.explanation && <p className="mt-1 text-muted-foreground">{q.explanation}</p>}
          {fresh && (
            <button className="mt-3 text-primary underline underline-offset-4" onClick={() => setLocal(null)}>
              Tentar de novo
            </button>
          )}
        </div>
      )}
      {onTags && <TagEditor tags={tags ?? []} onTags={onTags} />}
      {onNote && <NoteBox note={note ?? ""} onNote={onNote} />}
    </article>
  );
}

export function SubjectFilter({
  subjects,
  value,
  onChange,
}: {
  subjects: string[];
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {["Todos", ...subjects].map((s) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          className={cn("chip", value === s && "chip-active")}
        >
          {s}
        </button>
      ))}
    </div>
  );
}

function NoteBox({ note, onNote }: { note: string; onNote: (t: string) => void }) {
  const [open, setOpen] = useState(!!note);
  const [text, setText] = useState(note);
  if (!open)
    return (
      <button className="mt-4 text-sm text-muted-foreground hover:text-primary" onClick={() => setOpen(true)}>
        + Adicionar comentário
      </button>
    );
  return (
    <div className="mt-5">
      <label className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Seu comentário</label>
      <textarea
        className="note-box"
        rows={3}
        value={text}
        placeholder="Anote dicas, pegadinhas, o raciocínio…"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onNote(text.trim())}
      />
    </div>
  );
}

function TagEditor({ tags, onTags }: { tags: string[]; onTags: (t: string[]) => void }) {
  const [v, setV] = useState("");
  const add = () => {
    const t = v.trim();
    if (t && !tags.includes(t)) onTags([...tags, t]);
    setV("");
  };
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      {tags.map((t) => (
        <span key={t} className="user-tag">
          #{t}
          <button aria-label={`Remover etiqueta ${t}`} onClick={() => onTags(tags.filter((x) => x !== t))}>×</button>
        </span>
      ))}
      <input
        className="tag-input"
        value={v}
        placeholder="+ etiqueta"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        onBlur={add}
      />
    </div>
  );
}
