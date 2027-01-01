import { expect, it } from "vitest";
import {
  buildHierarchyIconResolver,
  folderIconTarget,
  deckIconTarget,
} from "@/lib/flashcard-hierarchy-icons";
import { studyIconTargetKey, type StudyIconId, type StudyIconTarget } from "@/lib/study-icons";
import type { Deck } from "@/lib/flashcards";
const d = (id: string, path: string[], area = "Geral"): Deck => ({
  id,
  name: path.at(-1)!,
  hierarchy_path: path,
  area,
  subject: "Geral",
  description: null,
  created_at: "2027",
});
it("herda o ícone da mãe real ou da pasta mais próxima, sem sobrescrever escolhas das filhas", () => {
  const mother = d("m", ["Curso"]),
    child = d("a", ["Curso", "Clínica", "Asma"]),
    sibling = d("b", ["Curso", "Cirurgia"]);
  const prefs = new Map<string, StudyIconId>();
  const set = (target: StudyIconTarget, id: StudyIconId) =>
    prefs.set(studyIconTargetKey(target), id);
  const resolver = buildHierarchyIconResolver([mother, child, sibling], (target) =>
    prefs.get(studyIconTargetKey(target)),
  );
  set(deckIconTarget(mother), "clinical");
  expect(resolver.resolveFolder(["Curso"])).toBe("clinical");
  expect(resolver.resolveDeck(child)).toBe("clinical");
  expect(resolver.resolveDeck(sibling)).toBe("clinical");
  set(folderIconTarget(["Curso", "Clínica"]), "heart");
  expect(resolver.resolveDeck(child)).toBe("heart");
  expect(resolver.resolveDeck(sibling)).toBe("clinical");
  set(deckIconTarget(child), "brain");
  expect(resolver.resolveDeck(child)).toBe("brain");
  expect(resolver.fallbackDeck(child)).toBe("heart");
  prefs.delete(studyIconTargetKey(deckIconTarget(child)));
  expect(resolver.resolveDeck(child)).toBe("heart");
  set(folderIconTarget(["Curso"]), "lungs");
  expect(resolver.resolveFolder(["Curso"])).toBe("lungs");
  expect(resolver.resolveDeck(sibling)).toBe("lungs");
  expect(resolver.resolveDeck(mother)).toBe("clinical");
});
it("mantém identidades distintas para caminhos iguais em grupos classificados e não herda do irmão", () => {
  const path = ["Caderno organizado v1", "Pediatria", "Asma", "Curso", "Asma"];
  const first = d("a", path, "Pediatria"),
    second = d(
      "b",
      ["Caderno organizado v1", "Pneumologia", "Geral", "Curso", "[Caderno origem 1]", "Asma"],
      "Pneumologia",
    );
  const sub = d("c", ["Curso", "Asma", "Detalhes"]);
  const prefs = new Map<string, StudyIconId>([
    [studyIconTargetKey(deckIconTarget(first)), "heart"],
  ]);
  const resolver = buildHierarchyIconResolver([first, second, sub], (target) =>
    prefs.get(studyIconTargetKey(target)),
  );
  expect(resolver.resolveDeck(first)).toBe("heart");
  expect(resolver.resolveDeck(second)).toBe("lungs");
  expect(resolver.resolveDeck(sub)).toBe("lungs");
  prefs.set(studyIconTargetKey(folderIconTarget(["Curso", "Asma"])), "lungs");
  expect(resolver.resolveDeck(first)).toBe("heart");
  expect(resolver.resolveDeck(second)).toBe("lungs");
  expect(resolver.resolveDeck(sub)).toBe("lungs");
  expect(studyIconTargetKey(folderIconTarget(["Curso", "Asma"]))).not.toBe(
    studyIconTargetKey({ area: "Curso", subject: "Asma" }),
  );
});

it("uses semantic defaults from deck metadata and virtual folder consensus, without persisting overrides",()=>{
  const renal=d("renal",["Medicina","Curso Renal","Lesão renal aguda"],"Nefrologia");
  const asthma=d("asthma",["Medicina","Curso Pediátrico","Asma"],"Pediatria");
  const other=d("p","Medicina/Curso Pediátrico/Revisão".split("/"),"Pediatria");
  const cardiac=d("cardio",["Medicina","Curso Cardio","Arritmias"],"Cardiologia");
  const prefs=new Map<string,StudyIconId>();
  const resolver=buildHierarchyIconResolver([renal,asthma,other,cardiac],target=>prefs.get(studyIconTargetKey(target)));
  expect(resolver.resolveDeck(renal)).toBe("kidneys");
  expect(resolver.resolveDeck(asthma)).toBe("lungs");
  expect(resolver.resolveDeck(cardiac)).toBe("heart_anatomical");
  expect(resolver.resolveFolder(["Medicina"])).toBe("folder");
  expect(resolver.resolveFolder(["Medicina","Curso Pediátrico"])).toBe("baby");
  expect(resolver.resolveFolder(["Medicina","Curso Renal"])).toBe("kidneys");
  expect(prefs.size).toBe(0);
  prefs.set(studyIconTargetKey(folderIconTarget(["Medicina","Curso Pediátrico"])),"brain");
  expect(resolver.resolveDeck(asthma)).toBe("brain");
  prefs.set(studyIconTargetKey(deckIconTarget(asthma)),"lungs");
  expect(resolver.resolveDeck(asthma)).toBe("lungs");
});