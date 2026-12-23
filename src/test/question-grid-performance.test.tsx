// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FilteredQuestionNav } from "@/components/FilteredQuestionNav";
vi.mock("@/lib/platform", () => ({ isNativeShell: false }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
    width: 36,
    height: 36,
    x: 0,
    y: 0,
    top: 0,
    bottom: 36,
    left: 0,
    right: 36,
    toJSON() {
      return {};
    },
  }));
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    gridTemplateColumns: "36px 36px 36px 36px 36px 36px 36px 36px",
    rowGap: "4px",
  } as CSSStyleDeclaration);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps a 200,000-question catalog bounded and preserves global navigation", () => {
  const entries = Array.from({ length: 200_000 }, (_, i) => ({
    id: String(i),
    correct: i === 1 ? false : undefined,
  }));
  const pending = new Set(["0"]);
  const pick = vi.fn();
  const render = (current: string) =>
    act(() =>
      root.render(
        <FilteredQuestionNav entries={entries} current={current} pending={pending} onPick={pick} />,
      ),
    );
  render("0");
  const grid = host.querySelector<HTMLElement>(".bank-question-grid")!;
  expect(grid.querySelectorAll("button").length).toBeLessThanOrEqual(112);
  expect(grid.querySelector('button[data-index="0"]')?.getAttribute("aria-current")).toBe("true");
  expect(grid.querySelector('button[data-index="0"]')?.getAttribute("data-state")).toBe("pending");
  expect(grid.querySelector('button[data-index="1"]')?.getAttribute("data-state")).toBe("wrong");
  const first = grid.querySelector<HTMLButtonElement>('button[data-index="0"]')!;
  act(() => first.focus());
  act(() => first.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  const last = grid.querySelector<HTMLButtonElement>('button[data-index="199999"]')!;
  expect(last).toBeTruthy();
  expect(document.activeElement).toBe(last);
  expect(grid.querySelectorAll("button").length).toBeLessThanOrEqual(120);
  act(() => last.click());
  expect(pick).toHaveBeenCalledWith("199999", 199999);
  act(() => last.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })));
  expect(document.activeElement?.getAttribute("data-index")).toBe("0");
  render("123456");
  expect(grid.querySelector('button[data-index="123456"]')?.getAttribute("aria-current")).toBe(
    "true",
  );
  expect(grid.querySelectorAll("button").length).toBeLessThanOrEqual(120);
  const shortcut = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === "Primeira errada",
  )!;
  act(() => shortcut.click());
  expect(pick).toHaveBeenCalledWith("1", 1);
});

it("retains every number and the original layout for short lists", () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({ id: String(i), correct: undefined }));
  act(() =>
    root.render(
      <FilteredQuestionNav entries={entries} current="5" pending={new Set()} onPick={vi.fn()} />,
    ),
  );
  const grid = host.querySelector(".bank-question-grid")!;
  expect(grid.children.length).toBe(12);
  expect(grid.querySelector('button[tabindex="0"]')?.getAttribute("data-index")).toBe("5");
});
