import { visualPrompt } from "@/lib/visual-card";
import { useRef, useState } from "react";
import { DIFFICULTIES } from "@/lib/store";
import { joinFlashcardBack, splitFlashcardBack } from "@/lib/flashcard-back";
import type { CardDraft } from "@/lib/flashcard-json";
import { CardImageField } from "./CardImageField";

/** Editor for a single flashcard (front/back + metadata). Used for manual creation, editing and AI preview. */
export function FlashcardEditor({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial: CardDraft;
  onSave: (c: CardDraft) => void | Promise<void>;
  onCancel?: () => void;
  saving?: boolean;
}) {
  const [front, setFront] = useState(initial.front);
  const [back, setBack] = useState(() => splitFlashcardBack(initial.back).answer);
  const [complement, setComplement] = useState(() => splitFlashcardBack(initial.back).complement);
  const [area, setArea] = useState(initial.area);
  const [subject, setSubject] = useState(initial.subject);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const [difficulty, setDifficulty] = useState(initial.difficulty ?? "");
  const [image, setImage] = useState<string | null>(initial.image ?? null);
  const [side, setSide] = useState<"front" | "back">(initial.image_side ?? "back");

  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const busy = saving || submitting;

  const complete =
    !!(front.trim() || (image && side === "front")) &&
    !!(back.trim() || (!complement.trim() && image && side === "back"));

  async function save() {
    if (pending.current || saving || !complete) return;
    pending.current = true;
    setSubmitting(true);
    setSaveError(null);
    try {
      await onSave({
        front: front.trim(),
        back: back.trim() ? joinFlashcardBack(back, complement) : "",
        area: area.trim() || "Geral",
        subject: subject.trim() || area.trim() || "Geral",
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        difficulty: difficulty || null,
        image,
        image_side: side,
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Não foi possível salvar o cartão.");
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
          Frente (pergunta, termo ou conceito)
        </span>
        <textarea
          className="note-box"
          rows={3}
          value={front}
          onChange={(e) => setFront(e.target.value)}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
          Verso (resposta curta)
        </span>
        <textarea
          className="note-box"
          rows={2}
          value={back}
          onChange={(e) => setBack(e.target.value)}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
          Complemento (opcional)
        </span>
        <textarea
          className="note-box"
          rows={4}
          value={complement}
          onChange={(e) => setComplement(e.target.value)}
          placeholder="Explicação, informação completa ou referência"
        />
      </label>
      {!!complement.trim() && !back.trim() && (
        <p className="text-xs text-muted-foreground">
          Preencha a resposta curta para salvar com complemento.
        </p>
      )}
      {image && side === "back" && visualPrompt(front) && (
        <p role="status">
          A pergunta parece depender da imagem. Confira se ela deve aparecer na frente.
        </p>
      )}
      <CardImageField
        image={image}
        side={side}
        onChange={(i, sd) => {
          setImage(i);
          setSide(sd);
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
            Disciplina
          </span>
          <input
            className="tag-input w-full"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            placeholder="Ex.: Fisiologia"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
            Assunto
          </span>
          <input
            className="tag-input w-full"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Ex.: Sistema cardiovascular"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
            Etiquetas (separadas por vírgula)
          </span>
          <input
            className="tag-input w-full"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Ex.: cardiologia, revisão"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
            Dificuldade
          </span>
          <select
            className="tag-input w-full"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="">—</option>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      {saveError && (
        <p role="alert" className="text-sm text-destructive">
          {saveError}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={busy || !complete} onClick={save}>
          {busy ? "Salvando…" : "Salvar cartão"}
        </button>
        {onCancel && (
          <button type="button" className="chip" disabled={busy} onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
