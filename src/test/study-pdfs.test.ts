/** @vitest-environment node */
import { expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  isStudyPdfNotInstalled,
  STUDY_PDF_LIMIT,
  suggestPdfTitle,
  validateStudyPdf,
} from "@/lib/study-pdfs";
import { parseStudySearch } from "@/lib/study-navigation";

it("reconhece a aba Arquivos no endereço, sem alterar as rotas existentes", () => {
  expect(parseStudySearch({ secao: "arquivos" }).secao).toBe("arquivos");
  expect(parseStudySearch({ secao: "foo" })).not.toHaveProperty("secao");
  expect(parseStudySearch({ area: "Geral", tab: "resumo" })).toMatchObject({
    area: "Geral",
    tab: "resumo",
  });
});
it("só aceita conteúdo PDF com tamanho e formato permitidos", async () => {
  await expect(
    validateStudyPdf(new File(["%PDF-1.7"], "Aula.pdf", { type: "application/pdf" })),
  ).resolves.toBeUndefined();
  await expect(validateStudyPdf(new File(["%PDF-1.7"], "Aula.PDF"))).resolves.toBeUndefined();
  await expect(
    validateStudyPdf(new File(["falso"], "Falso.pdf", { type: "application/pdf" })),
  ).rejects.toThrow("não parece");
  await expect(
    validateStudyPdf(new File(["%PDF-1.7"], "Falso.html", { type: "text/html" })),
  ).rejects.toThrow("Selecione um arquivo PDF");
  const large = { size: STUDY_PDF_LIMIT + 1 } as File;
  await expect(validateStudyPdf(large)).rejects.toThrow("20 MB");
});
it("não trata erros comuns de rede como migração ausente", () => {
  expect(isStudyPdfNotInstalled({ code: "PGRST205" })).toBe(true);
  expect(isStudyPdfNotInstalled({ code: "500" })).toBe(false);
  expect(suggestPdfTitle("  Endocrino.PDF")).toBe("Endocrino");
  expect(suggestPdfTitle(".pdf")).toBe("Documento sem título");
});
