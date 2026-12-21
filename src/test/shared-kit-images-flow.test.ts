import { afterEach, expect, it, vi } from "vitest";
import { shareStudyKit } from "@/lib/shared-kit-images";
import type { StudyKit } from "@/lib/study-kits";

const calls = vi.hoisted(() => ({ read: vi.fn(), download: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ in: calls.read }) }) }),
    storage: { from: () => ({ download: calls.download }) },
  },
}));
vi.mock("@/lib/study-kits", () => ({ kitRpc: calls.rpc }));
const kit = { id: "kit", items: [{ kind: "summary", id: "resumo", available: true }] } as StudyKit;
const owner = "conta";
const webp = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
const privateSrc =
  "https://project.lovable.cloud/storage/v1/object/sign/question-images/conta/img.png?token=expirado";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("busca a imagem com a sessão pela pasta do dono, publica cópia e não transmite o token", async () => {
  calls.read.mockResolvedValue({
    data: [{ title: "Caso", content: '<img src="' + privateSrc + '">' }],
  });
  calls.download.mockResolvedValue({ data: new Blob(["raster de teste"], { type: "image/png" }) });
  calls.rpc.mockResolvedValue("edicao");
  const bytes = Uint8Array.from(atob(webp), (char) => char.charCodeAt(0));
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
    cb(new Blob([bytes], { type: "image/webp" })),
  );
  const progress = vi.fn();
  expect(await shareStudyKit(kit, owner, "community", progress)).toBe("edicao");
  expect(calls.download).toHaveBeenCalledExactlyOnceWith("conta/img.png");
  expect(calls.rpc).toHaveBeenCalledExactlyOnceWith("study_kit_share_with_images", {
    p_id: kit.id,
    p_visibility: "community",
    p_images: { "conta/img.png": "data:image/webp;base64," + webp },
  });
  expect(progress).toHaveBeenLastCalledWith({ done: 1, total: 1 });
});

it("se o original não puder ser lido, não publica uma edição incompleta", async () => {
  calls.read.mockResolvedValue({
    data: [{ title: "Caso", content: '<img src="' + privateSrc + '">' }],
  });
  calls.download.mockResolvedValue({ error: { message: "not found" } });
  await expect(shareStudyKit(kit, owner, "link", vi.fn())).rejects.toThrow("Caso");
  expect(calls.rpc).not.toHaveBeenCalled();
});

it("não busca arquivos quando o resumo usa só mídia pública", async () => {
  calls.read.mockResolvedValue({
    data: [{ title: "Caso", content: '<img src="https://example.org/img.png">' }],
  });
  await shareStudyKit(kit, owner, "link", vi.fn());
  expect(calls.download).not.toHaveBeenCalled();
  expect(calls.rpc).toHaveBeenCalledExactlyOnceWith("study_kit_share", {
    p_id: kit.id,
    p_visibility: "link",
  });
});
