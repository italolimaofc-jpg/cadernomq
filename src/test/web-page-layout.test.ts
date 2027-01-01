import { describe, expect, it } from "vitest";
import { usesCatalogShell } from "@/lib/web-page-layout";

describe("web catalogue shell", () => {
  it.each(["/", "/painel", "/banco-publico", "/meu-banco", "/caderno", "/caderno/abc",
    "/area-estudo", "/area-estudo/pediatria", "/flashcards", "/flashcards/", "/flashcards/baralho-123",
    "/comunidade", "/erros", "/simulado"])("mantém largura de catálogo em %s", path => {
      expect(usesCatalogShell(path)).toBe(true);
    });
  it.each(["/flashcards/estudar/baralho-123", "/flashcards/novo", "/flashcards/ia/",
    "/auth/callback", "/privacidade", "/perfil"])("mantém a largura focal em %s", path => {
      expect(usesCatalogShell(path)).toBe(false);
    });
});