import JSZip, { type JSZipObject } from "jszip";
import { parseDeckData, type ParsedDeck } from "./flashcard-json";
import { MAX_FLASHCARD_IMAGE_BYTES, isFlashcardImage } from "./flashcard-image";

const MiB = 1024 * 1024;
export const FLASHCARD_ZIP_LIMIT_MB = 20;
const LIMIT_BYTES = FLASHCARD_ZIP_LIMIT_MB * MiB;
const MAX_ENTRIES = 300;
const MAX_CARDS = 150;

export const FLASHCARD_ZIP_TEMPLATE = {
  deck: "Baralho de exemplo",
  cards: [
    {
      front: "Qual figura está na imagem?",
      back: "Um círculo.",
      complemento: "Todos os pontos da circunferência ficam à mesma distância do centro.",
      image: "imagens/circulo.png",
      image_side: "front",
    },
    { front: "Como é um círculo?", back: "", image: "imagens/circulo.png", image_side: "back" },
    {
      front: "",
      back: "",
      front_images: ["imagens/circulo.png"],
      back_images: ["imagens/circulo.png"],
    },
  ],
};

type ArchiveFile = Pick<File, "name" | "size" | "arrayBuffer">;
type ByteStream = {
  on(event: "data", listener: (chunk: Uint8Array) => void): ByteStream;
  on(event: "error", listener: (error: unknown) => void): ByteStream;
  on(event: "end", listener: () => void): ByteStream;
  pause(): ByteStream;
  resume(): ByteStream;
};

function safePath(value: string) {
  const path = value.normalize("NFC");
  return path &&
    !/[\\:]/.test(path) &&
    !Array.from(path).some((ch) => ch.charCodeAt(0) < 32) &&
    !path.split("/").some((part) => !part || part === "." || part === "..")
    ? path
    : null;
}

function readBounded(entry: JSZipObject, max: number, budget: { bytes: number }) {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const stream = (
      entry as JSZipObject & { internalStream(kind: "uint8array"): ByteStream }
    ).internalStream("uint8array");
    const chunks: Uint8Array[] = [];
    let size = 0;
    let stopped = false;
    stream
      .on("data", (chunk) => {
        if (stopped) return;
        size += chunk.length;
        budget.bytes -= chunk.length;
        if (size > max || budget.bytes < 0) {
          stopped = true;
          stream.pause();
          reject(Error("Os arquivos descompactados excedem o limite do importador."));
        } else chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", () => {
        if (stopped) return;
        const out = new Uint8Array(size);
        let at = 0;
        for (const chunk of chunks) {
          out.set(chunk, at);
          at += chunk.length;
        }
        resolve(out);
      })
      .resume();
  });
}

function imageMime(path: string, bytes: Uint8Array) {
  const ext = path.split(".").pop()?.toLowerCase();
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (ext === "png" && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b))
    return "image/png";
  if ((ext === "jpg" || ext === "jpeg") && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if (ext === "webp" && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  throw Error("Formato ou conteúdo de imagem inválido: " + path);
}
function dataUrl(bytes: Uint8Array, mime: string) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "data:" + mime + ";base64," + btoa(raw);
}
export async function validateDecode(source: string, path: string) {
  if (typeof Image === "undefined") return;
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    throw Error("Não foi possível abrir a imagem: " + path);
  }
  if (
    !image.naturalWidth ||
    !image.naturalHeight ||
    image.naturalWidth * image.naturalHeight > 25_000_000
  ) {
    throw Error("Imagem sem dimensões válidas ou grande demais em pixels: " + path);
  }
}

