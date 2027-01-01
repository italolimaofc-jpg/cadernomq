import JSZip, { type JSZipObject } from "jszip";
import initSqlJs, { type Database } from "sql.js";
import wasm from "sql.js/dist/sql-wasm.wasm?url";
import { Decompress } from "fzstd";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import { parseDeckData, type ParsedDeck, type CardDraft } from "./flashcard-json";
import { validateDecode } from "./flashcard-zip";

const MiB = 1024 * 1024;
const MAX_PACKAGE = 100 * MiB;
const MAX_DB = 64 * MiB;
const MAX_CARDS = 10000;
const MAX_TEXT = 128 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const fail = (message: string): never => {
  throw Error(message);
};
type Archive = Pick<File, "name" | "size" | "arrayBuffer">;
type Model = { cloze: boolean; fields: string[]; templates: Map<number, { q: string; a: string }> };
type Side = { text: string; imgs: string[] };
export type AnkiPreview = {
  decks: ParsedDeck[];
  skipped: number;
  reasons: Record<string, number>;
  duplicates: number;
  total: number;
};

function bounded(
  entry: JSZipObject,
  max: number,
  budget: { remaining: number },
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let size = 0,
      stopped = false;
    const chunks: Uint8Array[] = [];
    type Stream = {
      on(event: "data", cb: (chunk: Uint8Array) => void): Stream;
      on(event: "error", cb: (err: unknown) => void): Stream;
      on(event: "end", cb: () => void): Stream;
      pause(): Stream;
      resume(): Stream;
    };
    const stream = (
      entry as JSZipObject & { internalStream(kind: "uint8array"): Stream }
    ).internalStream("uint8array");
    stream
      .on("data", (part: Uint8Array) => {
        if (stopped) return;
        size += part.byteLength;
        budget.remaining -= part.byteLength;
        if (size > max || budget.remaining < 0) {
          stopped = true;
          stream.pause();
          reject(Error("Arquivo Anki descompactado excede o limite de segurança."));
        } else chunks.push(part);
      })
      .on("error", reject)
      .on("end", () => {
        if (stopped) return;
        const out = new Uint8Array(size);
        let pos = 0;
        for (const part of chunks) {
          out.set(part, pos);
          pos += part.length;
        }
        resolve(out);
      })
      .resume();
  });
}

// Restrict the Zstandard frame/window before allocating or decompressing.
function inflateZstd(bytes: Uint8Array, max: number): Uint8Array {
  if (
    bytes.length < 6 ||
    bytes[0] !== 40 ||
    bytes[1] !== 181 ||
    bytes[2] !== 47 ||
    bytes[3] !== 253
  )
    fail("Fluxo Zstandard inválido no pacote Anki.");
  const header = bytes[4]!,
    single = !!(header & 32);
  const window = bytes[5]!;
  if (!single && 2 ** (10 + (window >> 3)) * (1 + (window & 7) / 8) > max)
    fail("Janela de compactação Anki excede o limite.");
  const dictLength = [0, 1, 2, 4][header & 3]!;
  const flag = header >> 6;
  const length = flag === 0 ? (single ? 1 : 0) : 2 ** flag;
  const offset = 5 + (single ? 0 : 1) + dictLength;
  if (offset + length > bytes.length || header & 8) fail("Cabeçalho Zstandard inválido.");
  let declared = 0;
  for (let i = 0; i < length; i++) declared += bytes[offset + i]! * 256 ** i;
  if (length === 2) declared += 256;
  if (declared > max) fail("Conteúdo Anki excede o limite de segurança.");
  // A single ordinary frame is expected for Anki's independently compressed entries.
  // Reject concatenated/skippable frames so no uninspected allocation can occur.
  let end = offset + length;
  let final = false;
  while (!final) {
    if (end + 3 > bytes.length) fail("Blocos Zstandard incompletos.");
    const h = bytes[end]! | (bytes[end + 1]! << 8) | (bytes[end + 2]! << 16);
    end += 3;
    final = !!(h & 1);
    const type = (h >> 1) & 3,
      blockSize = h >> 3;
    if (type === 3 || blockSize > 128 * 1024) fail("Bloco Zstandard inválido.");
    end += type === 1 ? 1 : blockSize;
    if (end > bytes.length) fail("Blocos Zstandard incompletos.");
  }
  if (end + (header & 4 ? 4 : 0) !== bytes.length)
    fail("Múltiplos fluxos Zstandard não suportados.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  const d = new Decompress((chunk) => {
    size += chunk.length;
    if (size > max) fail("Conteúdo Anki excede o limite de segurança.");
    chunks.push(chunk.slice());
  });
  // Feed bounded slices to avoid synchronously accumulating a giant output.
  for (let i = 0; i < bytes.length; i += 8192)
    d.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  const result = new Uint8Array(size);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  if (length && declared !== size) fail("Tamanho Zstandard inconsistente.");
  return result;
}

