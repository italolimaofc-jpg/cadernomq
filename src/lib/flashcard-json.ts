/** JSON import/export for flashcard decks. */
import { joinFlashcardBack, splitFlashcardBack } from "./flashcard-back";
import { imageAnnotation, isFlashcardImage, type ImageAnnotation } from "./flashcard-image";

import { pictures } from "./card-media";
export type CardDraft = {
  front_images?: string[];
  back_images?: string[];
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
export type ParsedDeck = {
  deck: string;
  cards: CardDraft[];
  images: ImageDraft[];
  duplicates: number;
};

const str = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const DIFF_MAP: Record<string, string> = {
  easy: "Fácil",
  facil: "Fácil",
  fácil: "Fácil",
  medium: "Média",
  media: "Média",
  média: "Média",
  hard: "Difícil",
  dificil: "Difícil",
  difícil: "Difícil",
};

/** Accepts { deck, cards: [...] }, { cards: [...] } or a plain array of cards. */
export function parseDeckJson(raw: string): ParsedDeck {
  if (raw.length > 32 * 1024 * 1024) throw Error("JSON acima de 32 MB.");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Arquivo JSON inválido.");
  }
  return parseDeckData(data);
}

export function parseDeckData(data: unknown): ParsedDeck {
  const obj = data as {
    deck?: unknown;
    name?: unknown;
    cards?: unknown;
    imageSource?: unknown;
    images?: unknown;
  };
  const list = Array.isArray(data)
    ? data
    : (obj?.cards ?? (Array.isArray(obj?.images) ? [] : undefined));
  if (!Array.isArray(list))
    throw new Error('O JSON deve ser uma lista de cartões ou { "deck": "...", "cards": [...] }.');
  if (obj?.images !== undefined && (!Array.isArray(obj.images) || obj.imageSource !== undefined)) {
    throw new Error("Formato de imagens do baralho inválido.");
  }
  const deck = str(obj?.deck ?? obj?.name) || "Baralho importado";
  const imageEntries =
    obj?.imageSource !== undefined
      ? [{ source: obj.imageSource, cards: list }]
      : Array.isArray(obj?.images)
        ? obj.images
        : [];
  const images = imageEntries.map((entry) => {
    const source = entry?.source;
    if (typeof source !== "string" || !isFlashcardImage(source)) {
      throw new Error("A imagem do baralho deve ser PNG, JPEG ou WebP de até 10 MB.");
    }
    if (!Array.isArray(entry.cards) || !entry.cards.length)
      throw new Error("Cada imagem precisa ter pelo menos um cartão.");
    return { source, cards: parseCards(entry.cards, true).cards };
  });
  const { cards, duplicates } = parseCards(obj?.imageSource !== undefined ? [] : list, false);
  if (!cards.length && !images.length) throw new Error("Nenhum cartão no arquivo.");
  return { deck, cards, images, duplicates };
}

