import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SummarySelectionCard } from "@/components/SummarySelectionCard";
import { handleNativeBack } from "@/lib/native-back";

const mock = vi.hoisted(() => ({
  addCards: vi.fn().mockResolvedValue([]),
  createDeck: vi.fn().mockResolvedValue({ id: "deck-new" }),
}));
vi.mock("@/lib/flashcards", () => ({
  useFlashcards: () => ({
    decks: [{ id: "deck-1", name: "Crescimento", area: "Pediatria", subject: "Crescimento" }],
    createDeck: mock.createDeck,
    addCards: mock.addCards,
  }),
}));

let editor: Editor;
beforeEach(() => {
  vi.clearAllMocks();
  editor = new Editor({ content: "<p>Altura ao longo do tempo.</p>", extensions: [StarterKit] });
});
afterEach(() => { cleanup(); editor.destroy(); });

it("ativa pela seleção, preenche só o verso e salva no baralho após confirmação", async () => {
  render(<SummarySelectionCard editor={editor} area="Pediatria" subject="Crescimento" />);
  const button = screen.getByRole("button", { name: "Criar flashcard" });
  expect(button).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  act(() => { editor.commands.setTextSelection({ from: 1, to: 7 }); });
  expect(button).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(button);

  const dialog = screen.getByRole("dialog", { name: "Criar flashcard" });
  const front = within(dialog).getByRole("textbox", { name: "Frente" });
  expect(front).toHaveValue("");
  expect(within(dialog).getByRole("textbox", { name: "Verso" })).toHaveValue("Altura");
  expect(within(dialog).getByRole("combobox", { name: "Baralho" })).toHaveValue("deck-1");
  expect(mock.createDeck).not.toHaveBeenCalled();
  expect(mock.addCards).not.toHaveBeenCalled();
  act(() => { editor.commands.setTextSelection(1); });
  expect(within(dialog).getByRole("textbox", { name: "Verso" })).toHaveValue("Altura");
  fireEvent.change(front, { target: { value: "O que foi medido?" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar flashcard" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mock.addCards).toHaveBeenCalledExactlyOnceWith("deck-1", [expect.objectContaining({
    front: "O que foi medido?",
    back: "Altura",
    area: "Pediatria",
    subject: "Crescimento",
  })], "manual");
  expect(editor.getHTML()).toBe("<p>Altura ao longo do tempo.</p>");
});

it("fecha com Voltar sem criar cartão e restitui o foco ao botão", async () => {
  render(<SummarySelectionCard editor={editor} area="" subject="" />);
  act(() => { editor.commands.setTextSelection({ from: 1, to: 7 }); });
  const button = screen.getByRole("button", { name: "Criar flashcard" });
  fireEvent.click(button);
  expect(screen.getByRole("dialog")).toBeVisible();
  act(() => { expect(handleNativeBack()).toBe(true); });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(button).toHaveFocus());
  expect(mock.addCards).not.toHaveBeenCalled();
});

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [
    { kind: "area", parent: null, value: "Pediatria" },
    { kind: "subject", parent: "Pediatria", value: "Crescimento" },
    { kind: "subject", parent: "Pediatria", value: "Vacinas" },
  ], pending: false, partial: false, retry: () => {} }),
}));
