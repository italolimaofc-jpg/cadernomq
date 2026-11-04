export type DraftType = "Fechadas" | "Certo ou Errado" | "V/F" | "Discursivas";
export type QuestionDraft = {
  statement: string;
  subject: string;
  options: { letter: string; text: string }[];
  answer: string;
  ano?: string | number | null;
  /** Defaults to "Fechadas". */
  tipo?: DraftType;
};

/** Returns an error message in Portuguese, or null when the question is valid. */
export function validateQuestion(d: QuestionDraft): string | null {
  if (!d.statement.trim()) return "Informe o enunciado.";
  if (!d.subject.trim()) return "Informe a disciplina/assunto.";
  if (d.ano !== undefined && d.ano !== null && String(d.ano).trim() !== "") {
    const n = Number(d.ano);
    if (!Number.isInteger(n) || n < 1900 || n > 2100) return "Ano inválido.";
  }
  const tipo = d.tipo ?? "Fechadas";
  if (tipo === "Discursivas") return null;
  const opts = d.options.filter((o) => o.text.trim());
  const ans = d.answer.trim().toUpperCase();
  if (tipo === "V/F") {
    if (opts.length < 4 || opts.length > 5) return "Questões V/F precisam de 4 ou 5 afirmações.";
    if (!new RegExp(`^[VF]{${opts.length}}$`).test(ans)) return "Marque V ou F em todas as afirmações.";
    return null;
  }
  if (opts.length < 2) return "Informe pelo menos 2 alternativas.";
  if (!ans) return "Informe o gabarito.";
  if (!opts.some((o) => o.letter.toUpperCase() === ans)) return "O gabarito precisa ser uma das alternativas preenchidas.";
  return null;
}