function parseCards(list: unknown[], annotated: boolean) {
  const seen = new Set<string>();
  let duplicates = 0;
  let bytes = 0,
    count = 0;
  const cards: CardDraft[] = list
    .map((raw, i) => {
      type Input = Partial<CardDraft> &
        Partial<
          Record<
            | "frente"
            | "pergunta"
            | "question"
            | "verso"
            | "resposta"
            | "answer"
            | "complemento"
            | "complement"
            | "dificuldade"
            | "área"
            | "disciplina"
            | "topic"
            | "assunto"
            | "topico"
            | "tópico",
            unknown
          >
        > & { etiquetas?: unknown[] };
      const c = (raw ?? {}) as Input;
      const front = str(c?.front ?? c?.frente ?? c?.pergunta ?? c?.question);
      const rawBack = str(c?.back ?? c?.verso ?? c?.resposta ?? c?.answer);
      const extra = !annotated ? str(c?.complemento ?? c?.complement) : "";
      if (extra && !rawBack)
        throw new Error(`Cartão ${i + 1}: informe uma resposta curta para usar o complemento.`);
      const parts = splitFlashcardBack(rawBack);
      const back = extra
        ? joinFlashcardBack(
            parts.answer,
            [...new Set([parts.complement, extra].filter(Boolean))].join("\n\n"),
          )
        : rawBack;
      const fail = (message: string): never => {
        throw Error(`Cartão ${i + 1}: ${message}`);
      };
      for (const field of ["front_images", "back_images"] as const) {
        if (c?.[field] !== undefined && (!Array.isArray(c[field]) || c[field].length > 12))
          fail("use uma lista de até 12 imagens por lado.");
      }
      if (
        (annotated || c?.annotation !== undefined) &&
        (c?.image || c?.front_images?.length || c?.back_images?.length)
      )
        fail("não misture imagens comuns com máscaras ou setas.");
      if (
        c?.image &&
        (typeof c.image !== "string" ||
          (c.image_side !== undefined && !["front", "back"].includes(c.image_side)))
      )
        fail("imagem ou lado inválido.");
      if (c?.image && (c.front_images?.length || c.back_images?.length))
        fail("use image ou listas de imagens.");
      const a = pictures(c ?? {}, "front"),
        b = pictures(c ?? {}, "back");
      for (const src of [...a, ...b]) {
        if (typeof src !== "string" || !isFlashcardImage(src)) fail("imagem inválida.");
        bytes +=
          ((src.length - src.indexOf(",") - 1) * 3) / 4 -
          (src.endsWith("==") ? 2 : src.endsWith("=") ? 1 : 0);
        if (++count > 300 || bytes > 20 * 1024 * 1024) fail("limite de 300 imagens e 20 MB.");
      }
      if ((!front && !a.length) || (!back && !b.length))
        fail("precisa de frente e verso. Use texto ou imagem em cada lado.");
      const key = JSON.stringify([norm(front), norm(back), a, b]);
      if (!annotated && seen.has(key)) {
        duplicates++;
        return null;
      }
      seen.add(key);
      const diff = str(c?.difficulty ?? c?.dificuldade).toLowerCase();
      const area = str(c?.area ?? c?.área ?? c?.disciplina ?? c?.subject) || "Geral";
      const subject = str(c?.topic ?? c?.assunto ?? c?.topico ?? c?.tópico) || area;
      const tags = (Array.isArray(c?.tags ?? c?.etiquetas) ? (c.tags ?? c.etiquetas ?? []) : [])
        .map(str)
        .filter(Boolean);
      const draft: CardDraft = {
        front,
        back,
        area,
        subject,
        tags,
        difficulty: DIFF_MAP[diff] ?? null,
      };
      if (a.length && !c.image) draft.front_images = a;
      if (b.length && !c.image) draft.back_images = b;
      if (annotated) {
        const annotation = imageAnnotation.safeParse(c?.annotation);
        if (!annotation.success)
          throw new Error(`Cartão ${i + 1}: coordenadas da seta ou da máscara inválidas.`);
        draft.annotation = annotation.data;
      } else if (c?.annotation !== undefined) {
        throw new Error("O arquivo tem setas sem a imagem do baralho.");
      } else if (typeof c?.image === "string") {
        if (!isFlashcardImage(c.image)) throw new Error(`Cartão ${i + 1}: imagem inválida.`);
        draft.image = c.image;
        draft.image_side = c.image_side === "front" ? "front" : "back";
      }
      return draft;
    })
    .filter((c): c is CardDraft => !!c);
  return { cards, duplicates };
}

