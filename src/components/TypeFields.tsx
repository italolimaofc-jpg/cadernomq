import { TF_OPTIONS } from "@/lib/json-import";
import type { DraftType } from "@/lib/validate";
import { cn } from "@/lib/utils";

const LETTERS = ["A", "B", "C", "D", "E"];
export const DRAFT_TYPES: DraftType[] = ["Fechadas", "Certo ou Errado", "V/F", "Discursivas"];
const LABEL: Record<DraftType, string> = {
  Fechadas: "Múltipla escolha",
  "Certo ou Errado": "Certo ou Errado",
  "V/F": "V/F (afirmações)",
  Discursivas: "Discursiva",
};

/** Default editable state when switching type. */
export function blankFor(t: DraftType): { texts: string[]; answer: string } {
  if (t === "V/F") return { texts: ["", "", "", ""], answer: "" };
  if (t === "Certo ou Errado") return { texts: [], answer: "" };
  if (t === "Discursivas") return { texts: [], answer: "" };
  return { texts: ["", "", "", ""], answer: "" };
}

/** Turns form state into stored options/answer. V/F stores numbered statements and a V/F sequence. */
export function buildOptions(t: DraftType, texts: string[], answer: string) {
  if (t === "Discursivas") return { options: [], answer: null };
  if (t === "Certo ou Errado") return { options: TF_OPTIONS, answer };
  if (t === "V/F") {
    const keep = texts.map((x, i) => ({ x: x.trim(), v: answer[i] ?? "" })).filter((o) => o.x);
    return {
      options: keep.map((o, i) => ({ letter: String(i + 1), text: o.x })),
      answer: keep.map((o) => o.v).join(""),
    };
  }
  return {
    options: texts.map((x, i) => ({ letter: LETTERS[i]!, text: x.trim() })).filter((o) => o.text),
    answer,
  };
}

export function TypeFields({
  tipo,
  onTipo,
  texts,
  onTexts,
  answer,
  onAnswer,
}: {
  tipo: DraftType;
  onTipo: (t: DraftType) => void;
  texts: string[];
  onTexts: (t: string[]) => void;
  answer: string;
  onAnswer: (a: string) => void;
}) {
  const label = "block text-sm text-muted-foreground";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de questão">
        {DRAFT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tipo === t}
            className={cn("chip min-h-11", tipo === t && "chip-active")}
            onClick={() => {
              if (tipo === t) return;
              const b = blankFor(t);
              onTipo(t);
              onTexts(b.texts);
              onAnswer("");
            }}
          >
            {LABEL[t]}
          </button>
        ))}
      </div>
      {tipo === "Certo ou Errado" && (
        <div className="space-y-2">
          <span className={label}>Resposta correta</span>
          <div className="flex gap-2">
            {TF_OPTIONS.map((o) => (
              <button
                key={o.letter}
                type="button"
                aria-pressed={answer === o.letter}
                onClick={() => onAnswer(o.letter)}
                className={cn("chip", answer === o.letter && "chip-active")}
              >
                {o.text}
              </button>
            ))}
          </div>
        </div>
      )}
      {tipo === "Fechadas" && (
        <div className="space-y-2">
          <span className={label}>Alternativas (marque a correta)</span>
          {texts.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onAnswer(LETTERS[i]!)}
                className={cn("chip", answer === LETTERS[i] && "chip-active")}
                aria-label={`Marcar ${LETTERS[i]} como correta`}
                aria-pressed={answer === LETTERS[i]}
              >
                {LETTERS[i]}
              </button>
              <input
                className="field min-w-0 flex-1"
                aria-label={`Alternativa ${LETTERS[i]}`}
                value={t}
                onChange={(e) => onTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
              />
            </div>
          ))}
          {texts.length < 5 && (
            <button
              type="button"
              className="quiet-action ps-0 underline underline-offset-4"
              onClick={() => onTexts([...texts, ""])}
            >
              + alternativa
            </button>
          )}
        </div>
      )}
      {tipo === "V/F" && (
        <div className="space-y-2">
          <span className={label}>Afirmações (4 ou 5) — marque V ou F em cada</span>
          {texts.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-5 font-semibold">{i + 1}</span>
              <input
                className="field min-w-0 flex-1"
                aria-label={`Afirmação ${i + 1}`}
                value={t}
                onChange={(e) => onTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {["V", "F"].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={cn("chip px-2", answer[i] === v && "chip-active")}
                  aria-label={`Afirmação ${i + 1}: ${v}`}
                  aria-pressed={answer[i] === v}
                  onClick={() => {
                    const a = texts.map((_, j) => answer[j] ?? " ");
                    a[i] = v;
                    onAnswer(a.join(""));
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          ))}
          {texts.length < 5 && (
            <button
              type="button"
              className="quiet-action ps-0 underline underline-offset-4"
              onClick={() => onTexts([...texts, ""])}
            >
              + afirmação
            </button>
          )}
        </div>
      )}
      {tipo === "Discursivas" && (
        <p className="text-sm text-muted-foreground">
          Escreva a resposta modelo no campo de explicação abaixo; ela aparece depois que o aluno
          responder.
        </p>
      )}
    </div>
  );
}
