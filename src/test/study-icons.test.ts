import { describe, expect, it } from "vitest";
import {
  STUDY_ICONS,
  STUDY_ICON_GROUPS,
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

it("preserva os identificadores existentes e oferece 146 novos ícones sem colisão", () => {
  expect(Object.keys(STUDY_ICONS)).toHaveLength(171);
  const previous = ["book", "clinical", "heart", "baby", "women", "brain", "blood", "surgery", "bone", "skin", "breathing", "eye", "body", "lab", "microscope", "genetics", "tests", "vaccine", "medicines", "prevention", "emergency", "protocol", "folder", "kit", "deck"];
  for (const id of previous) expect(Object.hasOwn(STUDY_ICONS, id)).toBe(true);
  expect(decodeStudyIcons('{"a":"hospital","b":"timer","c":"favorite"}')).toEqual({
    a: "hospital", b: "timer", c: "favorite",
  });
});

it("agrupa todos os 171 ícones exatamente uma vez", () => {
  const grouped = STUDY_ICON_GROUPS.flatMap(group => group.ids);
  expect(grouped).toHaveLength(171);
  expect(new Set(grouped)).toEqual(new Set(Object.keys(STUDY_ICONS)));
});

it("isola as preferências de cadernos sem alterar o padrão", () => {
  const target = { notebookId: "abc", title: "Caderno" };
  expect(defaultStudyIcon(target)).toBe("book");
  expect(studyIconTargetKey(target)).toBe("notebook:abc");
  expect(studyIconTargetKey(target)).not.toBe(studyIconTargetKey({ kitId: "abc", title: "Caderno" }));
  expect(studyIconTargetKey(target)).not.toBe(studyIconTargetKey({ deckId: "abc", title: "Caderno" }));
});

it("mantém 71 gravuras e laços com caminho próprio e sem colisão", () => {
  const entries=Object.entries(STUDY_ICONS).filter(([,icon])=>"image" in icon);
  expect(entries).toHaveLength(71);
  for(const [id,icon] of entries) {
    if(!("image" in icon)) throw new Error("Catálogo inválido");
    expect(icon.image).toEqual("/study-icons/"+(id.startsWith("ribbon_")?"campaigns/":"anatomy/")+id+".webp");
  }
  expect(decodeStudyIcons('{"a":"lungs","b":"heart_anatomical","c":"gestante"}')).toEqual({a:"lungs",b:"heart_anatomical",c:"gestante"});
});