import JSZip, { type JSZipObject } from "jszip";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeStringify from "rehype-stringify";
import type { Element, Root } from "hast";
import { summaryImageUrl, toSummaryHtml } from "./summary-content";
import { summaryImageSource } from "./summary-image-source";

const MiB = 1024 * 1024;
export const SUMMARY_ZIP_LIMIT_MB = 40;
const HTML_LIMIT = 2 * MiB;
const IMAGE_LIMIT = 8 * MiB;
const TOTAL_LIMIT = 48 * MiB;
const ENTRY_LIMIT = 256;
const FIGURE_LIMIT = 150;
const UPLOAD_PARALLELISM = 3;

type Progress = { done: number; total: number };
type Options = {
  upload: (image: Blob) => Promise<string>;
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
};
export type ImportedSummaryZip = {
  title: string;
  content: string;
  placed: number;
  missing: number;
};

class EntryLimit extends Error {}

// JSZip exposes this browser stream API, but its bundled declarations omit it.
type ByteStream = {
  on(event: "data", listener: (chunk: Uint8Array) => void): ByteStream;
  on(event: "error", listener: (error: unknown) => void): ByteStream;
  on(event: "end", listener: () => void): ByteStream;
  pause(): ByteStream;
  resume(): ByteStream;
};
type StreamingEntry = JSZipObject & { internalStream(type: "uint8array"): ByteStream };


function active(signal?: AbortSignal) {
  signal?.throwIfAborted();
}

function boundedEntry(entry: JSZipObject, limit: number, budget: { left: number }, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  active(signal);
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    const stream = (entry as StreamingEntry).internalStream("uint8array");
    function cleanup() { signal?.removeEventListener("abort", abort); }
    function stop(error: unknown) {
      stream.pause();
      cleanup();
      reject(error);
    }
    function abort() { stop(signal?.reason); }
    signal?.addEventListener("abort", abort, { once: true });
    stream.on("error", stop).on("data", (chunk: Uint8Array) => {
      budget.left -= chunk.byteLength;
      length += chunk.byteLength;
      if (length > limit || budget.left < 0) {
        stop(new EntryLimit());
        return;
      }
      chunks.push(chunk);
    }).on("end", () => {
      cleanup();
      const body = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      resolve(body);
    }).resume();
  });
}

/** Archive paths are virtual and are never written to disk or fetched over HTTP. */
function safePath(value: string): string | null {
  const path = value.normalize("NFC");
  if (!path || /[\\:\x00-\x1f]/.test(path) || path.startsWith("/")) return null;
  const parts = path.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) return null;
  return path;
}

