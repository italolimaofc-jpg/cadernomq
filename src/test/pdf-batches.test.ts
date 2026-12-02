import { PDFDocument } from "pdf-lib";
import { beforeEach, expect, it, vi } from "vitest";
const { pdfToText } = vi.hoisted(() => ({ pdfToText: vi.fn() }));
vi.mock("@/lib/pdf", () => ({ pdfToText }));
import { questionPdfBatches } from "@/lib/pdf-batches";
beforeEach(() => vi.clearAllMocks());
it("envia PDFs escaneados ao Gemini com até 25 páginas por lote", async () => {
  const source = await PDFDocument.create();
  for (let i = 0; i < 26; i++) source.addPage();
  const bytes = await source.save();
  const file = { arrayBuffer: async () => bytes.buffer } as File;
  pdfToText.mockResolvedValue(Array.from({ length: 26 }, (_, i) => `[[PÁGINA ${i + 1}]]\n\n`).join(""));
  const batches = await questionPdfBatches(file, "gemini", () => {});
  expect(batches.map((b) => b.pageOffset)).toEqual([0, 25]);
  const counts: number[] = [];
  for (const batch of batches) {
    expect(batch.pdfBase64).toBeDefined();
    if (!batch.pdfBase64) throw new Error("PDF ausente");
    counts.push((await PDFDocument.load(batch.pdfBase64)).getPageCount());
  }
  expect(counts).toEqual([25, 1]);
});
it("não envia PDF escaneado a provedor que só recebe texto", async () => {
  pdfToText.mockResolvedValue("[[PÁGINA 1]]\n\n");
  await expect(questionPdfBatches({} as File, "groq", () => {})).rejects.toThrow("Este PDF é imagem");
});