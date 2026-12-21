import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DailyQuestionCard } from "./DailyQuestionCard";
import type { DailyChallenge } from "@/lib/daily-question";

const mocks = vi.hoisted(() => ({ read: vi.fn(), submit: vi.fn() }));
vi.mock("@/lib/daily-question", async (original) => ({
  ...await original<typeof import("@/lib/daily-question")>(),
  readDailyQuestion: mocks.read,
  submitDailyQuestion: mocks.submit,
}));
vi.mock("@/components/RichMessage", () => ({ RichMessage: ({ text }: { text: string }) => <p>{text}</p> }));
vi.mock("@/components/QuestionCommentContent", () => ({
  QuestionCommentContent: ({ text }: { text: string }) => <p>{text}</p>,
}));

const open: DailyChallenge = {
  day: "2026-12-21", expires_at: "2099-01-01T03:00:00.000Z",
  question: {
    id: "q1", area: "Ciências básicas", subject: "Neuroanatomia",
    statement: "Qual nervo inerva o músculo reto lateral?",
    options: ["Óptico", "Abducente", "Troclear"],
  },
  response: null,
};
const answered: DailyChallenge = {
  ...open,
  response: { selected: "B", correct: "B", is_correct: true, explanation: "O nervo abducente inerva o reto lateral." },
};

let client: QueryClient;
function screenFor(owner = "owner-a") {
  return <QueryClientProvider client={client}><DailyQuestionCard key={owner} owner={owner} /></QueryClientProvider>;
}

beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue(open);
  mocks.submit.mockReset().mockResolvedValue(answered);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(() => { cleanup(); client.clear(); });

describe("Questão do dia no Painel", () => {
  it("salva uma vez e permite abrir e fechar o comentário só depois da confirmação", async () => {
    let finish!: (value: DailyChallenge) => void;
    mocks.submit.mockReturnValue(new Promise<DailyChallenge>((resolve) => { finish = resolve; }));
    render(screenFor());
    expect(await screen.findByText(open.question!.statement)).toBeInTheDocument();
    expect(screen.queryByText(answered.response!.explanation!)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mostrar comentários" })).not.toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Enviar resposta" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Abducente/ }));
    expect(send).toBeEnabled();
    fireEvent.submit(send.closest("form")!);
    fireEvent.submit(send.closest("form")!);
    expect(mocks.submit).toHaveBeenCalledTimes(1);
    expect(mocks.submit).toHaveBeenCalledWith("owner-a", open, "B");
    expect(screen.queryByText("Você acertou")).not.toBeInTheDocument();
    finish(answered);
    expect(await screen.findByText("Você acertou")).toBeInTheDocument();
    expect(screen.queryByText(answered.response!.explanation!)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar resposta" })).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Mostrar comentários" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const controlled = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(controlled).toHaveAttribute("hidden");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Ocultar comentários" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(answered.response!.explanation!)).toBeInTheDocument();
    expect(controlled).not.toHaveAttribute("hidden");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Mostrar comentários" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(answered.response!.explanation!)).not.toBeInTheDocument();
    expect(screen.getByText("Você acertou")).toBeInTheDocument();
  });

  it("reaproveita a resposta registrada em outro cliente e não a exibe ao trocar de conta", async () => {
    mocks.read.mockResolvedValueOnce(answered).mockResolvedValueOnce(open);
    const { rerender } = render(screenFor());
    expect(await screen.findByText("Você acertou")).toBeInTheDocument();
    expect(screen.queryByText(answered.response!.explanation!)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar comentários" }));
    expect(screen.getByText(answered.response!.explanation!)).toBeInTheDocument();
    rerender(screenFor("owner-b"));
    expect(screen.queryByText("Você acertou")).not.toBeInTheDocument();
    expect(screen.queryByText(answered.response!.explanation!)).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Enviar resposta" })).toBeDisabled();
    expect(mocks.read).toHaveBeenLastCalledWith("owner-b", expect.any(AbortSignal));
  });

  it("permite tentar novamente depois de uma falha sem mostrar um resultado fictício", async () => {
    mocks.submit.mockRejectedValueOnce(new Error("offline"));
    render(screenFor());
    const radio = await screen.findByRole("radio", { name: /Abducente/ });
    fireEvent.click(radio);
    fireEvent.click(screen.getByRole("button", { name: "Enviar resposta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível confirmar");
    expect(radio).toBeChecked();
    expect(screen.queryByText("Você acertou")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar resposta" }));
    expect(await screen.findByText("Você acertou")).toBeInTheDocument();
  });

  it("não mostra um card quebrado antes de aplicar a migração", async () => {
    mocks.read.mockResolvedValueOnce(null);
    render(screenFor());
    await waitFor(() => expect(client.getQueryState(["daily-question", "owner-a"])?.status).toBe("success"));
    expect(screen.queryByRole("heading", { name: "Questão do dia" })).not.toBeInTheDocument();
  });
});
