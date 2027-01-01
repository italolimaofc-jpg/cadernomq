/** Bounded, random-access ZIP reader. Never calls arrayBuffer() on the archive itself. */
const MiB = 1024 * 1024;
export const LARGE_ZIP_LIMIT_BYTES = 4096 * MiB;
const MAX_DIRECTORY_BYTES = 64 * MiB;
const MAX_ENTRIES = 200_000;
const CHUNK_BYTES = 64 * 1024;
const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;
type ArchiveFile = Pick<File, "name" | "size" | "slice">;
export type LargeZipEntry = {
  name: string;
  size: number;
  compressedSize: number;
  dir: boolean;
};
type Entry = LargeZipEntry & {
  offset: number;
  end: number;
  crc: number;
  method: number;
  flags: number;
  rawName: Uint8Array<ArrayBuffer>;
  zip64: boolean;
};
export type LargeZip = {
  fingerprint: string;
  entries: Map<string, LargeZipEntry>;
  read(name: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>>;
};

const invalid = (message: string) => Error("ZIP inválido: " + message);
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const u16 = (v: DataView, at: number) => v.getUint16(at, true);
const u32 = (v: DataView, at: number) => v.getUint32(at, true);
function u64(v: DataView, at: number) {
  if (at + 8 > v.byteLength) throw invalid("campo ZIP64 truncado.");
  const n = v.getBigUint64(at, true);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid("valor ZIP64 muito grande.");
  return Number(n);
}
function checkedRange(begin: number, size: number, end: number) {
  if (
    !Number.isSafeInteger(begin) ||
    !Number.isSafeInteger(size) ||
    begin < 0 ||
    size < 0 ||
    begin > end ||
    size > end - begin
  )
    throw invalid("intervalo fora do arquivo.");
}
async function slice(file: ArchiveFile, begin: number, size: number, end = file.size) {
  checkedRange(begin, size, end);
  const bytes = new Uint8Array(await file.slice(begin, begin + size).arrayBuffer());
  if (bytes.length !== size) throw invalid("arquivo truncado.");
  return bytes;
}

/** NFC canonical path, without traversal, drive letters, backslashes or control characters. */
export function safeLargeZipPath(value: string) {
  const path = value.normalize("NFC");
  return path &&
    !/[\\:\u0000-\u001f\u007f]/.test(path) &&
    !path.split("/").some((part) => !part || part === "." || part === "..")
    ? path
    : null;
}
const utf8 = new TextDecoder("utf-8", { fatal: true });
function entryName(raw: Uint8Array, dir: boolean) {
  let decoded: string;
  try {
    decoded = utf8.decode(raw);
  } catch {
    throw invalid("nome de arquivo não UTF-8.");
  }
  const path = safeLargeZipPath(dir && decoded.endsWith("/") ? decoded.slice(0, -1) : decoded);
  if (!path) throw invalid("caminho inseguro.");
  return path;
}
function zip64Extra(extra: Uint8Array, required: readonly boolean[]) {
  const v = view(extra);
  let pos = 0;
  let found: DataView | undefined;
  while (pos < extra.length) {
    if (pos + 4 > extra.length) throw invalid("campo extra truncado.");
    const kind = u16(v, pos),
      size = u16(v, pos + 2);
    pos += 4;
    if (pos + size > extra.length) throw invalid("campo extra truncado.");
    if (kind === 1) {
      if (found) throw invalid("campo ZIP64 repetido.");
      found = view(extra.subarray(pos, pos + size));
    }
    pos += size;
  }
  if (!required.some(Boolean)) return [];
  if (!found) throw invalid("campo ZIP64 ausente.");
  let i = 0;
  return required.map((needed, field) => {
    if (!needed) return undefined;
    const size = field === 3 ? 4 : 8;
    if (i + size > found!.byteLength) throw invalid("campo ZIP64 truncado.");
    const num = size === 4 ? u32(found!, i) : u64(found!, i);
    i += size;
    return num;
  });
}
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1;
  return i;
});
function updateCrc(crc: number, bytes: Uint8Array) {
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  return crc;
}
function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export async function openLargeZip(file: ArchiveFile): Promise<LargeZip> {
  if (!Number.isSafeInteger(file.size) || file.size < 22 || file.size > LARGE_ZIP_LIMIT_BYTES)
    throw Error("Escolha um ZIP de até 4 GiB.");
  const tailStart = Math.max(0, file.size - (22 + U16_MAX));
  const tail = await slice(file, tailStart, file.size - tailStart);
  const tv = view(tail);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (u32(tv, i) === 0x06054b50 && i + 22 + u16(tv, i + 20) === tail.length) {
      if (eocd !== -1) throw invalid("fim do diretório ambíguo.");
      eocd = i;
    }
  }
  if (eocd < 0) throw invalid("fim do diretório não encontrado.");
  if (u16(tv, eocd + 4) !== 0 || u16(tv, eocd + 6) !== 0)
    throw invalid("arquivos divididos em volumes não são aceitos.");
  const diskCount = u16(tv, eocd + 8);
  let count = u16(tv, eocd + 10);
  let directorySize = u32(tv, eocd + 12);
  let directoryOffset = u32(tv, eocd + 16);
  let directoryEnd = tailStart + eocd;
  const locator = directoryEnd >= 20 ? await slice(file, directoryEnd - 20, 20) : null;
  const lv = locator ? view(locator) : null;
  const hasZip64 = lv !== null && u32(lv, 0) === 0x07064b50;
  const sentinel =
    count === U16_MAX ||
    diskCount === U16_MAX ||
    directorySize === U32_MAX ||
    directoryOffset === U32_MAX;
  if (hasZip64) {
    if (u32(lv, 4) !== 0 || u32(lv, 16) !== 1) throw invalid("ZIP64 dividido em volumes.");
    const offset = u64(lv, 8);
    const z = view(await slice(file, offset, 56, directoryEnd - 20));
    if (
      u32(z, 0) !== 0x06064b50 ||
      u64(z, 4) < 44 ||
      offset + 12 + u64(z, 4) !== directoryEnd - 20 ||
      u32(z, 16) !== 0 ||
      u32(z, 20) !== 0 ||
      u64(z, 24) !== u64(z, 32)
    )
      throw invalid("registro ZIP64 inválido.");
    const zcount = u64(z, 32),
      zsize = u64(z, 40),
      zoffset = u64(z, 48);
    if (
      (count !== U16_MAX && count !== zcount) ||
      (diskCount !== U16_MAX && diskCount !== zcount) ||
      (directorySize !== U32_MAX && directorySize !== zsize) ||
      (directoryOffset !== U32_MAX && directoryOffset !== zoffset)
    )
      throw invalid("diretórios ZIP e ZIP64 divergentes.");
    count = zcount;
    directorySize = zsize;
    directoryOffset = zoffset;
    directoryEnd = offset;
  } else if (sentinel || count !== diskCount) {
    throw invalid("diretório ZIP64 ausente ou contagem divergente.");
  }
  if (count > MAX_ENTRIES || directorySize > MAX_DIRECTORY_BYTES || count * 46 > directorySize)
    throw invalid("diretório central acima dos limites seguros.");
  checkedRange(directoryOffset, directorySize, directoryEnd);
  if (directoryOffset + directorySize !== directoryEnd)
    throw invalid("diretório central truncado.");
  const central = await slice(file, directoryOffset, directorySize, directoryEnd);
  const cv = view(central);
  const entries = new Map<string, LargeZipEntry>();
  const lookup = new Map<string, Entry>();
  let cursor = 0;
  let logicalSize = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > central.length || u32(cv, cursor) !== 0x02014b50)
      throw invalid("registro do diretório truncado.");
    const flags = u16(cv, cursor + 8),
      method = u16(cv, cursor + 10);
    // Accept deflate option bits, data descriptor and UTF-8 only. Reject encryption, patched
    // data, masked local headers and unsupported methods regardless of whether a file is read.
    if (
      (flags & ~0x080e) !== 0 ||
      (method !== 0 && method !== 8) ||
      (method === 0 && (flags & 6) !== 0)
    )
      throw invalid("compressão ou proteção não suportada.");
    const crc = u32(cv, cursor + 16);
    let compressedSize = u32(cv, cursor + 20),
      size = u32(cv, cursor + 24);
    const nameLength = u16(cv, cursor + 28),
      extraLength = u16(cv, cursor + 30),
      commentLength = u16(cv, cursor + 32);
    let disk = u16(cv, cursor + 34),
      offset = u32(cv, cursor + 42);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > central.length || !nameLength) throw invalid("registro do diretório truncado.");
    const rawName = central.slice(cursor + 46, cursor + 46 + nameLength);
    const extra = central.subarray(
      cursor + 46 + nameLength,
      cursor + 46 + nameLength + extraLength,
    );
    const needs = [
      size === U32_MAX,
      compressedSize === U32_MAX,
      offset === U32_MAX,
      disk === U16_MAX,
    ];
    const fields = zip64Extra(extra, needs);
    size = fields[0] ?? size;
    compressedSize = fields[1] ?? compressedSize;
    offset = fields[2] ?? offset;
    disk = fields[3] ?? disk;
    if (disk !== 0) throw invalid("entrada em outro volume.");
    const attrs = u32(cv, cursor + 38);
    const unixMode = u16(cv, cursor + 4) >>> 8 === 3 ? (attrs >>> 16) & 0xf000 : 0;
    if (unixMode && unixMode !== 0x8000 && unixMode !== 0x4000)
      throw invalid("links simbólicos ou arquivos especiais não são aceitos.");
    const dir = rawName[rawName.length - 1] === 47 || unixMode === 0x4000 || !!(attrs & 16);
    if ((dir && size !== 0) || (method === 0 && size !== compressedSize))
      throw invalid("tamanho incoerente.");
    const name = entryName(rawName, dir);
    if (entries.has(name)) throw invalid("caminho repetido: " + name);
    checkedRange(offset, 30 + nameLength + compressedSize, directoryOffset);
    logicalSize += size;
    if (logicalSize > LARGE_ZIP_LIMIT_BYTES)
      throw invalid("conteúdo descompactado acima de 4 GiB.");
    const publicEntry = { name, size, compressedSize, dir };
    entries.set(name, publicEntry);
    lookup.set(name, {
      ...publicEntry,
      offset,
      end: directoryOffset,
      crc,
      method,
      flags,
      rawName,
      zip64: needs[0]! || needs[1]!,
    });
    cursor = end;
  }
  if (cursor !== central.length) throw invalid("contagem de registros do diretório divergente.");
  // Reject file/parent conflicts and local-header aliases/overlaps before reading any media.
  const ordered = [...lookup.values()].sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i]!;
    e.end = ordered[i + 1]?.offset ?? directoryOffset;
    checkedRange(e.offset, 30 + e.rawName.length + e.compressedSize, e.end);
    for (let k = e.name.indexOf("/"); k >= 0; k = e.name.indexOf("/", k + 1)) {
      const parent = lookup.get(e.name.slice(0, k));
      if (parent && !parent.dir) throw invalid("conflito entre arquivo e pasta.");
    }
  }
  async function read(name: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
    const e = lookup.get(name);
    if (!e || e.dir) throw invalid("arquivo não encontrado: " + name);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || e.size > maxBytes)
      throw Error("Arquivo descompactado acima do limite permitido: " + name);
    if (e.compressedSize > maxBytes + Math.max(64 * 1024, Math.ceil(maxBytes / 16)))
      throw invalid("entrada comprimida acima da cota de leitura.");
    const h = view(await slice(file, e.offset, 30, e.end));
    if (u32(h, 0) !== 0x04034b50 || u16(h, 6) !== e.flags || u16(h, 8) !== e.method)
      throw invalid("cabeçalho local divergente: " + name);
    const localNameLength = u16(h, 26),
      localExtraLength = u16(h, 28);
    const variable = await slice(file, e.offset + 30, localNameLength + localExtraLength, e.end);
    if (!sameBytes(variable.subarray(0, localNameLength), e.rawName))
      throw invalid("nome local divergente: " + name);
    const localCrc = u32(h, 14);
    let localCompressed = u32(h, 18),
      localSize = u32(h, 22);
    const local64 = zip64Extra(variable.subarray(localNameLength), [
      localSize === U32_MAX,
      localCompressed === U32_MAX,
    ]);
    localSize = local64[0] ?? localSize;
    localCompressed = local64[1] ?? localCompressed;
    const descriptor = (e.flags & 8) !== 0;
    if (
      ((!descriptor || localCrc !== 0) && localCrc !== e.crc) ||
      ((!descriptor || localSize !== 0) && localSize !== e.size) ||
      ((!descriptor || localCompressed !== 0) && localCompressed !== e.compressedSize)
    )
      throw invalid("metadados locais divergentes: " + name);
    const dataStart = e.offset + 30 + variable.length;
    checkedRange(dataStart, e.compressedSize, e.end);
    if (descriptor) {
      const start = dataStart + e.compressedSize;
      const length = Math.min(24, e.end - start);
      const d = view(await slice(file, start, length, e.end));
      const matches = (at: number, wide: boolean) => {
        if (length < at + (wide ? 20 : 12) || u32(d, at) !== e.crc) return false;
        return (
          (wide ? u64(d, at + 4) : u32(d, at + 4)) === e.compressedSize &&
          (wide ? u64(d, at + 12) : u32(d, at + 8)) === e.size
        );
      };
      const wide = e.zip64 || local64.some((x) => x !== undefined);
      if (!matches(0, wide) && !(length >= 4 && u32(d, 0) === 0x08074b50 && matches(4, wide)))
        throw invalid("descritor de dados divergente: " + name);
    }
    let pos = dataStart;
    const dataEnd = dataStart + e.compressedSize;
    const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        if (pos === dataEnd) {
          controller.close();
          return;
        }
        const len = Math.min(CHUNK_BYTES, dataEnd - pos);
        const bytes = await slice(file, pos, len, dataEnd);
        pos += len;
        controller.enqueue(bytes);
      },
    });
    let stream: ReadableStream<Uint8Array>;
    try {
      stream = e.method === 8 ? input.pipeThrough(new DecompressionStream("deflate-raw")) : input;
    } catch {
      throw Error("Este navegador não oferece descompressão ZIP em fluxo.");
    }
    const result = new Uint8Array(e.size);
    const reader = stream.getReader();
    let at = 0,
      crc = 0xffffffff;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.length > e.size - at)
          throw invalid("entrada expandiu além do tamanho declarado.");
        result.set(value, at);
        at += value.length;
        crc = updateCrc(crc, value);
      }
      if (at !== e.size || (crc ^ 0xffffffff) >>> 0 !== e.crc)
        throw invalid("tamanho ou CRC32 incorreto: " + name);
      return result;
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  }
  const fingerprint = await shaText(file.size + ":" + (await sha256(central)));
  return { entries, read, fingerprint };
}

