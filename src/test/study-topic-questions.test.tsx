import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StudyTopicQuestions } from "@/components/StudyTopicQuestions";

const fixture = vi.hoisted(() => ({
  publicQuery: vi.fn(),
  publicAnswer: vi.fn().mockResolvedValue(undefined),
  privateAnswer: vi.fn(),
  taxonomy: null as unknown,
}));
vi.mock("@/lib/use-taxonomy-v2", () => ({
  useTaxonomyV2: () => ({ data: fixture.taxonomy, isPending: false }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, search }: { children: React.ReactNode; search?: unknown }) => (
    <a href="/" data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/public-bank", () => ({
  fetchPublicExplanation: vi.fn(),
  usePublicQuestionMeta: () => ({
    isPending: false,
    data: [{ kind: "subject", parent: "Pediatria", value: "Febre reumática" }],
  }),
  usePublicBank: (params: unknown) => {
    fixture.publicQuery(params);
    return {
      ready: true,
      questions: [{ id: "pub", statement: "Questão pública de vacinas" }],
      attempts: {},
      total: 1,
      answer: fixture.publicAnswer,
    };
  },
}));
vi.mock("@/lib/store", () => ({
  useSession: () => ({ session: { user: { id: "u1" } } }),
  useStore: () => ({
    bankStatus: "ready",
    questions: [
      {
        id: "mine",
        statement: "Questão privada de vacinas",
        area: "Pediatria",
        subject: "Vacinas",
      },
      {
        id: "outro-assunto",
        statement: "Questão privada de asma",
        area: "Pediatria",
        subject: "Asma",
      },
      {
        id: "outra-area",
        statement: "Questão privada neonatal",
        area: "Neonatologia",
        subject: "Vacinas",
      },
    ],
    attempts: {},
    notes: {},
    tags: {},
    highlights: {},
    answer: fixture.privateAnswer,
  }),
}));
vi.mock("@/components/QuestionCard", () => ({
  QuestionCard: ({
    q,
    onAnswer,
  }: {
    q: { statement: string };
    onAnswer: (letter: string, ms: number) => void;
  }) => <button onClick={() => onAnswer("B", 30)}>{q.statement}</button>,
}));
vi.mock("@/components/SaveQuestionToNotebook", () => ({ SaveQuestionToNotebook: () => null }));

it("separa os bancos, mantém o filtro do assunto e reutiliza a gravação de cada banco", () => {
  const onBankChange = vi.fn();
  const { rerender } = render(
    <StudyTopicQuestions
      area="Pediatria"
      subject="Vacinas"
      bank="public"
      onBankChange={onBankChange}
    />,
  );
  expect(fixture.publicQuery).toHaveBeenCalledWith({
    area: ["Pediatria"],
    subject: ["Vacinas"],
    page: 0,
  });
  fireEvent.click(screen.getByRole("button", { name: "Questão pública de vacinas" }));
  expect(fixture.publicAnswer).toHaveBeenCalledWith(
    expect.objectContaining({ id: "pub" }),
    "B",
    undefined,
    30,
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Meu Banco" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(onBankChange).toHaveBeenCalledWith("private");

  rerender(
    <StudyTopicQuestions
      area="Pediatria"
      subject="Vacinas"
      bank="private"
      onBankChange={onBankChange}
    />,
  );
  expect(screen.queryByText("Questão pública de vacinas")).not.toBeInTheDocument();
  expect(screen.queryByText("Questão privada de asma")).not.toBeInTheDocument();
  expect(screen.queryByText("Questão privada neonatal")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Questão privada de vacinas" }));
  expect(fixture.privateAnswer).toHaveBeenCalledWith(
    expect.objectContaining({ id: "mine" }),
    "B",
    30,
    undefined,
  );
});

it("usa os nomes do catálogo para listar questões e abrir o Banco Público com o mesmo filtro", () => {
  render(
    <StudyTopicQuestions
      area="Pediatria"
      subject="Doença Reumática"
      bank="public"
      onBankChange={vi.fn()}
    />,
  );
  const filters = { area: ["Pediatria"], subject: ["Febre reumática"] };
  expect(fixture.publicQuery).toHaveBeenLastCalledWith({ ...filters, page: 0 });
  expect(screen.getByRole("link", { name: "Abrir no Banco Público" })).toHaveAttribute(
    "data-search",
    JSON.stringify(filters),
  );
});

it("não consulta questões para materiais sem vínculo e permite filtrar pela área inteira", () => {
  fixture.publicQuery.mockClear();
  const { rerender } = render(<StudyTopicQuestions area="Sem vínculo" subject="Sem vínculo" bank="public" onBankChange={vi.fn()} />);
  expect(screen.getByText(/Este material está sem vínculo na Área de Estudo/)).toBeInTheDocument();
  expect(fixture.publicQuery).not.toHaveBeenCalled();
  rerender(<StudyTopicQuestions area="Pediatria" subject="Sem assunto" bank="public" onBankChange={vi.fn()} />);
  expect(fixture.publicQuery).toHaveBeenLastCalledWith({ area: ["Pediatria"], subject: [], page: 0 });
});