type Proto = Map<number, (number | Uint8Array)[]>;
function protobuf(data: Uint8Array): Proto {
  const result: Proto = new Map();
  let p = 0;
  function vi() {
    let n = 0;
    for (let i = 0; i < 10 && p < data.length; i++) {
      const b = data[p++]!;
      n += (b & 127) * 2 ** (7 * i);
      if (!(b & 128)) return n;
    }
    return fail("Metadados Anki inválidos.");
  }
  while (p < data.length) {
    const tag = vi(),
      field = Math.floor(tag / 8),
      wire = tag % 8;
    if (!field || field > 536870911) fail("Metadados Anki inválidos.");
    let value: number | Uint8Array;
    if (wire === 0) value = vi();
    else if (wire === 2 || wire === 1 || wire === 5) {
      const len = wire === 2 ? vi() : wire === 1 ? 8 : 4;
      if (!Number.isSafeInteger(len) || len > data.length - p) fail("Metadados Anki inválidos.");
      value = data.subarray(p, (p += len));
    } else return fail("Metadados Anki inválidos.");
    const values = result.get(field) ?? [];
    values.push(value);
    result.set(field, values);
  }
  return result;
}
const protoString = (p: Proto, field: number) => {
  const v = p.get(field)?.[0];
  return v instanceof Uint8Array ? utf8.decode(v) : "";
};
const rows = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];
const str = (v: unknown) => (typeof v === "string" ? v : fail("Estrutura Anki inválida."));
const num = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) ? v : fail("Identificador Anki inválido.");
const blob = (v: unknown) => (v instanceof Uint8Array ? v : fail("Metadados Anki inválidos."));

function modelsFromDb(db: Database, models: Map<number, Model>, decks: Map<number, string>) {
  const modern = rows(
    db,
    "SELECT name FROM sqlite_schema WHERE type='table' AND name='notetypes'",
  ).length;
  if (modern) {
    for (const [id, name] of rows(db, "SELECT id,name FROM decks NOT INDEXED LIMIT 10001"))
      decks.set(num(id), str(name).replace(/\x1f/g, "::"));
    for (const [id, config] of rows(
      db,
      "SELECT id,config FROM notetypes NOT INDEXED LIMIT 10001",
    )) {
      const kind = protobuf(blob(config)).get(1)?.[0] ?? 0;
      if (kind !== 0 && kind !== 1) continue;
      models.set(num(id), { cloze: kind === 1, fields: [], templates: new Map() });
    }
    for (const [id, ord, name] of rows(
      db,
      "SELECT ntid,ord,name FROM fields NOT INDEXED LIMIT 100001",
    )) {
      const m = models.get(num(id));
      if (m && num(ord) < 100 && num(ord) >= 0) m.fields[num(ord)] = str(name);
    }
    for (const [id, ord, config] of rows(
      db,
      "SELECT ntid,ord,config FROM templates NOT INDEXED LIMIT 100001",
    )) {
      const p = protobuf(blob(config));
      models.get(num(id))?.templates.set(num(ord), { q: protoString(p, 1), a: protoString(p, 2) });
    }
  } else {
    const col = rows(db, "SELECT models,decks FROM col LIMIT 1")[0];
    if (!col) fail("Coleção Anki vazia.");
    for (const [id, deck] of Object.entries(
      JSON.parse(str(col![1])) as Record<string, { name: string }>,
    ))
      decks.set(num(Number(id)), str(deck.name));
    for (const [id, model] of Object.entries(
      JSON.parse(str(col![0])) as Record<
        string,
        {
          type: number;
          flds: { ord: number; name: string }[];
          tmpls: { ord: number; qfmt: string; afmt: string }[];
        }
      >,
    )) {
      if (model.type !== 0 && model.type !== 1) continue;
      const fields: string[] = [];
      for (const f of model.flds) if (f.ord >= 0 && f.ord < 100) fields[f.ord] = str(f.name);
      models.set(num(Number(id)), {
        cloze: model.type === 1,
        fields,
        templates: new Map(
          model.tmpls.map((t) => [num(t.ord), { q: str(t.qfmt), a: str(t.afmt) }]),
        ),
      });
    }
  }
}

