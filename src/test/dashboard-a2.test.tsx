import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DashboardTodayPlan } from "@/components/DashboardTodayPlan";
import { checklistStorageKey, PANEL_PLAN_KEY, readChecklist } from "@/lib/exam-checklists";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("calcula o progresso com a lista completa e respeita a troca de conta", () => {
  const exam = { id: "qa", name: "Prova", owner: "a", date: "2099-01-01" };
  localStorage.setItem(PANEL_PLAN_KEY, JSON.stringify({ exams: [exam] }));
  const items = Array.from({ length: 8 }, (_, n) => ({
    id: String(n), text: "Tema " + n, done: n >= 6,
  }));
  localStorage.setItem(checklistStorageKey("a", exam.id), JSON.stringify(items));
  const view = render(<DashboardTodayPlan owner="a" />);
  const bar = () => view.container.querySelector(".editorial-plan-progress span");
  expect(screen.getAllByRole("checkbox")).toHaveLength(5);
  expect(bar()).toHaveStyle({ transform: "scaleX(0.25)" });
  fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  expect(bar()).toHaveStyle({ transform: "scaleX(0.375)" });
  expect(readChecklist(localStorage, "a", exam.id)[0]?.done).toBe(true);
  view.rerender(<DashboardTodayPlan owner="b" />);
  expect(bar()).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});