export async function parseFlashcardZip(file: ArchiveFile): Promise<ParsedDeck> {
  if (!/\.zip$/i.test(file.name) || file.size > LIMIT_BYTES)
    throw Error("Escolha um ZIP de até " + FLASHCARD_ZIP_LIMIT_MB + " MB.");
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw Error("Não foi possível abrir o ZIP. Use um arquivo íntegro e sem senha.");
  }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ENTRIES) throw Error("O ZIP contém arquivos demais.");
  const files = new Map<string, JSZipObject>();
  for (const entry of entries) {
    if (entry.dir) continue;
    const original =
      (entry as JSZipObject & { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
    const key = safePath(original);
    if (!key || files.has(key)) throw Error("O ZIP contém caminhos inválidos ou repetidos.");
    files.set(key, entry);
  }
  const manifests = [...files.keys()].filter((path) => /(?:^|\/)flashcards\.json$/i.test(path));
  if (manifests.length !== 1) throw Error("Inclua exatamente um arquivo flashcards.json.");
  const manifest = manifests[0]!;
  const root = manifest.slice(0, manifest.lastIndexOf("/") + 1);
  const budget = { bytes: LIMIT_BYTES };
  const text = new TextDecoder().decode(await readBounded(files.get(manifest)!, MiB, budget));
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("O flashcards.json dentro do ZIP é inválido.");
  }
  const obj = data as {
    cards?: unknown;
    deck?: unknown;
    name?: unknown;
    imageSource?: unknown;
    images?: unknown;
  } | null;
  if (obj?.imageSource !== undefined || obj?.images !== undefined)
    throw Error("Este ZIP aceita apenas cartões de frente e verso, sem setas ou máscaras.");
  const list = Array.isArray(data) ? data : obj?.cards;
  if (!Array.isArray(list) || !list.length || list.length > MAX_CARDS)
    throw Error("Inclua de 1 a " + MAX_CARDS + " cartões no flashcards.json.");
  const byPath = new Map<string, { url: string; size: number }>();
  const drafts: unknown[] = [];
  let sentBytes = 0,
    references = 0;
  for (const [index, raw] of list.entries()) {
    const c = raw as {
      front_images?: unknown;
      back_images?: unknown;
      image?: unknown;
      image_side?: unknown;
      annotation?: unknown;
    } | null;
    if (c?.annotation !== undefined)
      throw Error(`Cartão ${index + 1}: o ZIP não aceita setas ou máscaras.`);
    try {
      const resolve = async (value: unknown) => {
        if (++references > 300) throw Error("Limite de 300 referências");
        const path = typeof value === "string" ? safePath(value) : null;
        if (!path) throw Error("informe um caminho de imagem dentro do ZIP, sem URLs");
        const entry = files.get(root + path);
        if (!entry) throw Error("imagem não encontrada: " + path);
        let media = byPath.get(path);
        if (!media) {
          const bytes = await readBounded(entry, MAX_FLASHCARD_IMAGE_BYTES, budget);
          const url = dataUrl(bytes, imageMime(path, bytes));
          if (!isFlashcardImage(url)) throw Error("Imagem inválida: " + path);
          await validateDecode(url, path);
          media = { url, size: bytes.length };
          byPath.set(path, media);
        }
        sentBytes += media.size;
        if (sentBytes > LIMIT_BYTES)
          throw Error("as imagens dos cartões passam de 20 MB no total; divida o baralho");
        return media.url;
      };
      const result = { ...c };
      if (c?.image != null && c.image !== "") {
        if (c.image_side !== "front" && c.image_side !== "back")
          throw Error("use image_side: front ou back");
        result.image = await resolve(c.image);
      }
      for (const field of ["front_images", "back_images"] as const) {
        const list = c?.[field];
        if (list === undefined) continue;
        if (!Array.isArray(list) || list.length > 12) throw Error("até 12 imagens por lado");
        const urls: string[] = [];
        for (const value of list) urls.push(await resolve(value));
        result[field] = urls;
      }
      drafts.push(result);
    } catch (error) {
      throw Error(
        `Cartão ${index + 1}: ${error instanceof Error ? error.message : "imagem inválida"}.`,
      );
    }
  }
  return parseDeckData({ deck: obj?.deck ?? obj?.name, cards: drafts });
}

import { buildDeckJson, type CardDraft } from "./flashcard-json";
import { pictures } from "./card-media";
export async function makeZip(deck: string, cards: (CardDraft & { image_annotation?: unknown })[]) {
  if (cards.some((c) => c.image_annotation || c.annotation))
    throw Error("Use JSON para exportar máscaras e setas.");
  if (!cards.length || cards.length > MAX_CARDS) throw Error("Exporte até 150 cartões por ZIP.");
  const zip = new JSZip();
  const paths = new Map<string, string>();
  function path(src: string) {
    const existing = paths.get(src);
    if (existing) return existing;
    const ext = /^data:image\/(jpeg|png|webp);base64,/.exec(src)?.[1];
    if (!ext) throw Error("Imagem externa indisponível para o ZIP.");
    const file = "imagens/" + (paths.size + 1) + "." + ext;
    paths.set(src, file);
    zip.file(file, src.split(",")[1]!, { base64: true, createFolders: false });
    return file;
  }
  const manifest = buildDeckJson(
    deck,
    cards.map((c) => ({
      ...c,
      image: null,
      front_images: pictures(c, "front").map(path),
      back_images: pictures(c, "back").map(path),
    })),
  );
  zip.file("flashcards.json", JSON.stringify(manifest));
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  await parseFlashcardZip({
    name: "deck.zip",
    size: buffer.byteLength,
    arrayBuffer: async () => buffer,
  });
  return buffer;
}

export async function downloadZip(deck: string, cards: Parameters<typeof makeZip>[1]) {
  const buffer = await makeZip(deck, cards);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buffer], { type: "application/zip" }));
  a.download = "flashcards.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
