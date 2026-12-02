import { pdfToText } from "./pdf";
import type { Provider } from "./byok";
export const PDF_BATCH_PAGES = 25;
export const PDF_BASE64_LIMIT = 18_000_000;
export function splitPdfText(text: string): { text: string; pageOffset: number }[] {
  const pages = text.split(/(?=\[\[PÁGINA \d+\]\])/).filter((p) => p.trim());
  const out: { text: string; pageOffset: number }[] = [];
  let current = "", offset = 0, count = 0;
  for (const page of pages) {
    if (page.length > 200_000) throw new Error("Uma página excede o limite de texto. Divida o conteúdo antes de importar.");
    if (count >= PDF_BATCH_PAGES || current.length + page.length > 200_000) { out.push({ text: current, pageOffset: offset }); current = ""; count = 0; }
    if (!current) offset = Math.max(0, Number(page.match(/\[\[PÁGINA (\d+)\]\]/)?.[1] ?? 1) - 1);
    current += page; count++;
  }
  if (current) out.push({ text: current, pageOffset: offset });
  return out;
}
export async function questionPdfBatches(file: File, provider: Provider | undefined, onProgress: (p: number) => void): Promise<{ text: string; pageOffset: number; pdfBase64?: string }[]> {
  const text = await pdfToText(file, onProgress);
  const hasText = text.replace(/\[\[PÁGINA \d+\]\]/g, "").trim().length >= 20;
  if (provider !== "gemini") {
    if (!hasText) throw new Error("Este PDF é imagem. Use o Gemini como provedor ou o prompt externo.");
    return splitPdfText(text);
  }
  const { PDFDocument } = await import("pdf-lib");
  const source = await PDFDocument.load(await file.arrayBuffer());
  const pages = text.split(/(?=\[\[PÁGINA \d+\]\])/).filter((p) => p.trim());
  const out: { text: string; pageOffset: number; pdfBase64: string }[] = [];
  for (let start = 0; start < source.getPageCount();) {
    let end = Math.min(start + PDF_BATCH_PAGES, source.getPageCount());
    while (true) {
      const part = await PDFDocument.create();
      const copied = await part.copyPages(source, Array.from({ length: end - start }, (_, i) => start + i));
      copied.forEach((p) => part.addPage(p));
      const pdfBase64 = await part.saveAsBase64();
      const chunkText = pages.slice(start, end).join("");
      if (pdfBase64.length <= PDF_BASE64_LIMIT && chunkText.length <= 200_000) { out.push({ text: chunkText, pageOffset: start, pdfBase64 }); break; }
      if (end - start <= 1) throw new Error("Uma página é grande demais para o envio. Comprima o PDF e tente novamente.");
      end = start + Math.ceil((end - start) / 2);
    }
    start = end;
  }
  return out;
}
