export type QuestionDraft = {
  statement: string;
  subject: string;
  options: { letter: string; text: string }[];
  answer: string;
  ano?: string | number | null;
};

/** Returns an error message in Portuguese, or null when the question is valid. */
export function validateQuestion(d: QuestionDraft): string | null {
  if (!d.statement.trim()) return "Informe o enunciado.";
  if (!d.subject.trim()) return "Informe a disciplina/assunto.";
  const opts = d.options.filter((o) => o.text.trim());
  if (opts.length < 2) return "Informe pelo menos 2 alternativas.";
  const ans = d.answer.trim().toUpperCase();
  if (!ans) return "Informe o gabarito.";
  if (!opts.some((o) => o.letter.toUpperCase() === ans)) return "O gabarito precisa ser uma das alternativas preenchidas.";
  if (d.ano !== undefined && d.ano !== null && String(d.ano).trim() !== "") {
    const n = Number(d.ano);
    if (!Number.isInteger(n) || n < 1900 || n > 2100) return "Ano inválido.";
  }
  return null;
}
