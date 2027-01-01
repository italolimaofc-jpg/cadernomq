// @vitest-environment node
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  notebookCoverColors,
  notebookCoverThemes,
  notebookPresetUrl,
  readNotebookPreset,
  type CoverColor,
  type CoverTheme,
} from "@/lib/notebook-cover-presets";

describe("biblioteca de capas", () => {
  const themes = Object.keys(notebookCoverThemes) as CoverTheme[];
  const colors = Object.keys(notebookCoverColors) as CoverColor[];
  const presets = themes.flatMap((theme) => colors.map((color) => ({ theme, color })));

  it("mantém 32 temas e 9 cores", () => {
    expect(themes).toHaveLength(32);
    expect(colors).toHaveLength(9);
    expect(presets).toHaveLength(288);
  });

  it.each(presets)(
    "preserva $theme/$color no percurso de uma imagem armazenada",
    async (preset) => {
      const image = await readFile(`public${notebookPresetUrl(preset)}`);
      expect(image.toString("ascii", 0, 4)).toBe("RIFF");
      expect(image.toString("ascii", 8, 12)).toBe("WEBP");
      expect(image.length).toBeLessThan(48_000);
      expect(readNotebookPreset(`data:image/webp;base64,${image.toString("base64")}`)).toEqual(
        preset,
      );
    },
  );

  it("trata imagens sem metadados e metadados desconhecidos como capas personalizadas", () => {
    expect(readNotebookPreset("data:image/png;base64,cG5n")).toBeNull();
    expect(readNotebookPreset("data:image/webp;base64,invalido!")).toBeNull();
    expect(
      readNotebookPreset(
        `data:image/webp;base64,${btoa('XMP 0000<caderno-cover version="1" theme="desconhecida" color="vinho"/>')}`,
      ),
    ).toBeNull();
  });
});
