import { expect, it } from "vitest";
import { isSharedKitWebp } from "@/lib/shared-kit-image-format";
import { ownedKitImagePath } from "@/lib/shared-kit-images";
import { toSummaryHtml } from "@/lib/summary-content";

const webp = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";

it("usa apenas o caminho do acervo do dono, sem a assinatura da URL", () => {
  const url =
    "https://project.lovable.cloud/storage/v1/object/sign/question-images/conta/imagem.png?token=expirado";
  expect(ownedKitImagePath(url, "conta")).toBe("conta/imagem.png");
  expect(ownedKitImagePath(url, "outra")).toBeNull();
  expect(ownedKitImagePath(url.replace("/conta/", "/conta/%2e%2e/"), "conta")).toBeNull();
});

it("preserva cópias WebP no resumo, sem aceitar tipos data arbitrários", () => {
  expect(isSharedKitWebp(webp)).toBe(true);
  expect(isSharedKitWebp("data:image/webp;base64,QUFBQUFBQUFBQUFBQUFBQUFBQUFB")).toBe(false);
  expect(toSummaryHtml('<img src="' + webp + '" alt="Imagem compartilhada">')).toContain(webp);
  expect(toSummaryHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=">')).not.toContain("data:");
});
