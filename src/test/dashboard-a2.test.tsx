import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardTodayPlan } from "@/components/DashboardTodayPlan";
import { checklistStorageKey, PANEL_PLAN_EVENT, PANEL_PLAN_KEY, readChecklist } from "@/lib/exam-checklists";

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

it("distingue datas locais, exclusão de outras contas e virada do dia", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2028, 1, 28, 23, 59, 59));
    const save = (dates: string[]) => {
      localStorage.setItem(PANEL_PLAN_KEY, JSON.stringify({
        exams: [
          { id: "b", owner: "b", name: "Privada", date: "2028-02-28" },
          ...dates.map((date, i) => ({ id: String(i), name: "Teste", owner: "a", date })),
        ],
      }));
      act(() => { window.dispatchEvent(new Event(PANEL_PLAN_EVENT)); });
    };
    render(<DashboardTodayPlan owner="a" />);
    expect(screen.getByText("Nenhuma próxima prova cadastrada.")).toBeTruthy();
    save(["2028-02-30", "2028-02-27"]);
    expect(screen.getByText("As datas cadastradas já passaram.")).toBeTruthy();
    save(["2028-03-01"]);
    expect(screen.getByText("Faltam 2 dias")).toBeTruthy();
    save(["2028-03-01", "2028-02-29"]);
    expect(screen.getByText("Amanhã")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.getByText("Hoje")).toBeTruthy();
    expect(screen.queryByText("Privada")).toBeNull();
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});