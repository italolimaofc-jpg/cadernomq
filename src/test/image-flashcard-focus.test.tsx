import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImageFlashcardStudy } from "@/components/ImageFlashcardPreview";
import { imageMaskOnly } from "@/lib/flashcard-image";
import type { Flashcard } from "@/lib/flashcards";
import type { Rating } from "@/lib/srs";

const source = "data:image/png;base64,AA==";
const arrow: Flashcard = {
  id: "a",
  deck_id: "deck",
  front: "Seta 1",
  back: "Tálamo",
  area: "",
  subject: "",
  tags: [],
  difficulty: null,
  origin: "private",
  image_side: "back",
  image_annotation: { tip: { x: 0.5, y: 0.5 }, label: { x: 0.9, y: 0.2 } },
  image_position: 1,
  interval_days: 0,
  ease: 2.5,
  reps: 0,
  mastery: "novo",
  next_due: null,
  last_rating: null,
  created_at: "2026-01-01",
};
const mask: Flashcard = {
  ...arrow,
  id: "b",
  front: "Máscara 2",
  back: "Cerebelo",
  image_position: 2,
  interval_days: 4,
  ease: 2.5,
  reps: 3,
  mastery: "aprendendo",
  image_annotation: imageMaskOnly({ x: 0.2, y: 0.3, width: 0.25, height: 0.15 }),
};
function loadImage() {
  const img = screen.getByRole("img", { name: "Imagem do flashcard" });
  Object.defineProperties(img, { naturalWidth: { value: 720 }, naturalHeight: { value: 480 } });
  fireEvent.load(img);
}

afterEach(cleanup);
describe("revisão de marcações em modo foco", () => {
  it("mantém imagem e coordenadas, revela uma marcação por vez e usa a avaliação normal", () => {
    const onRate = vi.fn();
    const props = {
      source,
      cards: [arrow, mask],
      eligibleIds: ["a", "b"],
      onRate,
      focusMode: true,
    };
    const { container, rerender } = render(<ImageFlashcardStudy {...props} sessionRatings={{}} />);
    expect(screen.getByRole("region", { name: "Setas e máscaras" })).toBeInTheDocument();
    loadImage();
    const surface = container.querySelector("[data-annotation-surface]")!;
    const image = screen.getByRole("img");
    const closedMask = screen.getByRole("button", { name: "Revelar máscara 2" });
    expect(closedMask.style.left).toBe("20%");
    expect(closedMask.style.width).toBe("25%");
    expect(surface.querySelector("line")).toHaveAttribute("x2", "50%");
    fireEvent.click(screen.getByRole("button", { name: "Revelar seta 1" }));
    expect(screen.getByRole("button", { name: "Seta 1: Tálamo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(closedMask).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("img")).toBe(image);
    const rates = within(screen.getByRole("group", { name: "Avaliar esta seta" }));
    expect(rates.getByRole("button", { name: /Não sei 10 min/ })).toBeInTheDocument();
    const good = rates.getByRole("button", { name: /^Sei 1 dia/ });
    fireEvent.click(good);
    fireEvent.click(good);
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate).toHaveBeenCalledWith(arrow, "sei");
    rerender(<ImageFlashcardStudy {...props} sessionRatings={{ a: "sei" }} />);
    expect(screen.getByText("1 de 2 avaliadas")).toBeInTheDocument();
    fireEvent.click(closedMask);
    expect(screen.getByRole("button", { name: "Máscara 2: Cerebelo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tenho dificuldade 5 dias/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sei 10 dias/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "2" });
    expect(onRate).toHaveBeenCalledWith(mask, "dificil");
  });

  it("preserva as marcações em tela cheia, modo só imagem e botão fechar todas", () => {
    const onRate = vi.fn();
    render(
      <ImageFlashcardStudy
        source={source}
        cards={[arrow, mask]}
        eligibleIds={["a"]}
        sessionRatings={{}}
        onRate={onRate}
        focusMode
      />,
    );
    loadImage();
    fireEvent.click(screen.getByRole("button", { name: "Revelar seta 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Só imagem" }));
    expect(screen.queryByRole("button", { name: "Seta 1: Tálamo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Avaliar esta seta" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "3" });
    expect(onRate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar marcações" }));
    fireEvent.click(screen.getByRole("button", { name: "Tela cheia" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Seta 1: Tálamo" })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Revelar máscara 2" }));
    fireEvent.click(dialog.getByRole("button", { name: "Fechar imagem" }));
    expect(screen.getByRole("button", { name: "Máscara 2: Cerebelo" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Avaliar esta máscara" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar todas" }));
    expect(screen.getByRole("button", { name: "Revelar seta 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revelar máscara 2" })).toBeInTheDocument();
    expect(onRate).not.toHaveBeenCalled();
  });

  it("mantém o shell legado e respeita avaliações de visita anterior", () => {
    const onRate = vi.fn<(card: Flashcard, rating: Rating) => void>();
    const { container } = render(
      <ImageFlashcardStudy
        source={source}
        cards={[arrow, mask]}
        eligibleIds={["a", "b"]}
        sessionRatings={{ a: "sei" }}
        onRate={onRate}
      />,
    );
    expect(container.querySelector(".fc-image-focus-frame")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Revelar seta 1" }));
    expect(screen.getByText(/Seta 1 avaliada/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Revelar máscara 2" }));
    expect(screen.getByRole("button", { name: "Dificuldade" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dificuldade" }));
    expect(onRate).toHaveBeenCalledWith(mask, "dificil");
  });
});
