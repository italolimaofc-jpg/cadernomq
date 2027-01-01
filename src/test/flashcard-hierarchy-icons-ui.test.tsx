import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import { FlashcardHierarchyTree } from "@/components/FlashcardHierarchyTree";
import {
  buildHierarchyIconResolver,
  folderIconTarget,
  deckIconTarget,
} from "@/lib/flashcard-hierarchy-icons";
import { studyIconStorageKey, studyIconTargetKey } from "@/lib/study-icons";
import type { Deck } from "@/lib/flashcards";
import { useState } from "react";
const child: Deck = {
  id: "child",
  name: "Asma",
  area: "Pediatria",
  subject: "Asma",
  description: null,
  created_at: "2027",
  hierarchy_path: ["Curso", "Asma"],
};
it("abrir e salvar o ícone herdado não cria override; escolha própria pode voltar a herdar", () => {
  localStorage.clear();
  localStorage.setItem(
    studyIconStorageKey("a"),
    JSON.stringify({ [studyIconTargetKey(folderIconTarget(["Curso"]))]: "heart" }),
  );
  function Harness() {
    const icons = useStudyIcons("a"),
      [open, setOpen] = useState(true),
      target = deckIconTarget(child);
    const resolver = buildHierarchyIconResolver([child], icons.explicit);
    return (
      <>
        <button onClick={() => setOpen(true)}>Abrir</button>
        <span data-testid="resolved">{resolver.resolveDeck(child)}</span>
        {open && (
          <StudyIconPicker
            target={target}
            current={resolver.resolveDeck(child)}
            ownIcon={icons.explicit(target) ?? null}
            inheritedIcon={resolver.fallbackDeck(child)}
            onSave={(id) => icons.update(target, id)}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  }
  render(<Harness />);
  expect(screen.getByTestId("resolved")).toHaveTextContent("heart");
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(JSON.parse(localStorage.getItem(studyIconStorageKey("a"))!)).not.toHaveProperty(
    studyIconTargetKey(deckIconTarget(child)),
  );
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
  fireEvent.click(screen.getByRole("button", { name: "Pulmões" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(screen.getByTestId("resolved")).toHaveTextContent("lungs");
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
  fireEvent.click(screen.getByRole("button", { name: "Voltar a herdar" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(screen.getByTestId("resolved")).toHaveTextContent("heart");
  expect(JSON.parse(localStorage.getItem(studyIconStorageKey("a"))!)).not.toHaveProperty(
    studyIconTargetKey(deckIconTarget(child)),
  );
  expect(localStorage.getItem(studyIconStorageKey("b"))).toBeNull();
});
it("o ícone editável da pasta é separado da expansão", () => {
  sessionStorage.clear();
  const edit = vi.fn();
  render(
    <FlashcardHierarchyTree
      decks={[child]}
      counters={new Map()}
      haveStats={false}
      filterKey=""
      ownerKey="a"
      renderDeckRow={(deck) => <li key={deck.id}>{deck.name}</li>}
      resolveFolderIcon={() => "heart"}
      onEditFolderIcon={edit}
    />,
  );
  const tree = within(screen.getByRole("list", { name: "Hierarquia de baralhos" }));
  const expand = tree.getByRole("button", { name: "Recolher pasta Curso" });
  const icon = tree.getByRole("button", { name: "Alterar ícone da pasta Curso" });
  expect(icon.querySelector('[data-study-icon="heart"]')).toBeTruthy();
  expect(expand.contains(icon)).toBe(false);
  fireEvent.click(icon);
  expect(edit).toHaveBeenCalledWith(["Curso"], icon);
  expect(expand).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(expand);
  expect(tree.getByRole("button", { name: "Expandir pasta Curso" })).toBeVisible();
});
