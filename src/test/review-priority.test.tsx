import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Erros } from "@/routes/erros";
import { setReviewCfg } from "@/lib/review";
import { matchesReview, rankReview, type ReviewTopic } from "@/lib/review-ranking";

const native = vi.hoisted(() => ({ isNativeShell: false }));
vi.mock("@/lib/platform", () => native);
const mocks = vi.hoisted(() => ({
  usePublicBank: vi.fn(),
  useStore: vi.fn(),
  usePublicReviewTopics: vi.fn(),
  answer: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/store", () => ({ useStore: mocks.useStore }));
vi.mock("@/lib/public-bank", () => ({ usePublicBank: mocks.usePublicBank, fetchPublicExplanation: vi.fn() }));
vi.mock("@/lib/public-review", async (original) => ({
  ...(await original<typeof import("@/lib/public-review")>()),
  usePublicReviewTopics: mocks.usePublicReviewTopics,
}));
vi.mock("@/components/SwipeList", () => ({
  SwipeList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/QuestionCard", () => ({
  QuestionCard: ({
    q,
    onAnswer,
  }: {
    q: ReviewTopic;
    onAnswer: (s: string, ms: number, resp: string) => void;
  }) => <button onClick={() => onAnswer("B", 900, "Resposta de teste")}>Questão {q.id}</button>,
}));

const pediatria = { id: "p1", area: "Pediatria", subject: "Infecções" };
const cardio = { id: "c1", area: "Cardiologia", subject: "Infecções" };
const priv = [
  pediatria,
  { ...pediatria, id: "p2" },
  cardio,
  { ...pediatria, id: "p3", subject: "Crescimento" },
];
const wrong = { correct: false };
const meta = [
  { kind: "area", value: "Pediatria", parent: "" },
  { kind: "area", value: "Cardiologia", parent: "" },
  { kind: "subject", value: "Infecções", parent: "Pediatria" },
  { kind: "subject", value: "Crescimento", parent: "Pediatria" },
  { kind: "subject", value: "Infecções", parent: "Cardiologia" },
];

beforeEach(() => {
  localStorage.clear();
  mocks.useStore.mockReturnValue({
    session: { user: { id: "own-user" } },
    bankStatus: "ready",
    questions: priv,
    attempts: { p1: wrong, p2: wrong, c1: wrong, p3: { correct: true, streak: 1 } },
    notes: {},
    tags: {},
    highlights: {},
  });
  mocks.answer.mockResolvedValue(undefined);
  mocks.usePublicBank.mockImplementation((filter) => ({
    questions: [cardio].filter((q) =>
      matchesReview(q, { area: filter.area[0], subject: filter.subject[0] }),
    ),
    attempts: { c1: wrong },
    meta,
    ready: true,
    total: 27,
    answer: mocks.answer,
  }));
  mocks.usePublicReviewTopics.mockReturnValue({
    data: [cardio, ...Array.from({ length: 26 }, (_, i) => ({ ...pediatria, id: `outside-${i}` }))],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Revisão de erros: prioridades", () => {
  it("deduplica questões e não mistura assuntos homônimos de áreas diferentes", () => {
    expect(rankReview([pediatria, pediatria, { ...pediatria, id: "p2" }, cardio])).toEqual({
      areas: [
        { area: "Pediatria", count: 2 },
        { area: "Cardiologia", count: 1 },
      ],
      subjects: [
        { area: "Pediatria", subject: "Infecções", count: 2 },
        { area: "Cardiologia", subject: "Infecções", count: 1 },
      ],
    });
  });

  it("filtra o Meu Banco pelo par do ranking e permite sair de uma lista vazia", () => {
    render(<Erros />);
    const ranking = screen.getByRole("region", { name: "Prioridades de revisão" });
    fireEvent.click(within(ranking).getByRole("button", { name: "Por assunto" }));
    fireEvent.click(
      within(ranking).getByRole("button", { name: /Infecções Pediatria 2 questões/ }),
    );
    expect(screen.getByRole("combobox", { name: "Área" })).toHaveValue('"Pediatria"');
    expect(screen.getByRole("combobox", { name: "Assunto" })).toHaveValue('"Infecções"');
    expect(screen.getByRole("button", { name: "Questão p1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Questão c1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Questão p3" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByRole("button", { name: "Questão c1" })).toBeVisible();
  });

  it("classifica o Banco Público além da página e passa área e assunto juntos ao filtro", () => {
    render(<Erros />);
    fireEvent.click(screen.getByRole("button", { name: "Banco Público" }));
    fireEvent.click(screen.getByRole("button", { name: "Questão c1" }));
    expect(mocks.answer).toHaveBeenCalledWith(cardio, "B", "Resposta de teste", 900);
    const ranking = screen.getByRole("region", { name: "Prioridades de revisão" });
    expect(within(ranking).getByRole("button", { name: /Pediatria 26 questões/ })).toBeVisible();
    fireEvent.click(within(ranking).getByRole("button", { name: "Por assunto" }));
    fireEvent.click(
      within(ranking).getByRole("button", { name: /Infecções Pediatria 26 questões/ }),
    );
    expect(mocks.usePublicBank).toHaveBeenLastCalledWith(
      {
        area: ["Pediatria"],
        subject: ["Infecções"],
        page: 0,
        status: "review",
        goal: 1,
      },
      true,
      Array.from({ length: 26 }, (_, i) => `outside-${i}`).sort(),
      true,
    );
    expect(screen.getByText("Nenhuma questão nesses filtros.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByRole("button", { name: "Questão c1" })).toBeVisible();
  });

  it("abre o link de revisão pública no tema certo sem paginar itens em intervalo", () => {
    setReviewCfg({ goal: 2, gapH: 12 });
    const ready = Array.from({ length: 26 }, (_, i) => ({ ...pediatria, id: `ready-${10 + i}` }));
    mocks.usePublicReviewTopics.mockReturnValue({
      data: [cardio, ...ready, { ...pediatria, id: "waiting", cooldownStart: Date.now() }],
    });
    render(
      <Erros search={{ bank: "publico", area: "Pediatria", subject: "Infecções", ready: true }} />,
    );
    expect(screen.getByRole("checkbox", { name: "Só prontas para revisar" })).toBeChecked();
    expect(mocks.usePublicBank).toHaveBeenLastCalledWith(
      {
        area: ["Pediatria"],
        subject: ["Infecções"],
        page: 0,
        status: "review",
        goal: 2,
      },
      true,
      ready.map(({ id }) => id),
      true,
    );
  });
});

it("encaminha a fila privada vazia diretamente para Meu Banco", () => {
  mocks.useStore.mockReturnValue({ ...mocks.useStore(), questions: [], attempts: {} });
  render(<Erros />);
  expect(screen.getByRole("link", { name: "Resolver questões" })).toHaveAttribute(
    "href",
    "/meu-banco",
  );
});

it("preserva a raiz privada do shell e a origem pública", () => {
  native.isNativeShell = true;
  try {
    mocks.useStore.mockReturnValue({ ...mocks.useStore(), questions: [], attempts: {} });
    mocks.usePublicBank.mockReturnValue({
      questions: [],
      attempts: {},
      meta,
      ready: true,
      total: 0,
    });
    mocks.usePublicReviewTopics.mockReturnValue({ data: [] });
    render(<Erros />);
    expect(screen.getByRole("link", { name: "Resolver questões" })).toHaveAttribute("href", "/");
    fireEvent.click(screen.getByRole("button", { name: "Banco Público" }));
    expect(screen.getByRole("link", { name: "Resolver questões" })).toHaveAttribute(
      "href",
      "/banco-publico",
    );
  } finally {
    native.isNativeShell = false;
  }
});

it("a fila pública padrão aguarda o índice e não usa a RPC do catálogo", () => {
  mocks.usePublicReviewTopics.mockReturnValue({ data: undefined, isError: false });
  const { rerender } = render(<Erros search={{ bank: "publico" }} />);
  expect(mocks.usePublicBank).toHaveBeenLastCalledWith(expect.anything(), false, undefined, true);
  expect(screen.getAllByText("Carregando questões…").length).toBeGreaterThan(0);
  mocks.usePublicReviewTopics.mockReturnValue({ data: [cardio, { ...pediatria, cooldownStart: Date.now() }] });
  rerender(<Erros search={{ bank: "publico" }} />);
  expect(mocks.usePublicBank).toHaveBeenLastCalledWith(expect.anything(), true, ["c1", "p1"], true);
  expect(screen.getByRole("button", { name: "Questão c1" })).toBeVisible();
  // Saving an answer updates the review index, but cannot displace the question in this pass.
  mocks.usePublicReviewTopics.mockReturnValue({ data: [pediatria] });
  rerender(<Erros search={{ bank: "publico" }} />);
  expect(mocks.usePublicBank).toHaveBeenLastCalledWith(expect.anything(), true, ["c1", "p1"], true);
});

it("a falha do índice público tem mensagem e tentativa de recuperação", () => {
  const refetch = vi.fn();
  mocks.usePublicReviewTopics.mockReturnValue({ data: undefined, isError: true, refetch });
  render(<Erros search={{ bank: "publico" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar sua fila de revisão.");
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Tentar novamente" }));
  expect(refetch).toHaveBeenCalledOnce();
  expect(mocks.usePublicBank).toHaveBeenLastCalledWith(expect.anything(), false, undefined, true);
});