export const FLASHCARD_JSON_TEMPLATE = {
  deck: "Cartões de exemplo",
  cards: [
    {
      front: "Quais são as próximas duas etapas se acrescentarmos um círculo por vez?",
      back: "Dois círculos e depois três.",
      front_images: [
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeEAAADcCAIAAADIu46eAAAFCElEQVR4nO3UsQ0gRQAEwQ/jPWIhC/L3yQEPD4PX3k3ffkkVwEgj9Y+fP/8AoOnHfAEA/0WjAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6P5nr///OvXzJfD/6XRfMMvd1mv+TSNJu14msWab9Fool6os1LTp9HkvFxnpaZMowkZ1lmpadJoEuZdVmqaNJq9eY5lmiyNZmweYpmmTKOZmfdXqenTaDbm2ZVpPkGjGZgHV6b5Co3mbfPUyjQfotG8ah5ZmeZbNJr3zPMq03yORvOSeVhlmi/SaN4wT6pM81EazRvmPdVoPkqjedw8pjLNd2k0z5pnVKb5NI3mQfOAyjRfp9E8aF5PjebrNJqnzNMp01xAo3nKvJsazQU0mkfMoynT3EGjecS8mBrNHTSa8+a5lGmuodGcN2+lRnMNjeaweShlmptoNIfNK6nR3ESjOWxeSY3mJhrNSfNEFsxf4CYazUnzPhbMX+AmGs1J8z4WzF/gJhrNSfM+Fsxf4CYazTHzOHbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs0x8zJ2zL/gGhrNMfMydsy/4BoazTHzMnbMv+AaGs1J8zgWzF/gJhrNSfM+Fsxf4CYazUnzPhbMX+AmGs1J8z4WzF/gJhrNYfNECjQ30WgOm1dSo7mJRnPYvJIazU00mvPmoRRorqHRnDdvpUZzDY3mEfNcCjR30GgeMS+mRnMHjeYp82gKNBfQaJ4y76ZGcwGN5kHzdAo0X6fRPGheT43m6zSaZ80DKtB8mkbzuHlGBZrv0mjeMI+pQPNRGs0b5j3VaD5Ko3nJPKkCzRdpNO+Zh1Wg+RyN5lXzvAo036LRvG0eWYHmQzSagXlqBZqv0Gg25sEVaD5Bo5mZZ1eg6dNoxub9VWfKNJq9eYgFmiyNJmGeY4GmSaMJmXdZnanRaHLUGf6l0USpM2g0derMb06j+QZp5vek0XyPLvP70GiALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaIAujQbo0miALo0G6NJogC6NBujSaICufwA3Mrmj+0/WAAAAAABJRU5ErkJggg==",
      ],
      back_images: [
        "data:image/png;base64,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",
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeEAAADcCAIAAADIu46eAAAG00lEQVR4nO3U0Y0dRRRFUcLgb9IiWWKDHwvLaIztoe2zq96SVgDdR3X3b7///gZA02/zLwDgazQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NBqgS6MBujQaoEujAbo0GqBLowG6NPpX+OvPPz5m/uVN9rTn69Don+XD79492NOe/EOjH/b403/xY7CnPV+cRj/mF7z+l7oEe9oTjX7GL37911+CPe3JPzT6fxm+/isvYb6kPe1Zo9EfNH/3l13CfD172rNJoz9i/twvO4P5bva0Z5ZG/7D5Q7/sDOaL2dOeZRr9A+bv+7JLmK9kT3v2afT3mj/ry85gvo897XkEjf4u8wd92RnMl7FnwXy3I2j0t82f8mVnMN/Enh3z9fo0+hvmj/iyM5ivYc+a+YZxGv1f5s/3sjOY72DPpvmSZRr9VfOHe9kZzBewZ9l8zyyNft/8yV52BvN/t2ff/OqbNPp98/d62Q3M/92effOrb9Lod8wf62VnMP9re55ifvtBGv1v82d62RnM/9eeZ5kXoEajvzB/oJedwfxP7XmieQdSNPoL89d52Q3M/9SeJ5p3IEWjP5s/zcvOYP6P9jzXvAYdGv3Z/F1edgPzf7TnueY16NDoT+aP8rIzmP+dPU83b0KERn8yf5GX3cD87+x5unkTIjT67TUP4Keewfy/7HmHeRkKNPrNDdjTnk3zMhRo9OsewE86g/kf2fMm8z7MabQbsKc9u+Z9mNNoN2BPe3bN+zD36o2eP8ECe9qzbF6JLY3eP8E5e9qzbF6JLY3eP8E5e9qzbF6JLY3eP8E5e9qzbF6JrZdu9PzxddjTnmXzVgxpNI/dwPwvOuwZ3PNQGs1jNzD/iw57Bvc8lEbz2A3M/6LDnsE9D6XRPHYD87/osGdwz0NpNI/dwPwvOuwZ3PNQGs1jNzD/iw57Bvc8lEbz2A3M/6LDnsE9D6XRPHYD87/osGdwz0NpNI/dwPwvOuwZ3PNQGs1jNzD/iw57Bvc8lEbz2A3M/6LDnsE9D6XRPHYD87/osGdwz0NpNI/dwPwvOuwZ3PNQGs1jNzD/iw57Bvc8lEbz2A3M/6LDnsE9D6XRPHYD87/osGdwz0NpNI/dwPwvOuwZ3PNQGs1jNzD/iw57Bvc81Es32hk8fgDzfymwZ3bPE2n0/gnO2dOeZfNKbGn0/gnO2dOeZfNKbGn0/gnO2dOeZfNKbL16o52BPe1ZNu/DnEa7AXvas2vehzmNdgP2tGfXvA9zGv32ymdgT3uWzctQoNFvbsCe9myal6FAoz+ZP8fLDmD+d/Y83bwJERr9yfxFXnYD87+z5+nmTYjQ6M/mj/KyA5j/oz3PNa9Bh0Z/Nn+Xl93A/B/tea55DTo0+gvzp3nZAcz/1J4nmncgRaO/MH+dl93A/E/teaJ5B1I0+t/mD/SyA5j/rz3PMi9AjUa/Y/5MLzuA+V/b8xTz2w/S6PfNH+tlBzD/d3v2za++SaPfN3+vl93A/N/t2Te/+iaN/qr5k73sAOYL2LNsvmeWRv+X+cO97ADmO9izab5kmUZ/w/z5XnYA8zXsWTPfME6jv23+iC87gPkm9uyYr9en0d9l/pQvO4D5MvYsmO92BI3+XvMHfdkBzPexpz2PoNE/YP6sLzuA+Ur2tGefRv+w+fu+7PXPF7OnPcs0+iPmD/2yA5jvZk97Zmn0B82f+2UHMF/PnvZs0uj/Zf7uL3v98yXtac8ajX6A12/PMnseTaMf4/Xbs8yeh9Loh3n99iyz53E0+mfx9O1ZZs9TaPSv4N3bs8yeZRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3QpdEAXRoN0KXRAF0aDdCl0QBdGg3Q9TeC/kbVceKwqQAAAABJRU5ErkJggg==",
      ],
      complemento: "Cada etapa acrescenta um círculo.",
      area: "Matemática",
      topic: "Sequências",
      tags: ["Contagem"],
      difficulty: "easy",
    },
    {
      front: "Qual a função do nó sinoatrial?",
      back: "Atuar como marca-passo fisiológico do coração.",
      subject: "Fisiologia",
      topic: "Sistema cardiovascular",
      difficulty: "medium",
      tags: ["cardiologia"],
    },
  ],
};

export function buildDeckJson(deckName: string, cards: CardDraft[], imageSource?: string | null) {
  return {
    deck: deckName,
    ...(imageSource ? { imageSource } : {}),
    cards: cards.map((c) => ({
      front: c.front,
      back: c.back,
      subject: c.area,
      topic: c.subject,
      difficulty: c.difficulty,
      tags: c.tags,
      ...(imageSource
        ? { annotation: imageAnnotation.parse(c.annotation) }
        : c.front_images?.length || c.back_images?.length
          ? { front_images: c.front_images ?? [], back_images: c.back_images ?? [] }
          : c.image && isFlashcardImage(c.image)
            ? { image: c.image, image_side: c.image_side ?? "back" }
            : {}),
    })),
  };
}

export function downloadDeckPayload(payload: unknown) {
  const file = payload as { deck?: unknown; cards?: unknown; images?: unknown } | null;
  if (
    !file ||
    typeof file.deck !== "string" ||
    !Array.isArray(file.cards) ||
    (!file.cards.length && !(Array.isArray(file.images) && file.images.length))
  )
    throw new Error("Baralho vazio ou indisponível.");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${file.deck.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "baralho"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
