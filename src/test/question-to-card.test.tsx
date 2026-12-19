import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QuestionToCard } from "@/components/QuestionToCard";

const mock = vi.hoisted(() => ({
  addCards: vi.fn().mockResolvedValue([]), createDeck: vi.fn().mockResolvedValue({ id: "new-123" }),
  resolveImage: vi.fn(async (src: string) => src),
}));
vi.mock("@/lib/flashcards", () => ({
  useFlashcards: () => ({ decks: [{ id: "d1", name: "Crescimento", area: "Pediatria", subject: "Crescimento" }], createDeck: mock.createDeck, addCards: mock.addCards }),
}));
vi.mock("@/lib/images", () => ({ resolveImage: mock.resolveImage }));
vi.mock("./../components/CardImageField", () => ({
  CardImageField: ({ image, onChange }: { image: string | null; onChange: (i: null, side: string) => void }) => (
    image ? <button onClick={() => onChange(null, "front")}>Remover imagem</button> : null
  ),
}));

const src = {
  area: "Pediatria", subject: "Crescimento", statement: "Veja a figura abaixo.",
  options: [{ letter: "A", text: "Alternativa correta" }], answer: "A", explanation: "Comentário original.",
};
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("não cria automaticamente e salva uma figura escolhida com a frente e o verso editados", async () => {
  render(<QuestionToCard src={{ ...src, images: ["https://example.org/a.png", "https://example.org/b.png"] }} onClose={vi.fn()} />);
  expect(mock.addCards).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Usar imagem 2" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Frente" }), { target: { value: "O que este gráfico descreve?" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Verso" }), { target: { value: "As medidas em sequência." } });
  const save = screen.getByRole("button", { name: "Salvar flashcard" });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(mock.addCards).toHaveBeenCalledOnce());
  expect(mock.addCards).toHaveBeenCalledWith("d1", [expect.objectContaining({
    front: "O que este gráfico descreve?", back: "As medidas em sequência.", image: "https://example.org/b.png",
  })], "questao");
  expect(mock.createDeck).not.toHaveBeenCalled();
});

it("pede imagem ou frente reescrita e confirmada quando a figura é necessária", async () => {
  render(<QuestionToCard src={src} onClose={vi.fn()} />);
  const save = screen.getByRole("button", { name: "Salvar flashcard" });
  const confirm = screen.getByRole("checkbox", { name: "A pergunta faz sentido sem a imagem" });
  expect(save).toBeDisabled();
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Frente" }), { target: { value: "Como comparar medidas em dias diferentes?" } });
  expect(save).toBeDisabled();
  fireEvent.click(confirm);
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(mock.addCards).toHaveBeenCalledWith("d1", [expect.objectContaining({ image: null })], "questao"));
});

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [
    { kind: "area", parent: null, value: "Pediatria" },
    { kind: "subject", parent: "Pediatria", value: "Crescimento" },
    { kind: "subject", parent: "Pediatria", value: "Vacinas" },
  ], pending: false, partial: false, retry: () => {} }),
}));
