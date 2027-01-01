import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
const M = vi.hoisted(() => ({ read: vi.fn(), apply: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/flashcard-deck-bulk", () => ({ readBulkDecks: M.read, executeBulkDecks: M.apply }));
vi.mock("@/lib/flashcards", () => ({ refreshFlashcards: M.refresh }));
vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [] }),
}));
vi.mock("@/lib/web-release", () => ({ trackWebWrite: vi.fn() }));
import { FlashcardDeckBulkManager } from "@/components/FlashcardDeckBulkManager";
it("seleciona baralhos filtrados e exige confirmação explícita de exclusão", async () => {
  const rows = Array.from({ length: 53 }, (_, i) => ({
    id: String(i),
    name: "Curso::" + (i === 52 ? "Asma" : "Cardio " + i),
    area: i === 52 ? "Pneumologia" : "Cardiologia",
    subject: "Tema",
    description: null,
  }));
  M.read.mockResolvedValue(rows);
  M.apply.mockResolvedValue({ confirmed: ["52"], remaining: [] });
  render(<FlashcardDeckBulkManager owner="dono" onClose={vi.fn()} />);
  await screen.findByText("53 encontrados · 0 selecionados");
  fireEvent.change(screen.getByPlaceholderText("Nome do baralho…"), { target: { value: "Asma" } });
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos" }));
  expect(screen.getByText("1 encontrados · 1 selecionados")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Excluir selecionados" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(dialog.getByText(/TODOS os cartões/)).toBeVisible();
  expect(M.apply).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
  expect(M.apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Excluir selecionados" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: "Excluir definitivamente",
    }),
  );
  await waitFor(() =>
    expect(M.apply).toHaveBeenCalledWith(
      "dono",
      [rows[52]],
      { kind: "delete" },
      expect.objectContaining({ signal: expect.anything() }),
    ),
  );
});
