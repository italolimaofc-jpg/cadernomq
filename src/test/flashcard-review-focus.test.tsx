import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/flashcards.estudar.$deckId";

const mock = vi.hoisted(() => ({ review: vi.fn(), native: false, masks: false }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useParams: () => ({ deckId: "deck" }),
    useSearch: () => ({}),
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: "data:image/png;base64,AA==", isPending: false, isError: false }),
}));
vi.mock("@/components/FlashcardsBackLink", () => ({
  FlashcardsBackLink: ({ children }: { children: React.ReactNode }) => (
    <a href="/flashcards">{children}</a>
  ),
}));
vi.mock("@/components/FlashcardLoadStatus", () => ({ FlashcardLoadStatus: () => null }));
vi.mock("@/lib/study-navigation", () => ({ parseStudyReturn: () => ({}) }));
vi.mock("@/lib/dashboard-today", () => ({ isScheduledCardDue: () => true }));
vi.mock("@/lib/platform", () => ({
  get isNativeShell() {
    return mock.native;
  },
}));
vi.mock("@/lib/native", () => ({ nativeFeedback: vi.fn() }));
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "account" } } }) }));
vi.mock("@/lib/flashcards", () => {
  const card = {
    id: "a",
    deck_id: "deck",
    area: "Cirurgia",
    subject: "Anestesia",
    tags: [],
    front: "Pergunta 1",
    back: "Resposta 1\n\nComplemento: Explicação",
    origin: "private",
    image_side: "front",
    image: "data:image/png;base64,AA==",
    interval_days: 0,
    ease: 2.5,
    reps: 0,
    mastery: "novo",
    next_due: null,
  };
  const second = { ...card, id: "b", front: "Pergunta 2", back: "Resposta 2", image: undefined };
  return {
    flashcardImageKey: (item?: { image_annotation?: unknown }) =>
      item?.image_annotation ? "group" : null,
    flashcardImagePosition: () => 0,
    getFlashcardImage: vi.fn(),
    readImageGroup: vi.fn(),
    useFlashcardPhoto: (item?: { image?: string }) => ({
      image: item?.image,
      back_images: ["verso-1", "verso-2"],
      loadingPhoto: false,
      photoError: false,
    }),
    usePrefetchCardPhoto: vi.fn(),
    useFlashcards: () => ({
      ready: true,
      loadError: null,
      decks: [{ id: "deck", name: "Cirurgia" }],
      deckImages: [],
      cards: mock.masks ? [{ ...card, image_annotation: { type: "mask" } }] : [card, second],
      reviewCard: mock.review,
    }),
  };
});
vi.mock("@/components/ImageViewer", () => ({
  ImageViewer: ({ request, onClose }: { request: unknown; onClose: () => void }) =>
    request ? <button onClick={onClose}>Fechar visor</button> : null,
}));
vi.mock("@/components/ImageFlashcardPreview", () => ({
  ImageFlashcardStudy: ({ focusMode }: { focusMode: boolean }) => (
    <p data-focus={String(focusMode)}>Revisão por máscaras</p>
  ),
}));

function mountReview() {
  const Component = Route.options.component!;
  return render(<Component />);
}

describe("revisão web em modo foco", () => {
  beforeEach(() => {
    mock.review.mockClear();
    mock.native = false;
    mock.masks = false;
  });
  afterEach(cleanup);

  it("vira pelo conteúdo, preserva complemento, mostra intervalos reais e avança ao avaliar", async () => {
    const { container } = mountReview();
    const scene = container.querySelector(".fc-card3d")!;
    expect(scene).toHaveAttribute("data-flipped", "false");
    expect(container.querySelectorAll("img[src^=verso]")).toHaveLength(0);
    expect(container.querySelector(".fc-back")).toHaveAttribute("inert");
    fireEvent.click(screen.getByText("Pergunta 1", { selector: ".fc-question-text" }));
    expect(scene).toHaveAttribute("data-flipped", "true");
    expect(
      Array.from(container.querySelectorAll("img[src^=verso]"), (i) => i.getAttribute("src")),
    ).toEqual(["verso-1", "verso-2"]);
    expect(container.querySelector(".fc-front")).toHaveAttribute("inert");
    expect(screen.getByText("Resposta 1")).toBeInTheDocument();
    expect(screen.getByText("Explicação")).toBeInTheDocument();
    const ratings = within(screen.getByRole("group", { name: "Avaliar resposta" }));
    expect(ratings.getByRole("button", { name: /Não sei 10 min/ })).toBeInTheDocument();
    expect(ratings.getByRole("button", { name: /Sei 1 dia/i })).toBeInTheDocument();
    expect(container.querySelector("button button")).toBeNull();
    fireEvent.click(ratings.getByRole("button", { name: /^Sei/ }));
    expect(mock.review).toHaveBeenCalledTimes(1);
    expect(mock.review.mock.calls[0]?.[1]).toBe("sei");
    await waitFor(() =>
      expect(screen.getByText("Pergunta 2", { selector: ".fc-question-text" })).toBeInTheDocument(),
    );
    expect(scene).toHaveAttribute("data-flipped", "false");
  });

  it("amplia imagem e altera tamanho sem virar; espaço continua disponível", () => {
    const { container } = mountReview();
    const front = within(container.querySelector(".fc-front") as HTMLElement);
    fireEvent.click(front.getByRole("button", { name: "Ver imagem em tela cheia" }));
    expect(screen.getByRole("button", { name: "Fechar visor" })).toBeInTheDocument();
    expect(container.querySelector(".fc-card3d")).toHaveAttribute("data-flipped", "false");
    fireEvent.click(screen.getByRole("button", { name: "Fechar visor" }));
    for (let i = 0; i < 4; i++)
      fireEvent.click(front.getByRole("button", { name: "Aumentar texto" }));
    expect(front.getByRole("button", { name: "Aumentar texto" })).toBeDisabled();
    expect(container.querySelector(".fc-card3d")).toHaveAttribute("data-flipped", "false");
    fireEvent.keyDown(window, { key: " " });
    expect(container.querySelector(".fc-card3d")).toHaveAttribute("data-flipped", "true");
  });

  it("não substitui o componente de cartões com máscaras", () => {
    mock.masks = true;
    mountReview();
    expect(screen.getByText("Revisão por máscaras")).toHaveAttribute("data-focus", "true");
    expect(screen.getByText("0 / 1 avaliadas")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Concluir sessão" }));
    expect(screen.getByRole("heading", { name: "Sessão concluída" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Estudar novamente" }));
    expect(screen.getByText("Revisão por máscaras")).toBeInTheDocument();
  });

  it("preserva o layout do shell nativo legado", () => {
    mock.native = true;
    const { container } = mountReview();
    expect(container.querySelector(".flashcard-review-focus")).toBeNull();
    expect(container.querySelector("button.fc-card3d")).toBeInTheDocument();
  });
});
