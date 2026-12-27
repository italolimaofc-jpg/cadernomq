import { parseExamTaxonomy, type ExamTaxonomy } from "./exam-taxonomy";
import type { NewQuestion as ExtractedQuestion } from "@/lib/extract.functions";

import { parsePublicImportTags } from "./public-tags";

const LETTERS = "ABCDEFGHIJ";
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** PDF extraction can leave U+0000 in JSON strings; PostgreSQL cannot store it. */
function parseImportJson(raw: string): unknown {
  return JSON.parse(raw, (_key, value: unknown) =>
    typeof value === "string" ? value.replaceAll("\u0000", "") : value);
}

export const TF_OPTIONS = [{ letter: "C", text: "Certo" }, { letter: "E", text: "Errado" }];

/** Accepts an array of questions or { questions: [...] }. Options may be strings or { letter, text }. */
export function parseQuestionsJson(raw: string, { publicTags = false } = {}): ExtractedQuestion[] {
  let data: unknown;
  try { data = parseImportJson(raw); } catch { throw new Error("Arquivo JSON inválido."); }
  const list = Array.isArray(data) ? data : (data as { questions?: unknown })?.questions;
  if (!Array.isArray(list)) throw new Error('O JSON deve ser uma lista de questões ou { "questions": [...] }.');
  const out: ExtractedQuestion[] = [];
  list.forEach((q: any, i) => {
    const statement = str(q?.statement ?? q?.enunciado);
    const rawOpts: unknown[] = Array.isArray(q?.options ?? q?.alternativas) ? (q.options ?? q.alternativas) : [];
    const rawAns = q?.answer ?? q?.resposta;
    const type = str(q?.type ?? q?.tipo).toLowerCase().replace(/[^a-z]/g, "");
    const isTF = ["vf", "tf", "ce", "certoerrado", "certoouerrado", "verdadeiroefalso", "verdadeirooufalso", "truefalse"].includes(type) || (!rawOpts.length && (typeof rawAns === "boolean" || /^(v|f|c|e|certo|errado|verdadeiro|falso|true|false)$/i.test(str(rawAns))));
    const rawTags = publicTags && q?.tags === null ? null : q?.tags ?? q?.etiquetas;
    const tags = publicTags
      ? parsePublicImportTags(rawTags, i + 1)
      : (Array.isArray(rawTags) ? rawTags : []).map(str).filter(Boolean);
    let answer: string | null;
    let options: { letter: string; text: string }[];
    const items: unknown[] = Array.isArray(q?.afirmacoes ?? q?.afirmações ?? q?.statements) ? (q.afirmacoes ?? q.afirmações ?? q.statements) : [];
    const seq = str(rawAns).toUpperCase().replace(/[^VF]/g, "");
    const rawImgs = q?.images ?? q?.imagens ?? q?.image ?? q?.imagem;
    const images = (Array.isArray(rawImgs) ? rawImgs : rawImgs ? [rawImgs] : []).map(str).filter((u: string) => /^(https?:|data:image\/)/.test(u));
    const isDisc = ["discursiva", "discursive", "essay", "aberta"].includes(type);
    if (isDisc) {
      if (!statement) throw new Error(`Questão ${i + 1}: precisa de enunciado.`);
      out.push({ images, tags, area: str(q?.area ?? q?.área) || "Geral", subject: str(q?.subject ?? q?.assunto) || str(q?.area ?? q?.área) || "Geral", statement, options: [], answer: null, explanation: str(q?.resposta_modelo ?? q?.model_answer ?? q?.explicacao ?? q?.explanation) || null });
      return;
    }
    if (items.length || (["vf", "verdadeirooufalso", "verdadeiroefalso"].includes(type) && rawOpts.length >= 4 && seq.length === rawOpts.length)) {
      const texts = (items.length ? items : rawOpts).map((o: any) => (typeof o === "string" ? o.trim() : str(o?.text ?? o?.texto)));
      if (texts.length < 4 || texts.length > 5) throw new Error(`Questão ${i + 1}: V/F precisa de 4 ou 5 afirmações.`);
      if (seq.length !== texts.length) throw new Error(`Questão ${i + 1}: a resposta V/F deve ter ${texts.length} letras (ex.: "VFVF").`);
      options = texts.map((t, j) => ({ letter: String(j + 1), text: t }));
      answer = seq;
    } else if (isTF) {
      options = TF_OPTIONS;
      const a = typeof rawAns === "boolean" ? rawAns : str(rawAns).toLowerCase();
      answer = a === true || ["c", "certo", "v", "verdadeiro", "true"].includes(a as string) ? "C" : a === false || ["e", "errado", "f", "falso", "false"].includes(a as string) ? "E" : null;
    } else {
      options = rawOpts
        .map((o: any, j) => (typeof o === "string" ? { letter: LETTERS[j]!, text: o.trim() } : { letter: str(o?.letter ?? o?.letra).toUpperCase() || LETTERS[j]!, text: str(o?.text ?? o?.texto) }))
        .filter((o) => o.text);
      answer = str(rawAns).toUpperCase() || null;
    }
    if (!statement || options.length < 2) throw new Error(`Questão ${i + 1}: precisa de enunciado e pelo menos 2 alternativas.`);
    if (answer && !/^\d/.test(options[0]!.letter) && !options.some((o) => o.letter === answer)) throw new Error(`Questão ${i + 1}: resposta "${answer}" não corresponde a nenhuma alternativa.`);
    const area = str(q?.area ?? q?.área) || "Geral";
    out.push({ images, tags, area, subject: str(q?.subject ?? q?.assunto) || area, statement, options, answer, explanation: str(q?.explanation ?? q?.explicacao ?? q?.explicação) || null });
  });
  if (!out.length) throw new Error("Nenhuma questão no arquivo.");
  return out;
}

/** Instituição/ano for each question, aligned by index with parseQuestionsJson. */
export function parseQuestionsMeta(raw: string, publicTaxonomy = false): ({ instituicao: string | null; ano: number | null } & ExamTaxonomy)[] {
  const data = parseImportJson(raw) as { questions?: unknown } | null;
  const list = Array.isArray(data) ? data : Array.isArray(data?.questions) ? data.questions : [];
  return list.map((q) => {
    const inst = str(q?.instituicao ?? q?.instituição ?? q?.banca ?? q?.institution);
    const ano = parseInt(str(q?.ano ?? q?.year), 10);
    return { instituicao: inst || null, ano: Number.isFinite(ano) ? ano : null, ...(publicTaxonomy ? parseExamTaxonomy(q, inst || null) : {}) };
  });
}

export const JSON_TEMPLATE = [
  { tipo: "fechada", instituicao: "USP", ano: 2024, area: "Cardiologia", assunto: "Hipertensão arterial", tags: ["Hipertensão resistente"], enunciado: "Qual…?", alternativas: ["…", "…", "…", "…"], resposta: "B", explicacao: "…" },
  { tipo: "certo_errado", instituicao: "Cebraspe", ano: 2024, area: "Clínica Médica", assunto: "Diabetes", enunciado: "A afirmação…", resposta: "C", explicacao: "…" },
  { tipo: "verdadeiro_falso", instituicao: "ENARE", ano: 2024, area: "Pediatria", assunto: "Aleitamento", enunciado: "Julgue:", afirmacoes: ["…", "…", "…", "…"], resposta: "VFVF", explicacao: "…" },
  { tipo: "discursiva", imagens: [], instituicao: "UNICAMP", ano: 2024, area: "Cirurgia Geral", assunto: "Apendicite", enunciado: "Explique…", resposta_modelo: "…" },
];