// Keep the existing small-ZIP parser untouched. Large imports reuse its underlying deck
// and image validators, but never load media or card payloads across the entire archive.
import { parseDeckData, type CardDraft, type ParsedDeck } from "./flashcard-json";
import { MAX_FLASHCARD_IMAGE_BYTES, isFlashcardImage } from "./flashcard-image";
import { pictures } from "./card-media";

const MAX_MANIFEST_BYTES = 64 * MiB,
  MAX_MANIFEST_CARDS = 500_000;
const MAX_BATCH_CARDS = 150,
  MAX_BATCH_REFERENCES = 300;
const MAX_BATCH_BYTES = 20 * MiB,
  SOFT_BATCH_BYTES = 12 * MiB;
export type LargeFlashcardBatch = {
  deck: ParsedDeck;
  processed: number;
  skipped: number;
  reasons: Record<string, number>;
};
export type LargeFlashcardImport = {
  total: number;
  deck: string;
  fingerprint: string;
  batches: AsyncGenerator<LargeFlashcardBatch>;
};
const encoder = new TextEncoder();
async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function shaText(text: string) {
  return sha256(encoder.encode(text));
}
function toDataUrl(path: string, bytes: Uint8Array) {
  const suffix = path.split(".").pop()?.toLowerCase();
  const mime =
    suffix === "png"
      ? "image/png"
      : suffix === "jpg" || suffix === "jpeg"
        ? "image/jpeg"
        : suffix === "webp"
          ? "image/webp"
          : null;
  if (!mime) throw Error("Formato de imagem não suportado.");
  let raw = "";
  for (let at = 0; at < bytes.length; at += 8192)
    raw += String.fromCharCode(...bytes.subarray(at, at + 8192));
  const url = "data:" + mime + ";base64," + btoa(raw);
  if (!isFlashcardImage(url)) throw Error("Imagem inválida.");
  return { mime, url };
}
async function loadMedia(zip: LargeZip, path: string) {
  const bytes = await zip.read(path, MAX_FLASHCARD_IMAGE_BYTES);
  const { mime, url } = toDataUrl(path, bytes);
  // The worker path must fully decode images too, not only trust extension/header.
  if (typeof createImageBitmap === "function") {
    const image = await createImageBitmap(new Blob([bytes], { type: mime }));
    try {
      if (!image.width || !image.height || image.width * image.height > 25_000_000)
        throw Error("Imagem sem dimensões válidas.");
    } finally {
      image.close();
    }
  } else if (typeof Image !== "undefined") {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 25_000_000
    )
      throw Error("Imagem inválida.");
  } else if (typeof document === "undefined" && "importScripts" in globalThis) {
    throw Error("Este navegador não oferece decodificação de imagens no worker.");
  }
  return { url, hash: await sha256(bytes) };
}
type Media = Awaited<ReturnType<typeof loadMedia>>;
type RawCard = Record<string, unknown>;
const isRecord = (v: unknown): v is RawCard => !!v && typeof v === "object" && !Array.isArray(v);
type PlannedCard = { raw: RawCard; fields: Map<string, string[]>; refs: number; bytes: number };
function planCard(value: unknown, root: string, zip: LargeZip): PlannedCard {
  if (!isRecord(value) || value["annotation"] !== undefined)
    throw Error("Cartão inválido ou com máscaras/setas.");
  const fields = new Map<string, string[]>();
  let refs = 0,
    bytes = encoder.encode(JSON.stringify(value)).byteLength;
  if (bytes > MiB) throw Error("Texto do cartão acima de 1 MB.");
  const path = (value: unknown) => {
    const rel = typeof value === "string" ? safeLargeZipPath(value) : null;
    if (!rel) throw Error("Caminho de imagem inválido.");
    const entry = zip.entries.get(root + rel);
    if (!entry || entry.dir) throw Error("Imagem ausente.");
    if (entry.size > MAX_FLASHCARD_IMAGE_BYTES) throw Error("Imagem acima de 10 MB.");
    refs++;
    bytes += entry.size;
    return root + rel;
  };
  if (value["image"] != null && value["image"] !== "") {
    if (value["image_side"] !== "front" && value["image_side"] !== "back")
      throw Error("Lado da imagem inválido.");
    fields.set("image", [path(value["image"])]);
  }
  for (const key of ["front_images", "back_images"]) {
    if (value[key] === undefined) continue;
    const list = value[key];
    if (!Array.isArray(list) || list.length > 12) throw Error("Mais de 12 imagens por lado.");
    fields.set(key, list.map(path));
  }
  if (
    fields.has("image") &&
    (fields.get("front_images")?.length || fields.get("back_images")?.length)
  )
    throw Error("Formato de imagens misturado.");
  if (refs > MAX_BATCH_REFERENCES || bytes > MAX_BATCH_BYTES)
    throw Error("Imagens do cartão acima do limite por lote.");
  return { raw: value, fields, refs, bytes };
}
function reasonForPlanError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return message === "Imagem ausente."
    ? "imagem ausente"
    : message === "Imagem acima de 10 MB." ||
        message === "Imagens do cartão acima do limite por lote."
      ? "imagem acima do limite"
      : "cartão inválido";
}

