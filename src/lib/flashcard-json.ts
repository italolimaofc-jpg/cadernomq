/** JSON import/export for flashcard decks. */

export type CardDraft = {
  front: string;
  back: string;
  area: string;
  subject: string;
  tags: string[];
  difficulty: string | null;
  image?: string | null;
  image_side?: "front" | "back";
};

export type ParsedDeck = { deck: string; cards: CardDraft[]; duplicates: number };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const DIFF_MAP: Record<string, string> = { easy: "Fácil", facil: "Fácil", fácil: "Fácil", medium: "Média", media: "Média", média: "Média", hard: "Difícil", dificil: "Difícil", difícil: "Difícil" };

/** Accepts { deck, cards: [...] }, { cards: [...] } or a plain array of cards. */
export function parseDeckJson(raw: string): ParsedDeck {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error("Arquivo JSON inválido."); }
  const obj = data as { deck?: unknown; name?: unknown; cards?: unknown };
  const list = Array.isArray(data) ? data : obj?.cards;
  if (!Array.isArray(list)) throw new Error('O JSON deve ser uma lista de cartões ou { "deck": "...", "cards": [...] }.');
  if (!list.length) throw new Error("Nenhum cartão no arquivo.");
  const seen = new Set<string>();
  let duplicates = 0;
  const cards: CardDraft[] = list.map((c: any, i) => {
    const front = str(c?.front ?? c?.frente ?? c?.pergunta ?? c?.question);
    const back = str(c?.back ?? c?.verso ?? c?.resposta ?? c?.answer);
    if (!front || !back) throw new Error(`Cartão ${i + 1}: precisa de frente e verso.`);
    const key = norm(front);
    if (seen.has(key)) { duplicates++; return null; }
    seen.add(key);
    const diff = str(c?.difficulty ?? c?.dificuldade).toLowerCase();
    const area = str(c?.area ?? c?.área ?? c?.disciplina ?? c?.subject) || "Geral";
    const subject = str(c?.topic ?? c?.assunto ?? c?.topico ?? c?.tópico) || area;
    const tags = (Array.isArray(c?.tags ?? c?.etiquetas) ? (c.tags ?? c.etiquetas) : []).map(str).filter(Boolean);
    return { front, back, area, subject, tags, difficulty: DIFF_MAP[diff] ?? null };
  }).filter((c): c is CardDraft => !!c);
  if (!cards.length) throw new Error("Todos os cartões estavam duplicados.");
  return { deck: str(obj?.deck ?? obj?.name) || "Baralho importado", cards, duplicates };
}

export const FLASHCARD_JSON_TEMPLATE = {
  deck: "Fisiologia Cardiovascular",
  cards: [
    { front: "Qual a função do nó sinoatrial?", back: "Atuar como marca-passo fisiológico do coração.", subject: "Fisiologia", topic: "Sistema cardiovascular", difficulty: "medium", tags: ["cardiologia"] },
  ],
};

export function downloadDeckJson(deckName: string, cards: CardDraft[]) {
  const payload = { deck: deckName, cards: cards.map((c) => ({ front: c.front, back: c.back, subject: c.area, topic: c.subject, difficulty: c.difficulty, tags: c.tags })) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${deckName.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "baralho"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
