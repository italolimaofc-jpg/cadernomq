import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { FilteredQuestionNav } from "@/components/FilteredQuestionNav";

it("mantém os dois atalhos sob a grade e remove o campo de salto no site", () => {
  const onPick = vi.fn();
  render(
    <FilteredQuestionNav
      entries={[
        { id: "done", correct: true },
        { id: "pending", correct: undefined },
        { id: "unanswered", correct: undefined },
        { id: "wrong", correct: false },
      ]}
      current={null}
      pending={new Set(["pending"])}
      onPick={onPick}
    />,
  );
  expect(screen.queryByLabelText("Ir para questão")).not.toBeInTheDocument();
  const grid = screen.getByRole("group", { name: "Navegar para uma questão" });
  const shortcuts = screen.getByRole("group", { name: "Atalhos de navegação" });
  expect(grid.nextElementSibling).toBe(shortcuts);
  fireEvent.click(screen.getByRole("button", { name: "Primeira sem resposta" }));
  fireEvent.click(screen.getByRole("button", { name: "Primeira errada" }));
  expect(onPick.mock.calls).toEqual([
    ["unanswered", 2],
    ["wrong", 3],
  ]);
});
