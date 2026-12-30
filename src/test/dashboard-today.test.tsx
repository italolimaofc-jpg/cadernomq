import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DashboardToday } from "@/components/DashboardToday";
import { isScheduledCardDue, readLastStudyTopic, saveLastStudyTopic } from "@/lib/dashboard-today";
import { reviewTopicIsReady } from "@/lib/public-review";
import { setReviewCfg } from "@/lib/review";

const now = Date.now();
const hour = 3_600_000;
const rows = [
  { id: "ready-first", area: "Pediatria", subject: "Vacinas" },
  { id: "still-waiting", area: "Pediatria", subject: "Vacinas", cooldownStart: now - 2 * hour },
];

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search }: { children: ReactNode; to: string; params?: { deckId: string }; search?: Record<string, string> }) => {
    const destination = to.replace("$deckId", params?.deckId ?? "");
    return <a href={destination + (search && Object.keys(search).length ? "?" + new URLSearchParams(search).toString() : "")}>{children}</a>;
  },
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({
    session: { user: { id: "test-user" } },
    bankStatus: "ready",
    questions: [{ id: "a" }, { id: "b" }, { id: "c" }],
    attempts: {
      a: { correct: false },
      b: { correct: true, streak: 1, streakAt: now - 2 * hour },
      c: { correct: true, streak: 2 },
    },
  }),
}));
vi.mock("@/lib/flashcards", () => ({
  useFlashcards: () => ({
    ready: true,
    overview: [{ next_due: new Date(now - hour).toISOString() }, { next_due: null }, { next_due: new Date(now + hour).toISOString() }],
  }),
}));
vi.mock("@/lib/public-review", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/public-review")>(),
  usePublicReviewTopics: () => ({ data: rows, isError: false }),
}));

beforeEach(() => {
  localStorage.clear();
  setReviewCfg({ goal: 2, gapH: 4 });
});
afterEach(cleanup);

it("conta só revisões prontas, exclui cartões novos e retoma o tema da conta", () => {
  saveLastStudyTopic("other-user", { area: "Cirurgia", subject: "Trauma", tab: "questoes" });
  expect(readLastStudyTopic("test-user")).toBeNull();
  saveLastStudyTopic("test-user", { area: "Pediatria", subject: "Vacinas", tab: "resumo" });
  render(<DashboardToday bank="privado" />);
  expect(screen.getByRole("heading", { name: "1 questão pronta" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "1 questão pronta" }).closest("article")?.querySelector("img")).toHaveAttribute("src", "/editorial/a2/revisao.svg");
  expect(screen.getByRole("link", { name: "Refazer agora" })).toHaveAttribute("href", "/erros?bank=privado&ready=true");
  expect(screen.getByRole("heading", { name: "1 flashcard vencido" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Revisar vencidos" })).toHaveAttribute("href", "/flashcards/estudar/vencidos");
  expect(screen.getByRole("link", { name: "Retomar assunto" })).toHaveAttribute("href", "/area-estudo?area=Pediatria&subject=Vacinas&tab=resumo");
});

it("usa a fila pública completa e exclui cooldown no atalho da revisão", () => {
  render(<DashboardToday bank="publico" />);
  expect(screen.getByRole("heading", { name: "1 questão pronta" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Refazer agora" })).toHaveAttribute("href", "/erros?bank=publico&ready=true");
});

it("inclui o instante exato de liberação da revisão e não conta data inválida", () => {
  const waiting = { ...rows[0]!, cooldownStart: now };
  expect(reviewTopicIsReady(waiting, 4, now + 4 * hour - 1)).toBe(false);
  expect(reviewTopicIsReady(waiting, 4, now + 4 * hour)).toBe(true);
  expect(isScheduledCardDue(new Date(now).toISOString(), now)).toBe(true);
  expect(isScheduledCardDue("inválido", now)).toBe(false);
  expect(isScheduledCardDue(null, now)).toBe(false);
});

it("separa o destaque da linha de questão diária e revisão, sem ocultar as ações", () => {
  const view = render(
    <DashboardToday bank="privado" dailyQuestion={<section aria-label="Questão do dia">Questão do dia</section>} />,
  );
  const hero = screen.getByRole("heading", { name: "1 questão pronta" }).closest("article");
  const daily = screen.getByRole("region", { name: "Questão do dia" });
  const review = screen.getByRole("heading", { name: "Para revisar" });
  const secondary = review.closest(".dashboard-today-secondary");
  expect(secondary).toContainElement(daily);
  expect(secondary).not.toContainElement(hero);
  expect(hero?.nextElementSibling).toBe(secondary);
  view.rerender(<DashboardToday bank="privado" />);
  expect(screen.queryByRole("region", { name: "Questão do dia" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Para revisar" })).toBeVisible();
});
