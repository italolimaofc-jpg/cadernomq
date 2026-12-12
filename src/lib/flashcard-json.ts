/** JSON import/export for flashcard decks. */
import { imageAnnotation, isFlashcardImage, type ImageAnnotation } from "./flashcard-image";

export type CardDraft = {
  front: string;
  back: string;
  area: string;
  subject: string;
  tags: string[];
  difficulty: string | null;
  image?: string | null;
  image_side?: "front" | "back";
  annotation?: ImageAnnotation | undefined;
};

export type ParsedDeck = { deck: string; cards: CardDraft[]; duplicates: number; imageSource?: string };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const DIFF_MAP: Record<string, string> = { easy: "Fácil", facil: "Fácil", fácil: "Fácil", medium: "Média", media: "Média", média: "Média", hard: "Difícil", dificil: "Difícil", difícil: "Difícil" };

/** Accepts { deck, cards: [...] }, { cards: [...] } or a plain array of cards. */
export function parseDeckJson(raw: string): ParsedDeck {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error("Arquivo JSON inválido."); }
  const obj = data as { deck?: unknown; name?: unknown; cards?: unknown; imageSource?: unknown };
  const list = Array.isArray(data) ? data : obj?.cards;
  if (!Array.isArray(list)) throw new Error('O JSON deve ser uma lista de cartões ou { "deck": "...", "cards": [...] }.');
  if (!list.length) throw new Error("Nenhum cartão no arquivo.");
  const source = obj?.imageSource;
  if (source !== undefined && (typeof source !== "string" || !isFlashcardImage(source))) {
    throw new Error("A imagem do baralho deve ser PNG, JPEG ou WebP de até 10 MB.");
  }
  const seen = new Set<string>();
  let duplicates = 0;
  const cards: CardDraft[] = list.map((c: any, i) => {
    const front = str(c?.front ?? c?.frente ?? c?.pergunta ?? c?.question);
    const back = str(c?.back ?? c?.verso ?? c?.resposta ?? c?.answer);
    if (!front || !back) throw new Error(`Cartão ${i + 1}: precisa de frente e verso.`);
    const key = norm(front);
    if (!source && seen.has(key)) { duplicates++; return null; }
    seen.add(key);
    const diff = str(c?.difficulty ?? c?.dificuldade).toLowerCase();
    const area = str(c?.area ?? c?.área ?? c?.disciplina ?? c?.subject) || "Geral";
    const subject = str(c?.topic ?? c?.assunto ?? c?.topico ?? c?.tópico) || area;
    const tags = (Array.isArray(c?.tags ?? c?.etiquetas) ? (c.tags ?? c.etiquetas) : []).map(str).filter(Boolean);
    const draft: CardDraft = { front, back, area, subject, tags, difficulty: DIFF_MAP[diff] ?? null };
    if (source) {
      const annotation = imageAnnotation.safeParse(c?.annotation);
      if (!annotation.success) throw new Error(`Cartão ${i + 1}: coordenadas da seta ou da máscara inválidas.`);
      draft.annotation = annotation.data;
    } else if (c?.annotation !== undefined) {
      throw new Error("O arquivo tem setas sem a imagem do baralho.");
    } else if (typeof c?.image === "string") {
      if (!isFlashcardImage(c.image)) throw new Error(`Cartão ${i + 1}: imagem inválida.`);
      draft.image = c.image;
      draft.image_side = c.image_side === "front" ? "front" : "back";
    }
    return draft;
  }).filter((c): c is CardDraft => !!c);
  if (!cards.length) throw new Error("Todos os cartões estavam duplicados.");
  return { deck: str(obj?.deck ?? obj?.name) || "Baralho importado", cards, duplicates, ...(source ? { imageSource: source } : {}) };
}

export const FLASHCARD_JSON_TEMPLATE = {
  deck: "Fisiologia Cardiovascular",
  cards: [
    { front: "Qual a função do nó sinoatrial?", back: "Atuar como marca-passo fisiológico do coração.", subject: "Fisiologia", topic: "Sistema cardiovascular", difficulty: "medium", tags: ["cardiologia"] },
  ],
};

export function buildDeckJson(deckName: string, cards: CardDraft[], imageSource?: string | null) {
  return {
    deck: deckName,
    ...(imageSource ? { imageSource } : {}),
    cards: cards.map((c) => ({
      front: c.front, back: c.back, subject: c.area, topic: c.subject, difficulty: c.difficulty, tags: c.tags,
      ...(imageSource ? { annotation: imageAnnotation.parse(c.annotation) } :
        c.image && isFlashcardImage(c.image) ? { image: c.image, image_side: c.image_side ?? "back" } : {}),
    })),
  };
}

export function downloadDeckJson(deckName: string, cards: CardDraft[], imageSource?: string | null) {
  downloadDeckPayload(buildDeckJson(deckName, cards, imageSource));
}

export function downloadDeckPayload(payload: { deck: string; cards: unknown[] }) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${payload.deck.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "baralho"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
