/** JSON import/export for flashcard decks. */
import { joinFlashcardBack, splitFlashcardBack } from "./flashcard-back";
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

export type ImageDraft = { source: string; cards: CardDraft[] };
export type ParsedDeck = { deck: string; cards: CardDraft[]; images: ImageDraft[]; duplicates: number };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const DIFF_MAP: Record<string, string> = { easy: "Fácil", facil: "Fácil", fácil: "Fácil", medium: "Média", media: "Média", média: "Média", hard: "Difícil", dificil: "Difícil", difícil: "Difícil" };

/** Accepts { deck, cards: [...] }, { cards: [...] } or a plain array of cards. */
export function parseDeckJson(raw: string): ParsedDeck {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error("Arquivo JSON inválido."); }
  return parseDeckData(data);
}

export function parseDeckData(data: unknown): ParsedDeck {
  const obj = data as { deck?: unknown; name?: unknown; cards?: unknown; imageSource?: unknown; images?: unknown };
  const list = Array.isArray(data) ? data : obj?.cards ?? (Array.isArray(obj?.images) ? [] : undefined);
  if (!Array.isArray(list)) throw new Error('O JSON deve ser uma lista de cartões ou { "deck": "...", "cards": [...] }.');
  if (obj?.images !== undefined && (!Array.isArray(obj.images) || obj.imageSource !== undefined)) {
    throw new Error("Formato de imagens do baralho inválido.");
  }
  const deck = str(obj?.deck ?? obj?.name) || "Baralho importado";
  const imageEntries = obj?.imageSource !== undefined ? [{ source: obj.imageSource, cards: list }] :
    Array.isArray(obj?.images) ? obj.images : [];
  const images = imageEntries.map((entry) => {
    const source = entry?.source;
    if (typeof source !== "string" || !isFlashcardImage(source)) {
      throw new Error("A imagem do baralho deve ser PNG, JPEG ou WebP de até 10 MB.");
    }
    if (!Array.isArray(entry.cards) || !entry.cards.length) throw new Error("Cada imagem precisa ter pelo menos um cartão.");
    return { source, cards: parseCards(entry.cards, true).cards };
  });
  const { cards, duplicates } = parseCards(obj?.imageSource !== undefined ? [] : list, false);
  if (!cards.length && !images.length) throw new Error("Nenhum cartão no arquivo.");
  return { deck, cards, images, duplicates };
}

function parseCards(list: unknown[], annotated: boolean) {
  const seen = new Set<string>();
  let duplicates = 0;
  const cards: CardDraft[] = list.map((c: any, i) => {
    const front = str(c?.front ?? c?.frente ?? c?.pergunta ?? c?.question);
    const rawBack = str(c?.back ?? c?.verso ?? c?.resposta ?? c?.answer);
    const extra = !annotated ? str(c?.complemento ?? c?.complement) : "";
    if (extra && !rawBack) throw new Error(`Cartão ${i + 1}: informe uma resposta curta para usar o complemento.`);
    const parts = splitFlashcardBack(rawBack);
    const back = extra ? joinFlashcardBack(parts.answer, [...new Set([parts.complement, extra].filter(Boolean))].join("\n\n")) : rawBack;
    const image = !annotated && typeof c?.image === "string" && isFlashcardImage(c.image) ? c.image : null;
    const side = c?.image_side === "front" ? "front" : "back";
    if ((!front && !(image && side === "front")) || (!back && !(image && side === "back"))) {
      throw new Error(`Cartão ${i + 1}: precisa de frente e verso. Use texto ou imagem em cada lado.`);
    }
    // Cards may share a prompt like “Qual é a lesão?” and have different images.
    const key = image ? JSON.stringify([norm(front), norm(back), side, image]) : norm(front);
    if (!annotated && seen.has(key)) { duplicates++; return null; }
    seen.add(key);
    const diff = str(c?.difficulty ?? c?.dificuldade).toLowerCase();
    const area = str(c?.area ?? c?.área ?? c?.disciplina ?? c?.subject) || "Geral";
    const subject = str(c?.topic ?? c?.assunto ?? c?.topico ?? c?.tópico) || area;
    const tags = (Array.isArray(c?.tags ?? c?.etiquetas) ? (c.tags ?? c.etiquetas) : []).map(str).filter(Boolean);
    const draft: CardDraft = { front, back, area, subject, tags, difficulty: DIFF_MAP[diff] ?? null };
    if (annotated) {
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
  return { cards, duplicates };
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

export function downloadDeckPayload(payload: unknown) {
  const file = payload as { deck?: unknown; cards?: unknown; images?: unknown } | null;
  if (!file || typeof file.deck !== "string" || !Array.isArray(file.cards) ||
      (!file.cards.length && !(Array.isArray(file.images) && file.images.length))) throw new Error("Baralho vazio ou indisponível.");
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${file.deck.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "baralho"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
