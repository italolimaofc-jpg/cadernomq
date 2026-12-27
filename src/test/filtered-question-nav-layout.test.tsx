import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { canShowFilteredQuestionNav, FilteredQuestionNav } from "@/components/FilteredQuestionNav";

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

it("só permite o painel abaixo de 50 mil com contagem confirmada", () => {
  expect(canShowFilteredQuestionNav(49_999, true)).toBe(true);
  expect(canShowFilteredQuestionNav(50_000, true)).toBe(false);
  expect(canShowFilteredQuestionNav(101_723, true)).toBe(false);
  expect(canShowFilteredQuestionNav(0, false)).toBe(false);
  expect(canShowFilteredQuestionNav(Number.NaN, true)).toBe(false);
});
