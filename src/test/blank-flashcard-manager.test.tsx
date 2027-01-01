import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BlankFlashcardManager } from "@/components/BlankFlashcardManager";
const M = vi.hoisted(() => ({ read: vi.fn(), remove: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/flashcard-bulk", async (original) => ({
  ...(await original<object>()),
  readBlankFlashcards: M.read,
  deleteBlankFlashcards: M.remove,
}));
vi.mock("@/lib/flashcards", () => ({ refreshFlashcards: M.refresh }));
it("revisa e seleciona todos os cartões com lacunas de vários baralhos, exigindo confirmação da exclusão", async () => {
  const rows = Array.from({ length: 53 }, (_, i) => ({
    id: String(i),
    deckId: i % 2 ? "a" : "b",
    deckName: i % 2 ? "Curso::Pediatria" : "Curso::Clínica",
    excerpt: "Frente [...] " + i,
  }));
  M.read.mockResolvedValue(rows);
  M.remove.mockResolvedValue({ confirmed: rows.map((r) => r.id), remaining: [] });
  M.refresh.mockResolvedValue(undefined);
  render(<BlankFlashcardManager owner="dono" onClose={vi.fn()} />);
  await screen.findByText("53 cartões · 2 baralhos");
  expect(screen.getAllByRole("checkbox")).toHaveLength(50);
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos os 53" }));
  expect(screen.getByText("53 selecionados · 2 baralhos")).toBeVisible();
  expect(M.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Excluir 53 selecionados" }));
  const confirm = within(await screen.findByRole("alertdialog"));
  expect(confirm.getByText("Excluir 53 cartões com lacunas?")).toBeVisible();
  expect(M.remove).not.toHaveBeenCalled();
  fireEvent.click(confirm.getByRole("button", { name: "Cancelar" }));
  expect(M.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Excluir 53 selecionados" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: "Confirmar exclusão",
    }),
  );
  await waitFor(() =>
    expect(M.remove).toHaveBeenCalledWith(
      "dono",
      rows,
      expect.objectContaining({ signal: expect.anything() }),
    ),
  );
  expect(await screen.findByText("53 de 53 cartões excluídos e confirmados.")).toBeVisible();
});
