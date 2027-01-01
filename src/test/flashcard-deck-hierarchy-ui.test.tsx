import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { FlashcardHierarchyTree } from "@/components/FlashcardHierarchyTree";
import type { Deck } from "@/lib/flashcards";
const decks: Deck[] = [
  {
    id: "1",
    name: "Asma",
    area: "Pediatria",
    subject: "Asma",
    description: null,
    created_at: "2027",
    hierarchy_path: ["Caderno organizado v1", "Pediatria", "Asma", "Avicena", "Clínica", "Asma"],
  },
  {
    id: "2",
    name: "Asma",
    area: "Pneumologia",
    subject: "Geral",
    description: null,
    created_at: "2027",
    hierarchy_path: [
      "Caderno organizado v1",
      "Pneumologia",
      "Geral",
      "Avicena",
      "Clínica",
      "[Caderno origem 42]",
      "Asma",
    ],
  },
  {
    id: "3",
    name: "Meu baralho",
    area: "Geral",
    subject: "Geral",
    description: null,
    created_at: "2027",
  },
];
const renderRow = (d: Deck, depth: number) => (
  <li key={d.id} data-depth={depth}>
    <button>
      {d.name} — {d.area}
    </button>
  </li>
);
it("abre pastas, preserva dois cartões de importações diferentes e mantém expansão após retornar", () => {
  sessionStorage.clear();
  const props = {
    decks,
    counters: new Map(),
    haveStats: true,
    ownerKey: "teste",
    filterKey: "",
    renderDeckRow: renderRow,
  };
  const view = render(<FlashcardHierarchyTree {...props} />);
  const list = within(screen.getByRole("list", { name: "Hierarquia de baralhos" }));
  expect(list.getByRole("button", { name: "Meu baralho — Geral" })).toBeVisible();
  fireEvent.click(list.getByRole("button", { name: "Expandir pasta Clínica" }));
  fireEvent.click(list.getByRole("button", { name: "Expandir pasta Asma" }));
  expect(list.getByRole("button", { name: "Asma — Pediatria" })).toBeVisible();
  expect(list.getByRole("button", { name: "Asma — Pneumologia" })).toBeVisible();
  expect(screen.queryByText("Caderno organizado v1")).not.toBeInTheDocument();
  view.unmount();
  render(<FlashcardHierarchyTree {...props} />);
  expect(screen.getByRole("button", { name: "Asma — Pediatria" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Recolher tudo" }));
  expect(screen.queryByRole("button", { name: "Asma — Pediatria" })).not.toBeInTheDocument();
});
