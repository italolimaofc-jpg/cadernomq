import { describe, expect, it } from "vitest";
import {
  decodeStudyIcons,
  defaultStudyIcon,
  studyIconStorageKey,
  studyIconTargetKey,
} from "@/lib/study-icons";

describe("ícones da Área de Estudo", () => {
  it("atribui ícones clínicos previsíveis e usa o ícone da área como alternativa", () => {
    expect(defaultStudyIcon({ area: "Ginecologia" })).toBe("women");
    expect(defaultStudyIcon({ area: "Pediatria", subject: "Imunização" })).toBe("vaccine");
    expect(defaultStudyIcon({ area: "Neurologia", subject: "Assunto novo" })).toBe("brain");
    expect(defaultStudyIcon({ area: "Sem vínculo" })).toBe("folder");
  });
  it("não confunde área e assunto nem nomes iguais em áreas diferentes", () => {
    expect(studyIconTargetKey({ area: "Pediatria" })).not.toBe(
      studyIconTargetKey({ area: "Pediatria", subject: "Pediatria" }),
    );
    expect(studyIconTargetKey({ area: "Pediatria", subject: "Asma" })).not.toBe(
      studyIconTargetKey({ area: "Pneumologia", subject: "Asma" }),
    );
    expect(studyIconStorageKey("a")).not.toBe(studyIconStorageKey("b"));
  });
  it("ignora dados inválidos e ícones fora da paleta", () => {
    expect(decodeStudyIcons(null)).toEqual({});
    expect(decodeStudyIcons("{inválido")).toEqual({});
    expect(decodeStudyIcons('{"um":"eye","dois":"toString","tres":2}')).toEqual({ um: "eye" });
  });
});

it("isola os ícones dos kits das áreas e usa identificadores estáveis", () => {
  const target = { kitId: "abc", title: "Pediatria" };
  expect(defaultStudyIcon(target)).toBe("kit");
  expect(studyIconTargetKey(target)).not.toBe(studyIconTargetKey({ area: "Pediatria" }));
  expect(studyIconTargetKey(target)).not.toBe(studyIconTargetKey({ ...target, kitId: "def" }));
  expect(studyIconTargetKey(target)).toBe(studyIconTargetKey({ ...target, title: "Novo título" }));
});

it("isola ícones por baralho, kit, área e preserva a preferência ao renomear", () => {
  const deck = { deckId: "abc", title: "Pediatria" };
  expect(defaultStudyIcon(deck)).toBe("deck");
  expect(studyIconTargetKey(deck)).toBe("deck:abc");
  expect(studyIconTargetKey(deck)).not.toBe(studyIconTargetKey({ kitId: "abc", title: "Pediatria" }));
  expect(studyIconTargetKey(deck)).not.toBe(studyIconTargetKey({ area: "Pediatria" }));
  expect(studyIconTargetKey(deck)).not.toBe(studyIconTargetKey({ ...deck, deckId: "def" }));
  expect(studyIconTargetKey(deck)).toBe(studyIconTargetKey({ ...deck, title: "Renomeado" }));
});
