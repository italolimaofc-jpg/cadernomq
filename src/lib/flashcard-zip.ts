import JSZip, { type JSZipObject } from "jszip";
import { parseDeckData, type ParsedDeck } from "./flashcard-json";
import { MAX_FLASHCARD_IMAGE_BYTES } from "./flashcard-image";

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
  return path && !/[\\:\x00-\x1f]/.test(path) && !path.split("/").some((part) => !part || part === "." || part === "..") ? path : null;
}

function readBounded(entry: JSZipObject, max: number, budget: { bytes: number }) {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const stream = (entry as JSZipObject & { internalStream(kind: "uint8array"): ByteStream }).internalStream("uint8array");
    const chunks: Uint8Array[] = [];
    let size = 0;
    let stopped = false;
    stream.on("data", (chunk) => {
      if (stopped) return;
      size += chunk.length;
      budget.bytes -= chunk.length;
      if (size > max || budget.bytes < 0) {
        stopped = true;
        stream.pause();
        reject(Error("Os arquivos descompactados excedem o limite do importador."));
      } else chunks.push(chunk);
    }).on("error", reject).on("end", () => {
      if (stopped) return;
      const out = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
      resolve(out);
    }).resume();
  });
}

function imageMime(path: string, bytes: Uint8Array) {
  const ext = path.split(".").pop()?.toLowerCase();
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (ext === "png" && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return "image/png";
  if ((ext === "jpg" || ext === "jpeg") && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (ext === "webp" && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  throw Error("Formato ou conteúdo de imagem inválido: " + path);
}
function dataUrl(bytes: Uint8Array, mime: string) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "data:" + mime + ";base64," + btoa(raw);
}
async function validateDecode(source: string, path: string) {
  if (typeof Image === "undefined") return;
  const image = new Image();
  image.src = source;
  try { await image.decode(); } catch { throw Error("Não foi possível abrir a imagem: " + path); }
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 25_000_000) {
    throw Error("Imagem sem dimensões válidas ou grande demais em pixels: " + path);
  }
}

export async function parseFlashcardZip(file: ArchiveFile): Promise<ParsedDeck> {
  if (!/\.zip$/i.test(file.name) || file.size > LIMIT_BYTES) throw Error("Escolha um ZIP de até " + FLASHCARD_ZIP_LIMIT_MB + " MB.");
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); }
  catch { throw Error("Não foi possível abrir o ZIP. Use um arquivo íntegro e sem senha."); }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ENTRIES) throw Error("O ZIP contém arquivos demais.");
  const files = new Map<string, JSZipObject>();
  for (const entry of entries) {
    if (entry.dir) continue;
    const original = (entry as JSZipObject & { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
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
  try { data = JSON.parse(text); } catch { throw Error("O flashcards.json dentro do ZIP é inválido."); }
  const obj = data as { cards?: unknown; deck?: unknown; name?: unknown; imageSource?: unknown; images?: unknown } | null;
  if (obj?.imageSource !== undefined || obj?.images !== undefined) throw Error("Este ZIP aceita apenas cartões de frente e verso, sem setas ou máscaras.");
  const list = Array.isArray(data) ? data : obj?.cards;
  if (!Array.isArray(list) || !list.length || list.length > MAX_CARDS) throw Error("Inclua de 1 a " + MAX_CARDS + " cartões no flashcards.json.");
  const byPath = new Map<string, { url: string; size: number }>();
  const drafts: unknown[] = [];
  let sentBytes = 0;
  for (const [index, raw] of list.entries()) {
    const c = raw as { image?: unknown; image_side?: unknown; annotation?: unknown } | null;
    if (c?.annotation !== undefined) throw Error(`Cartão ${index + 1}: o ZIP não aceita setas ou máscaras.`);
    if (c?.image == null || c.image === "") { drafts.push(raw); continue; }
    try {
      const path = typeof c.image === "string" ? safePath(c.image.trim()) : null;
      if (!path) throw Error("informe um caminho de imagem dentro do ZIP, sem URLs");
      if (c.image_side !== "front" && c.image_side !== "back") throw Error("use image_side: front ou back");
      const entry = files.get(root + path);
      if (!entry) throw Error("imagem não encontrada: " + path);
      let media = byPath.get(path);
      if (!media) {
        const bytes = await readBounded(entry, MAX_FLASHCARD_IMAGE_BYTES, budget);
        const url = dataUrl(bytes, imageMime(path, bytes));
        await validateDecode(url, path);
        media = { url, size: bytes.length };
        byPath.set(path, media);
      }
      sentBytes += media.size;
      if (sentBytes > LIMIT_BYTES) throw Error("as imagens dos cartões passam de 20 MB no total; divida o baralho");
      drafts.push({ ...c, image: media.url });
    } catch (error) {
      throw Error(`Cartão ${index + 1}: ${error instanceof Error ? error.message : "imagem inválida"}.`);
    }
  }
  return parseDeckData({ deck: obj?.deck ?? obj?.name, cards: drafts });
}