function relativeImagePath(src: string): string | null {
  try { return safePath(decodeURIComponent(src.split(/[?#]/, 1)[0]!.replace(/^(\.\/)+/, ""))); }
  catch { return null; }
}

const types: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", avif: "image/avif", bmp: "image/bmp",
};

function mimeFor(path: string, bytes: Uint8Array): string | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const type = Object.hasOwn(types, ext) ? types[ext] : null;
  const ascii = (offset: number, count: number) => String.fromCharCode(...bytes.subarray(offset, offset + count));
  const valid = type === "image/png" ? [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)
    : type === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : type === "image/webp" ? ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP"
    : type === "image/gif" ? /^GIF8[79]a$/.test(ascii(0, 6))
    : type === "image/avif" ? ascii(4, 4) === "ftyp" && /^(avif|avis)$/.test(ascii(8, 4))
    : type === "image/bmp" ? ascii(0, 2) === "BM" : false;
  return valid && type ? type : null;
}

const attr = (el: Element, name: string) => {
  const value = el.properties[name];
  return typeof value === "string" ? value.trim() : "";
};
const element = (tagName: string, children: Element["children"] = [], properties: Element["properties"] = {}): Element =>
  ({ type: "element", tagName, properties, children });
const words = (value: string) => ({ type: "text" as const, value });
function plain(node: Root | Element): string {
  return node.children.map(child => child.type === "text" ? child.value : child.type === "element" ? plain(child) : "").join("");
}

function collectImages(root: Root | Element, result: Element[] = []): Element[] {
  for (const child of root.children) {
    if (child.type !== "element") continue;
    if (child.tagName === "img") result.push(child);
    else collectImages(child, result);
  }
  return result;
}

const parseHtml = unified().use(rehypeParse);
const parseFragment = unified().use(rehypeParse, { fragment: true });
const serializeHtml = unified().use(rehypeStringify);
const renderImport = (body: Element) => toSummaryHtml(serializeHtml.stringify({ type: "root", children: [element("div", body.children)] }));

/** Local figures stay where the HTML references them. Signed storage URLs are used only as image src. */
export async function importSummaryZip(file: File, options: Options): Promise<ImportedSummaryZip> {
  const { upload, onProgress, signal } = options;
  if (!/\.zip$/i.test(file.name)) throw new Error("Escolha um arquivo .zip.");
  if (file.size > SUMMARY_ZIP_LIMIT_MB * MiB) throw new Error(`O ZIP precisa ter até ${SUMMARY_ZIP_LIMIT_MB} MB.`);
  active(signal);
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); }
  catch { throw new Error("Não foi possível abrir o ZIP. Verifique se o arquivo está íntegro e sem senha."); }
  active(signal);
  const entries = Object.values(zip.files);
  if (entries.length > ENTRY_LIMIT) throw new Error("O ZIP contém arquivos demais para um único resumo.");
  const files = new Map<string, JSZipObject>();
  for (const entry of entries) {
    if (entry.dir) continue;
    const raw = entry.unsafeOriginalName ?? entry.name;
    if (raw.startsWith("__MACOSX/")) continue;
    const path = safePath(raw);
    if (!path || files.has(path)) throw new Error("O ZIP contém caminhos inválidos ou repetidos.");
    files.set(path, entry);
  }
  const candidates = [...files.keys()].filter(path => /(^|\/)resumo\.html$/i.test(path));
  if (candidates.length !== 1) throw new Error("Inclua exatamente um arquivo resumo.html no ZIP.");
  const htmlPath = candidates[0]!;
  const directory = htmlPath.slice(0, htmlPath.lastIndexOf("/") + 1);
  const budget = { left: TOTAL_LIMIT };
  let rawHtml: string;
  try {
    const bytes = await boundedEntry(files.get(htmlPath)!, HTML_LIMIT, budget, signal);
    rawHtml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (err) {
    active(signal);
    throw new Error(err instanceof EntryLimit ? "O resumo.html precisa ter até 2 MB." : "Não foi possível ler o resumo.html em UTF-8.");
  }
  const tree = parseHtml.parse(rawHtml);
  const doc = tree.children.find((node): node is Element => node.type === "element" && node.tagName === "html");
  const body = doc?.children.find((node): node is Element => node.type === "element" && node.tagName === "body");
  const head = doc?.children.find((node): node is Element => node.type === "element" && node.tagName === "head");
  const titleNode = head?.children.find((node): node is Element => node.type === "element" && node.tagName === "title");
  if (!body) throw new Error("O resumo.html está vazio.");
  const heading = body.children.find((node): node is Element => node.type === "element" && node.tagName === "h1");
  const title = ((titleNode && plain(titleNode).trim()) || (heading && plain(heading).trim()) || file.name.replace(/\.zip$/i, "")).slice(0, 180);

  // Associate plain descriptive captions with one figure; rich captions keep
  // their formatting in an ordinary paragraph. Source links remain separate.
  const imageSource = new WeakMap<Element, string>();
  const imageCaption = new WeakMap<Element, string>();
  function normalize(node: Element) {
    const out: Element["children"] = [];
    for (const child of node.children) {
      if (child.type !== "element") { out.push(child); continue; }
      if (["script", "style", "iframe", "object", "embed", "template", "svg", "math"].includes(child.tagName)) continue;
      if (child.tagName === "figure") {
        normalize(child);
        const images = collectImages(child);
        const caption = child.children.find((x): x is Element => x.type === "element" && x.tagName === "figcaption");
        const descriptive = caption?.children.find((x): x is Element =>
          x.type === "element" && x.tagName === "p" && x.properties["dataSummaryImageCaption"] === "true");
        const sourceChildren = caption?.children.filter(x => x !== descriptive) ?? [];
        const link = sourceChildren.find((x): x is Element => x.type === "element" && x.tagName === "a");
        const sourceText = plain(element("figcaption", sourceChildren)).trim();
        const sourceOnly = !!link && /^Fonte\s*:/i.test(sourceText)
          && sourceText.replace(/^Fonte\s*:\s*/i, "") === plain(link).trim();
        if (sourceOnly && link) {
          const source = summaryImageSource(attr(link, "href"));
          if (source) for (const img of images) imageSource.set(img, source);
        }
        const plainCaption = caption && !sourceOnly && !/^Fonte\s*:/i.test(sourceText)
          && caption.children.every(x => x.type === "text") ? plain(caption) : undefined;
        const description = descriptive ? plain(descriptive) : plainCaption;
        const single = images.length === 1 ? images[0] : undefined;
        if (single && description?.trim()) imageCaption.set(single, description.trim());
        if (child.properties["dataSummaryImageWidth"] !== undefined) {
          for (const img of images) img.properties["dataSummaryImageWidth"] = child.properties["dataSummaryImageWidth"];
        }
        out.push(...child.children.filter(x => x.type !== "element" || x.tagName !== "figcaption"));
        if (caption && !(single && imageCaption.has(single))
          && !(sourceOnly && images.length && imageSource.has(images[0]!)) && plain(caption).trim()) {
          out.push(element("p", caption.children));
        }
      } else {
        normalize(child);
        out.push(child);
      }
    }
    node.children = out;
  }
  normalize(body);
  const images = collectImages(body);
  if (images.length > FIGURE_LIMIT) throw new Error(`O resumo pode ter até ${FIGURE_LIMIT} referências a imagens.`);
  const beforeUploads = parseFragment.parse(renderImport(body));
  if (!images.length && !plain(beforeUploads).trim()) throw new Error("O resumo.html não contém texto ou imagens.");

  const pathFor = (img: Element) => {
    const local = relativeImagePath(attr(img, "src"));
    return local ? directory + local : null;
  };
  const pending = [...new Set(images.map(pathFor).filter((path): path is string => !!path && files.has(path)))];
  const uploaded = new Map<string, string>();
  onProgress?.({ done: 0, total: pending.length });
  let done = 0;
  let next = 0;
  // A small pool keeps long documents moving without saturating the browser.
  // The archive budget is shared, and repeated references share one upload.
  async function processImages() {
    while (next < pending.length) {
      active(signal);
      const path = pending[next++]!;
      try {
        if (budget.left > 0 && Object.hasOwn(types, path.split(".").pop()?.toLowerCase() ?? "")) {
          const bytes = await boundedEntry(files.get(path)!, IMAGE_LIMIT, budget, signal);
          const type = mimeFor(path, bytes);
          if (type) {
            active(signal);
            const src = await upload(new Blob([bytes], { type }));
            if (summaryImageUrl(src)) uploaded.set(path, src);
          }
        }
      } catch { active(signal); /* Keep the surrounding document when one figure fails. */ }
      active(signal);
      onProgress?.({ done: ++done, total: pending.length });
    }
  }
  await Promise.all(Array.from({ length: Math.min(pending.length, UPLOAD_PARALLELISM) }, processImages));
  active(signal);

  let placed = 0, missing = 0;
  function replace(node: Element) {
    node.children = node.children.map(child => {
      if (child.type !== "element") return child;
      if (child.tagName !== "img") { replace(child); return child; }
      const original = attr(child, "src");
      const path = pathFor(child);
      const src = (path && uploaded.get(path)) || summaryImageUrl(original);
      const alt = attr(child, "alt");
      const caption = imageCaption.get(child);
      if (!src) {
        missing++;
        const hint = alt || (path && path.split("/").pop()) || `figura ${missing}`;
        const placeholder = element("span", [words(`[Imagem pendente: ${hint.slice(0, 150)}]`)]);
        return caption ? element("div", [placeholder, element("p", [words(caption)])]) : placeholder;
      }
      placed++;
      const img = element("img", [], { src, alt, ...(attr(child, "title") ? { title: attr(child, "title") } : {}) });
      const source = imageSource.get(child);
      const width = child.properties["dataSummaryImageWidth"];
      if (!source && !caption && width === undefined) return img;
      const captionChildren = [
        ...(caption ? [element("p", [words(caption)], { dataSummaryImageCaption: "true" })] : []),
        ...(source ? [words("Fonte: "), element("a", [words(source)], { href: source })] : []),
      ];
      return element("figure", [img, ...(captionChildren.length ? [element("figcaption", captionChildren)] : [])], {
        dataSummaryImage: "true",
        ...(width === undefined ? {} : { dataSummaryImageWidth: width }),
      });
    });
  }
  replace(body);
  return { title, content: renderImport(body), placed, missing };
}
