// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  coverGalleryAreas,
  coverGalleryRows,
  coverManifest,
  coverTintOpacity,
  galleryCoverUrl,
  galleryTextIsDark,
  resolveCoverArea,
} from "@/lib/summary-covers";

const root = new URL("../../public/summary-cover-gallery/v1/", import.meta.url);
function webpDimensions(data: Buffer): [number, number] {
  expect(data.toString("ascii", 0, 4)).toBe("RIFF");
  expect(data.toString("ascii", 8, 12)).toBe("WEBP");
  let offset = 12;
  while (offset + 8 <= data.length) {
    const kind = data.toString("ascii", offset, offset + 4),
      size = data.readUInt32LE(offset + 4),
      start = offset + 8;
    if (kind === "VP8X")
      return [1 + data.readUIntLE(start + 4, 3), 1 + data.readUIntLE(start + 7, 3)];
    if (kind === "VP8 ")
      return [data.readUInt16LE(start + 6) & 0x3fff, data.readUInt16LE(start + 8) & 0x3fff];
    if (kind === "VP8L") {
      const packed = data.readUInt32LE(start + 1);
      return [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
    }
    offset = start + size + (size % 2);
  }
  throw new Error("Missing WebP image header");
}
describe("universal cover gallery catalog", () => {
  it("contains exactly 560 unique real WebP files, all 768×480 and ≤300 KiB", () => {
    expect(coverGalleryAreas.map((a) => a.name).sort()).toEqual(
      Object.keys(coverManifest.areas).sort(),
    );
    expect(readdirSync(root).sort()).toEqual(coverGalleryAreas.map((a) => a.slug).sort());
    const digests = new Set<string>();
    for (const area of coverGalleryAreas) {
      const entries = readdirSync(new URL(area.slug + "/", root));
      expect(entries).toHaveLength(10);
      for (let i = 1; i <= 10; i++) {
        const file = String(i).padStart(2, "0") + ".webp";
        expect(entries).toContain(file);
        const bytes = readFileSync(new URL(area.slug + "/" + file, root));
        expect(bytes.length).toBeLessThanOrEqual(307200);
        expect(webpDimensions(bytes)).toEqual([768, 480]);
        digests.add(createHash("sha256").update(bytes).digest("hex"));
      }
    }
    expect(digests.size).toBe(560);
  });
  it("starts with own area, sorts remaining localized, filters accents, and falls back for unknown areas", () => {
    const rows = coverGalleryRows("Ginecologia", "");
    expect(rows).toHaveLength(56);
    expect(rows[0]?.name).toBe("Ginecologia");
    expect(rows.slice(1).map((a) => a.name)).toEqual(
      rows
        .slice(1)
        .map((a) => a.name)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    );
    expect(coverGalleryRows("Cardiologia", "etica medica").map((a) => a.name)).toEqual([
      "Ética Médica",
    ]);
    expect(coverGalleryRows("Cardiologia", "  cirurgia de cabeca  ")[0]?.slug).toBe(
      "cirurgia_cabeca_e_pescoco",
    );
    expect(galleryCoverUrl("Cardiologia", 10, "urologia")).toBe(
      "/summary-cover-gallery/v1/urologia/10.webp",
    );
    expect(galleryCoverUrl("Cardiologia", 1, "../x")).toBe(
      "/summary-cover-gallery/v1/cardiologia/01.webp",
    );
    expect(galleryCoverUrl("Área futura", 1, null)).toBeNull();
    expect(resolveCoverArea("Área futura", "urologia")).toBe("urologia");
    expect(galleryCoverUrl("Cardiologia", 0, null)).toBeNull();
  });
  it("original and every tint remain independent of the design; title appearance is deterministic", () => {
    expect(coverTintOpacity).toBe(0.28);
    for (const area of coverGalleryAreas)
      for (let d = 1; d <= 10; d++) {
        const path = galleryCoverUrl(area.name, d);
        for (let t = 1; t <= 10; t++) {
          expect(typeof galleryTextIsDark(area.name, d, null, t, false)).toBe("boolean");
          expect(galleryTextIsDark(area.name, d, null, t, true)).toBe(
            galleryTextIsDark(area.name, d, null, 1, true),
          );
          expect(galleryCoverUrl(area.name, d)).toBe(path);
        }
      }
  });
});
