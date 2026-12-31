import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LoadingBlock } from "@/components/ui/skeleton";
import { FilteredQuestionNav } from "@/components/FilteredQuestionNav";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("mostra o índice durante a espera, depois diferencia erro, vazio e conteúdo", () => {
  const props = { entries: [], current: null, pending: new Set<string>(), onPick: vi.fn() };
  const { container, rerender } = render(<FilteredQuestionNav {...props} loading />);
  const status = screen.getByRole("status");
  expect(status).toHaveAttribute("aria-busy", "true");
  expect(status).toHaveTextContent("Atualizando questões filtradas");
  expect(status.querySelector(".bank-question-grid")).toBeInTheDocument();
  rerender(<FilteredQuestionNav {...props} error />);
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(container.querySelector(".skeleton")).toBeNull();
  rerender(<FilteredQuestionNav {...props} />);
  expect(screen.getByText("Nenhuma questão neste resultado.")).toBeInTheDocument();
  rerender(<FilteredQuestionNav {...props} entries={[{ id: "q1", correct: true }]} />);
  expect(screen.getByRole("group", { name: "Navegar para uma questão" })).toBeInTheDocument();
  expect(container.querySelector('[aria-busy="true"]')).toBeNull();
});

it("anima apenas blocos visíveis e libera o observador ao desmontar", () => {
  const observe = vi.fn();
  const unobserve = vi.fn();
  let notify!: (entries: { target: Element; isIntersecting: boolean }[]) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: typeof notify) {
        notify = cb;
      }
      observe = observe;
      unobserve = unobserve;
    },
  );
  const { container, unmount } = render(
    <LoadingBlock kind="calendar" label="Carregando calendário" />,
  );
  const cells = container.querySelectorAll(".planning-calendar-day");
  expect(cells).toHaveLength(35);
  const target = cells[0]!;
  expect(observe).toHaveBeenCalledWith(target);
  notify([{ target, isIntersecting: true }]);
  expect(target).toHaveAttribute("data-visible");
  notify([{ target, isIntersecting: false }]);
  expect(target).not.toHaveAttribute("data-visible");
  unmount();
  expect(unobserve).toHaveBeenCalledTimes(observe.mock.calls.length);
});