class Skip extends Error {}
function cloze(value: string, ordinal: number, back: boolean) {
  let found = false;
  const result = value.replace(/\{\{c(\d+)::([\s\S]*?)\}\}/gi, (_, n: string, body: string) => {
    if (body.includes("{{")) throw new Skip("Cloze aninhado");
    const split = body.indexOf("::");
    const answer = split < 0 ? body : body.slice(0, split);
    if (Number(n) !== ordinal + 1) return answer;
    found = true;
    return back ? answer : "[" + (split < 0 ? "…" : body.slice(split + 2)) + "]";
  });
  if (!found || /\{\{c\d+::/i.test(result)) throw new Skip("Cloze não reconhecido");
  return result;
}
function render(template: string, values: Map<string, string>, ordinal: number, back: boolean) {
  if (template.length > MAX_TEXT) throw new Skip("Modelo de cartão grande");
  // Never evaluate template JavaScript or CSS. Preserve only static text and supported field substitutions.
  if (/<(?:script|style|iframe|object|embed|audio|video|canvas|svg)\b/i.test(template))
    throw new Skip("Modelo com conteúdo interativo");
  const process = (input: string, depth = 0): string => {
    if (depth > 10) throw new Skip("Modelo condicional complexo");
    const condition = /\{\{([#^])([^{}]+)\}\}/.exec(input);
    if (condition) {
      const start = condition.index + condition[0].length;
      const field = condition[2]!.trim();
      if (!values.has(field)) throw new Skip("Campo de modelo desconhecido");
      const close = input.indexOf("{{/" + field + "}}", start);
      if (close < 0) throw new Skip("Modelo condicional inválido");
      const present = !!values.get(field)?.trim();
      return (
        process(input.slice(0, condition.index), depth + 1) +
        (present === (condition[1] === "#") ? process(input.slice(start, close), depth + 1) : "") +
        process(input.slice(close + field.length + 5), depth + 1)
      );
    }
    return input.replace(/\{\{([^{}]+)\}\}/g, (_, expr: string) => {
      const key = expr.trim();
      if (key === "FrontSide" && back) return "";
      const [filter, ...rest] = key.split(":");
      if (rest.length) {
        const field = rest.join(":");
        if (!values.has(field) || !["cloze", "text", "type"].includes(filter!))
          throw new Skip("Filtro de modelo não suportado");
        const value = values.get(field)!;
        if (filter === "cloze") return cloze(value, ordinal, back);
        if (filter === "type" && !back) return "";
        if (filter === "text") return value.replace(/<[^>]*>/g, "");
        return value;
      }
      if (!values.has(key)) throw new Skip("Campo de modelo desconhecido");
      return values.get(key)!;
    });
  };
  const output = process(template);
  if (output.length > MAX_TEXT || /\{\{[^{}]*\}\}/.test(output))
    throw new Skip("Modelo não reconhecido");
  return output;
}

function splitHtml(html: string): Side {
  if (/\[sound:[^\]]+\]|<(?:script|iframe|object|embed|audio|video|canvas|svg)\b/i.test(html))
    throw new Skip("Áudio, vídeo ou conteúdo interativo");
  // Parse as data in a worker; never create a DOM element or trigger a network request.
  const root = unified().use(rehypeParse, { fragment: true }).parse(html);
  const imgs: string[] = [];
  let visits = 0;
  type Node = {
    type: string;
    value?: string;
    tagName?: string;
    properties?: Record<string, unknown>;
    children?: Node[];
  };
  function walk(node: Node, depth = 0): string {
    if (++visits > 10000 || depth > 100) throw new Skip("HTML complexo demais");
    if (node.type === "text") return node.value ?? "";
    if (node.type === "element") {
      const tag = node.tagName!;
      if (["script", "iframe", "object", "embed", "audio", "video", "canvas", "svg"].includes(tag))
        throw new Skip("Áudio, vídeo ou conteúdo interativo");
      if (["style", "link", "meta", "base", "form", "input", "button"].includes(tag)) return "";
      if (tag === "img") {
        const name = node.properties?.["src"];
        if (
          typeof name !== "string" ||
          !name ||
          /[/\\:\x00-\x1f]/.test(name) ||
          name === "." ||
          name === ".."
        )
          throw new Skip("Referência de imagem não local");
        imgs.push(name.normalize("NFC"));
        if (imgs.length > 12) throw new Skip("Mais de 12 imagens por lado");
        return "\n";
      }
      if (tag === "br" || tag === "hr") return "\n";
      const inner = (node.children ?? []).map((c) => walk(c, depth + 1)).join("");
      if (/^(p|div|li|tr|h[1-6])$/.test(tag)) return inner + "\n";
      return inner + (/^(td|th)$/.test(tag) ? " " : "");
    }
    return (node.children ?? []).map((c) => walk(c, depth + 1)).join("");
  }
  return {
    text: walk(root as Node)
      .replace(/\u00a0/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    imgs,
  };
}
function dataUrl(bytes: Uint8Array, name: string) {
  let mime: string;
  if (/\.png$/i.test(name) && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n))
    mime = "image/png";
  else if (/\.jpe?g$/i.test(name) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    mime = "image/jpeg";
  else if (
    /\.webp$/i.test(name) &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  )
    mime = "image/webp";
  else throw new Skip("Formato de imagem não suportado");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192)
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "data:" + mime + ";base64," + btoa(bin);
}

function checkZipDirectory(buffer: ArrayBuffer) {
  // Reject ZIP64 and duplicate entry names before JSZip can coalesce them.
  const v = new DataView(buffer),
    n = buffer.byteLength;
  let end = n - 22;
  for (; end >= Math.max(0, n - 65557); end--) {
    if (v.getUint32(end, true) === 0x06054b50 && end + 22 + v.getUint16(end + 20, true) === n)
      break;
  }
  if (end < 0 || end < n - 65557 || v.getUint32(end, true) !== 0x06054b50)
    fail("Diretório ZIP inválido.");
  const total = v.getUint16(end + 10, true),
    size = v.getUint32(end + 12, true),
    offset = v.getUint32(end + 16, true);
  if (
    v.getUint16(end + 4, true) ||
    v.getUint16(end + 6, true) ||
    v.getUint16(end + 8, true) !== total ||
    !total ||
    total > 15000 ||
    offset + size !== end
  )
    fail("Estrutura ZIP não suportada.");
  const seen = new Set<string>();
  let pos = offset;
  for (let i = 0; i < total; i++) {
    if (pos + 46 > end || v.getUint32(pos, true) !== 0x02014b50) fail("Entrada ZIP inválida.");
    const flags = v.getUint16(pos + 8, true),
      method = v.getUint16(pos + 10, true);
    const packed = v.getUint32(pos + 20, true),
      unpacked = v.getUint32(pos + 24, true);
    const nameLength = v.getUint16(pos + 28, true),
      extra = v.getUint16(pos + 30, true),
      comment = v.getUint16(pos + 32, true);
    const local = v.getUint32(pos + 42, true);
    if (
      flags & 1 ||
      ![0, 8].includes(method) ||
      unpacked === 0xffffffff ||
      packed === 0xffffffff ||
      local + 30 > offset ||
      pos + 46 + nameLength + extra + comment > end
    )
      fail("Entrada ZIP não suportada.");
    const name = utf8.decode(new Uint8Array(buffer, pos + 46, nameLength));
    if (
      !/^(?:collection\.anki2|collection\.anki21|collection\.anki21b|meta|media|\d+)$/.test(name) ||
      seen.has(name)
    )
      fail("Entradas ZIP inválidas ou repetidas.");
    seen.add(name);
    pos += 46 + nameLength + extra + comment;
  }
  if (pos !== end) fail("Diretório ZIP inconsistente.");
}

export async function parseAnkiPackage(
  file: Archive,
  loadSql = () => initSqlJs({ locateFile: () => wasm }),
): Promise<AnkiPreview> {
  if (!/\.apkg$/i.test(file.name) || file.size > MAX_PACKAGE)
    fail("Selecione um APKG de até 100 MB.");
  const archive = await file.arrayBuffer();
  if (archive.byteLength > MAX_PACKAGE) fail("Pacote acima de 100 MB.");
  checkZipDirectory(archive);
  const zip = await JSZip.loadAsync(archive);
  const entries = Object.values(zip.files);
  if (entries.length > 15000) fail("O pacote contém arquivos demais.");
  for (const entry of entries) {
    const original = entry.unsafeOriginalName ?? entry.name;
    if (
      entry.dir ||
      !/^(?:collection\.anki2|collection\.anki21|collection\.anki21b|meta|media|\d+)$/.test(
        original,
      ) ||
      original !== entry.name
    )
      fail("O pacote contém caminhos ou arquivos inesperados.");
  }
  const budget = { remaining: 128 * MiB };
  const expanded = { remaining: 128 * MiB };
  const latest = zip.file("collection.anki21b");
  const dbEntry = latest ?? zip.file("collection.anki21") ?? zip.file("collection.anki2");
  if (!dbEntry) fail("Coleção Anki ausente.");
  if (zip.file("meta")) {
    const meta = protobuf(await bounded(zip.file("meta")!, 1024, budget)).get(1)?.[0];
    if (meta !== (latest ? 3 : zip.file("collection.anki21") ? 2 : 1))
      fail("Versão Anki não suportada.");
  } else if (latest) fail("Metadados da coleção moderna ausentes.");
  let dbBytes = await bounded(dbEntry!, MAX_DB, budget);
  if (latest) dbBytes = inflateZstd(dbBytes, MAX_DB);
  expanded.remaining -= dbBytes.length;
  if (new TextDecoder().decode(dbBytes.subarray(0, 16)) !== "SQLite format 3\0")
    fail("Banco Anki inválido.");
  const SQL = await loadSql();
  const db = new SQL.Database(dbBytes);
  try {
    db.run("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
    const schema = rows(
      db,
      "SELECT name,type,sql FROM sqlite_schema WHERE name IN ('cards','notes','col','decks','fields','notetypes','templates')",
    );
    for (const [name, type, sql] of schema) {
      if (type !== "table" || !/^CREATE\s+TABLE\b/i.test(str(sql)))
        fail("Tabela Anki não suportada: " + name);
    }
    // Anki's custom "unicase" collation isn't built into sql.js. Only these
    // name columns need an in-memory schema annotation replacement for numeric
    // PK scans. The source bytes and user's APKG are never mutated.
    const changes = schema.flatMap(([name, type, sql]) => {
      if (
        type !== "table" ||
        typeof name !== "string" ||
        typeof sql !== "string" ||
        !["fields", "templates", "decks", "notetypes"].includes(name)
      )
        return [];
      const adapted = sql.replace(
        /(\bname\s+text\s+NOT\s+NULL\s+COLLATE\s+)unicase\b/i,
        "$1BINARY",
      );
      return adapted === sql ? [] : [{ name, sql, adapted }];
    });
    if (changes.length) {
      db.run("PRAGMA query_only=OFF; PRAGMA writable_schema=ON;");
      try {
        for (const { name, sql, adapted } of changes)
          db.run("UPDATE sqlite_schema SET sql=? WHERE type='table' AND name=? AND sql=?", [
            adapted,
            name,
            sql,
          ]);
      } finally {
        db.run("PRAGMA writable_schema=RESET; PRAGMA query_only=ON;");
      }
    }
    const models = new Map<number, Model>(),
      names = new Map<number, string>();
    modelsFromDb(db, models, names);
    const media = new Map<string, { key: string; size?: number }>();
    const mediaEntry = zip.file("media");
    if (mediaEntry) {
      const raw = await bounded(mediaEntry, 4 * MiB, budget);
      const add = (name: string, key: string, size?: number) => {
        const normalized = name.normalize("NFC");
        if (!name || /[/\\:\x00-\x1f]/.test(name) || media.has(normalized) || !/^\d+$/.test(key))
          fail("Mapa de mídia Anki inválido.");
        media.set(normalized, size === undefined ? { key } : { key, size });
      };
      if (latest) {
        const p = protobuf(inflateZstd(raw, 4 * MiB));
        for (const [i, v] of (p.get(1) ?? []).entries()) {
          const item = protobuf(blob(v));
          add(protoString(item, 1), String(i), num(item.get(2)?.[0] ?? 0));
        }
      } else
        for (const [key, name] of Object.entries(JSON.parse(utf8.decode(raw)))) add(str(name), key);
    }
    const images = new Map<string, string>();
    async function image(name: string) {
      const cached = images.get(name);
      if (cached) return cached;
      const m = media.get(name);
      if (!m || !zip.file(m.key)) throw new Skip("Imagem ausente");
      if (m.size !== undefined && m.size > 10 * MiB) throw new Skip("Imagem acima de 10 MB");
      let bytes = await bounded(zip.file(m.key)!, 10 * MiB, budget);
      if (latest) bytes = inflateZstd(bytes, 10 * MiB);
      expanded.remaining -= bytes.length;
      if (expanded.remaining < 0) fail("Total descompactado acima de 128 MB.");
      if (m.size !== undefined && bytes.length !== m.size) throw new Skip("Imagem corrompida");
      const source = dataUrl(bytes, name);
      try {
        if (typeof createImageBitmap === "function") {
          const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
          try {
            if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 25_000_000)
              throw Error("Dimensões inválidas");
          } finally {
            bitmap.close();
          }
        } else if (typeof Image !== "undefined") await validateDecode(source, name);
        else throw Error("O navegador não permite validar a imagem.");
      } catch {
        throw new Skip("Imagem inválida");
      }
      images.set(name, source);
      return source;
    }
    const count = num(rows(db, "SELECT count(*) FROM cards")[0]?.[0]);
    if (count > MAX_CARDS)
      fail("O pacote tem mais de 10.000 cartões; exporte subbaralhos menores no Anki.");
    const list = rows(
      db,
      "SELECT CASE WHEN c.odid > 0 THEN c.odid ELSE c.did END,c.ord,n.mid,n.tags,n.flds FROM cards c LEFT JOIN notes n ON n.id=c.nid ORDER BY c.id LIMIT 10001",
    );
    const groups = new Map<string, CardDraft[]>();
    const reasons: Record<string, number> = Object.create(null);
    let textBytes = 0;
    let skipped = 0,
      mediaBytes = 0;
    for (const [did, ord, mid, tags, flds] of list) {
      try {
        if (mid === null) throw new Skip("Nota ausente");
        const model = models.get(num(mid));
        if (!model) throw new Skip("Tipo de nota não suportado");
        const template = model.templates.get(model.cloze ? 0 : num(ord));
        if (!template) throw new Skip("Modelo de cartão ausente");
        const fields = str(flds).split("\x1f");
        const values = new Map(model.fields.map((name, i) => [name, fields[i] ?? ""]));
        values.set("Tags", str(tags).trim());
        const deck = names.get(num(did));
        if (!deck) throw new Skip("Baralho ausente");
        values.set("Deck", deck);
        values.set("Subdeck", deck.split("::").at(-1)!);
        const front = splitHtml(render(template.q, values, num(ord), false));
        const back = splitHtml(render(template.a, values, num(ord), true));
        const a: string[] = [],
          b: string[] = [];
        for (const name of front.imgs) a.push(await image(name));
        for (const name of back.imgs) b.push(await image(name));
        if ((!front.text && !a.length) || (!back.text && !b.length))
          throw new Skip("Frente ou verso vazio");
        textBytes += front.text.length + back.text.length;
        if (textBytes > 16 * MiB) fail("Texto acima do limite; exporte subbaralhos menores.");
        mediaBytes += [...a, ...b].reduce((n, s) => n + s.length, 0);
        if (mediaBytes > 32 * MiB)
          fail("As imagens dos cartões excedem o limite de memória; exporte subbaralhos menores.");
        const cards = groups.get(deck) ?? [];
        cards.push({
          front: front.text,
          back: back.text,
          front_images: a,
          back_images: b,
          area: "Geral",
          subject: "Geral",
          tags: str(tags).trim().split(/\s+/).filter(Boolean),
          difficulty: null,
        });
        groups.set(deck, cards);
      } catch (error) {
        if (!(error instanceof Skip)) throw error;
        skipped++;
        reasons[error.message] = (reasons[error.message] ?? 0) + 1;
      }
    }
    let duplicates = 0;
    const decks: ParsedDeck[] = [];
    // Reuse the exact Caderno validation and duplicate handling per subdeck.
    for (const [deck, cards] of groups) {
      // Identical cards in the same source deck should retain the union of their tags.
      const unique = new Map<string, CardDraft>();
      const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
      let same = 0;
      for (const draft of cards) {
        const key = JSON.stringify([
          norm(draft.front),
          norm(draft.back),
          draft.front_images ?? [],
          draft.back_images ?? [],
        ]);
        const prior = unique.get(key);
        if (prior) {
          same++;
          prior.tags = [...new Set([...prior.tags, ...draft.tags])];
        } else unique.set(key, draft);
      }
      const parsed = parseDeckData({ deck, cards: [...unique.values()] });
      parsed.duplicates += same;
      duplicates += parsed.duplicates;
      decks.push(parsed);
    }
    return { decks, skipped, reasons, duplicates, total: count };
  } finally {
    db.close();
  }
}

export { inflateZstd, protobuf, protoString, rows, str, num, blob, modelsFromDb, render, splitHtml, dataUrl, Skip };
export type { Model };
