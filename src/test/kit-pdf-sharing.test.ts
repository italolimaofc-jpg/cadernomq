/** @vitest-environment node */
import { beforeEach, expect, it, vi } from "vitest";
import { listImportedKitPdfs, shareKitWithPdfs } from "@/lib/kit-pdf-sharing";
import type { StudyPdf } from "@/lib/study-pdfs";

const M = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(),
  upload: vi.fn(),
  storage: vi.fn(),
  read: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: M.getSession },
    storage: { from: M.storage },
    rpc: M.rpc,
  },
}));
vi.mock("@/lib/study-pdfs", () => ({ STUDY_PDF_LIMIT: 20 * 1024 * 1024, readStudyPdf: M.read }));
const record = (id: string): StudyPdf => ({
  id,
  user_id: "autora",
  title: "PDF " + id,
  area: null,
  subject: null,
  size_bytes: 100,
  ready: true,
  last_page: 12,
  created_at: "2026",
});
beforeEach(() => {
  vi.resetAllMocks();
  M.getSession.mockResolvedValue({ data: { session: { user: { id: "autora" } } } });
  M.storage.mockReturnValue({ upload: M.upload });
  M.upload.mockResolvedValue({ error: null });
  M.read.mockResolvedValue(new File(["%PDF"], "arquivo.pdf", { type: "application/pdf" }));
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "prepare_study_kit_pdfs")
      return {
        data: {
          bundle_id: "lote",
          files: [
            { id: "snapshot-a", source_id: "a", title: "A", size_bytes: 100, path: "uuid/a.pdf" },
            {
              id: "snapshot-b",
              source_id: "b",
              title: "B",
              size_bytes: 100,
              path: "uuid/b.pdf",
              uploaded: true,
            },
          ],
        },
        error: null,
      };
    if (name === "share_study_kit_with_pdfs") return { data: "edicao", error: null };
    return { data: [], error: null };
  });
});
it("prepara só os selecionados, não reenvia cópia já pronta e publica depois", async () => {
  await expect(
    shareKitWithPdfs("autora", "kit", "link", [record("b"), record("a")], "request"),
  ).resolves.toBe("edicao");
  expect(M.rpc).toHaveBeenNthCalledWith(1, "prepare_study_kit_pdfs", {
    p_kit_id: "kit",
    p_pdf_ids: ["a", "b"],
    p_request_id: "request",
  });
  expect(M.read).toHaveBeenCalledTimes(1);
  expect(M.storage).toHaveBeenCalledWith("caderno-shared-kit-pdfs");
  expect(M.upload).toHaveBeenCalledWith("uuid/a.pdf", expect.any(File), {
    contentType: "application/pdf",
    cacheControl: "0",
    upsert: false,
  });
  expect(M.rpc).toHaveBeenNthCalledWith(2, "share_study_kit_with_pdfs", {
    p_kit_id: "kit",
    p_visibility: "link",
    p_bundle_id: "lote",
  });
});
it("não publica quando a cópia falha nem quando a conta mudou", async () => {
  M.upload.mockResolvedValueOnce({ error: { statusCode: "503" } });
  await expect(
    shareKitWithPdfs("autora", "kit", "community", [record("a"), record("b")], "request"),
  ).rejects.toThrow();
  expect(M.rpc.mock.calls.map(([name]) => name)).toEqual(["prepare_study_kit_pdfs"]);
  M.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "outra" } } } });
  await expect(shareKitWithPdfs("autora", "kit", "link", [record("a")], "request")).rejects.toThrow(
    "sessão mudou",
  );
  expect(M.rpc).toHaveBeenCalledTimes(1);
});
it("suporta kit recebido sem arquivos acessíveis ou ambiente sem esta migração", async () => {
  await expect(listImportedKitPdfs("autora", "kit")).resolves.toEqual([]);
  M.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  await expect(listImportedKitPdfs("autora", "kit")).resolves.toEqual([]);
});