export async function parseLargeFlashcardZip(file: ArchiveFile): Promise<LargeFlashcardImport> {
  if (!/\.zip$/i.test(file.name)) throw Error("Escolha um arquivo ZIP.");
  const zip = await openLargeZip(file);
  const manifests = [...zip.entries.values()].filter(
    (e) => !e.dir && /(?:^|\/)flashcards\.json$/i.test(e.name),
  );
  if (manifests.length !== 1) throw Error("Inclua exatamente um arquivo flashcards.json.");
  const manifest = manifests[0]!.name;
  const root = manifest.slice(0, manifest.lastIndexOf("/") + 1);
  let data: unknown;
  try {
    data = JSON.parse(utf8.decode(await zip.read(manifest, MAX_MANIFEST_BYTES)));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError)
      throw Error("O flashcards.json dentro do ZIP é inválido.");
    throw error;
  }
  const obj = isRecord(data) ? data : null;
  if (obj?.["imageSource"] !== undefined || obj?.["images"] !== undefined)
    throw Error("Este ZIP aceita apenas cartões de frente e verso, sem setas ou máscaras.");
  const list = Array.isArray(data) ? data : obj?.["cards"];
  if (!Array.isArray(list) || !list.length || list.length > MAX_MANIFEST_CARDS)
    throw Error("Inclua de 1 a 500.000 cartões no flashcards.json (até 64 MB).");
  const title = obj?.["deck"] ?? obj?.["name"];
  const deck =
    (typeof title === "string" || typeof title === "number" ? String(title).trim() : "") ||
    "Baralho importado";
  const total = list.length;

  async function* batches(): AsyncGenerator<LargeFlashcardBatch> {
    let cards: CardDraft[] = [];
    let media = new Map<string, Media>();
    let refs = 0,
      bytes = 0,
      processed = 0,
      skipped = 0,
      reported = 0,
      duplicates = 0;
    const reasons: Record<string, number> = {};
    // Stable tiny fingerprints across batches, never store full text or data URLs in the set.
    const seen = new Set<string>();
    const skip = (reason: string) => {
      skipped++;
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      if (reason === "duplicado") duplicates++;
    };
    const flush = (): LargeFlashcardBatch => {
      const batch = {
        deck: { deck, cards, images: [], duplicates },
        processed,
        skipped,
        reasons: { ...reasons },
      };
      cards = [];
      media = new Map();
      refs = 0;
      bytes = 0;
      duplicates = 0;
      reported = processed;
      return batch;
    };
    try {
      for (const value of list as unknown[]) {
        let plan: PlannedCard;
        try {
          plan = planCard(value, root, zip);
        } catch (error) {
          processed++;
          skip(reasonForPlanError(error));
          if (processed - reported >= MAX_BATCH_CARDS) yield flush();
          continue;
        }
        if (
          processed > reported &&
          (cards.length >= MAX_BATCH_CARDS ||
            refs + plan.refs > MAX_BATCH_REFERENCES ||
            bytes + plan.bytes > SOFT_BATCH_BYTES)
        )
          yield flush();
        const extraMedia = new Map<string, Media>();
        const cardMedia = new Map<string, string>();
        let draft: CardDraft | undefined;
        try {
          const hydrated: RawCard = { ...plan.raw };
          for (const [field, paths] of plan.fields) {
            const urls: string[] = [];
            for (const path of paths) {
              let m = media.get(path) ?? extraMedia.get(path);
              if (!m) {
                m = await loadMedia(zip, path);
                extraMedia.set(path, m);
              }
              urls.push(m.url);
              cardMedia.set(m.url, m.hash);
            }
            hydrated[field] = field === "image" ? urls[0] : urls;
          }
          if (hydrated["image"] === "") delete hydrated["image"];
          try {
            draft = parseDeckData({ deck, cards: [hydrated] }).cards[0];
          } catch {
            skip("cartão inválido");
          }
        } catch {
          skip("imagem inválida ou corrompida");
        }
        if (draft) {
          const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
          const key = await shaText(
            JSON.stringify([
              norm(draft.front),
              norm(draft.back),
              pictures(draft, "front").map((url) => cardMedia.get(url)),
              pictures(draft, "back").map((url) => cardMedia.get(url)),
            ]),
          );
          if (seen.has(key)) skip("duplicado");
          else {
            seen.add(key);
            cards.push(draft);
            refs += plan.refs;
            bytes += plan.bytes;
            for (const [path, loaded] of extraMedia) media.set(path, loaded);
          }
        }
        processed++;
        if (
          processed - reported >= MAX_BATCH_CARDS ||
          refs >= MAX_BATCH_REFERENCES ||
          bytes >= SOFT_BATCH_BYTES
        )
          yield flush();
      }
      if (processed > reported) yield flush();
    } finally {
      cards = [];
      media.clear();
      seen.clear();
    }
  }
  return { total, deck, fingerprint: zip.fingerprint, batches: batches() };
}
