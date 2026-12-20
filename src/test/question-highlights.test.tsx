import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QuestionCard } from "@/components/QuestionCard";
import type { Question } from "@/lib/store";

const question: Question = {
  id: "q",
  source: "Teste",
  area: "Estudo",
  subject: "Fontes",
  statement: "Primeira sentença. Segunda sentença.",
  options: [
    { letter: "A", text: "Fonte primária" },
    { letter: "B", text: "Fonte secundária" },
  ],
  answer: "A",
  explanation: null,
  images: [],
};

function Card({
  initial = [],
  answer,
  q = question,
}: {
  initial?: string[];
  answer: (selection: string) => void;
  q?: Question;
}) {
  const [marks, setMarks] = useState(initial);
  return (
    <QuestionCard q={q} index={1} highlights={marks} onHighlights={setMarks} onAnswer={answer} />
  );
}

function endpoint(field: Element, index: number): [Node, number] {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = (node as Text).length;
    if (index <= length) return [node, index];
    index -= length;
  }
  throw Error("Seleção fora do texto");
}

function select(field: Element, start: number, end: number, lastField = field) {
  const range = document.createRange();
  range.setStart(...endpoint(field, start));
  range.setEnd(...endpoint(lastField, end));
  act(() => {
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

function choose(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function marks() {
  return Array.from(document.querySelectorAll("mark"), (node) => [
    node.closest("[data-hl-field]")?.getAttribute("data-hl-field"),
    node.dataset["color"],
    node.textContent,
  ]);
}

const field = (name: string) => document.querySelector(`[data-hl-field="${name}"]`)!;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [{ left: 160, top: 160, width: 50, bottom: 180 }],
  });
});

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  vi.unstubAllGlobals();
});

it("exibe a barra automaticamente, grifa o intervalo exato e divide as cores nas sobreposições", () => {
  render(<Card answer={vi.fn()} />);
  select(field("s"), 0, 17);
  expect(screen.getByRole("group", { name: "Grifos da questão" }).parentElement).toBe(
    document.body,
  );
  choose("Grifar em amarelo");
  select(field("s"), 9, 26);
  choose("Grifar em azul");
  expect(marks()).toEqual([
    ["s", "yellow", "Primeira "],
    ["s", "blue", "sentença. Segunda"],
  ]);
  select(field("s"), 11, 15);
  choose("Apagar grifo da seleção");
  expect(marks()).toEqual([
    ["s", "yellow", "Primeira "],
    ["s", "blue", "se"],
    ["s", "blue", "ça. Segunda"],
  ]);
  select(field("s"), 0, 1);
  choose("Limpar todos os grifos");
  expect(marks()).toEqual([]);
});

it("pinta alternativas antes e depois da resposta sem responder ao arrastar o texto", () => {
  const answer = vi.fn();
  render(<Card answer={answer} />);
  const option = screen.getByRole("button", { name: /Fonte primária/ });
  select(field("A"), 0, 5);
  fireEvent.click(option, { detail: 1 });
  expect(answer).not.toHaveBeenCalled();
  choose("Grifar em vermelho");
  option.focus();
  fireEvent.keyDown(option, { key: " " });
  fireEvent.keyUp(option, { key: " " });
  expect(answer).toHaveBeenCalledExactlyOnceWith("A", undefined, undefined);
  expect(option).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByText(/Você acertou!/)).toHaveFocus();
  select(field("B"), 6, 16);
  choose("Grifar em verde");
  fireEvent.click(option);
  expect(answer).toHaveBeenCalledTimes(1);
  expect(marks()).toEqual([
    ["A", "red", "Fonte"],
    ["B", "green", "secundária"],
  ]);
});

it("aceita seleções que cruzam alternativas e mantém os dois formatos antigos em amarelo", () => {
  render(<Card answer={vi.fn()} initial={["s:0:8", "Fonte"]} />);
  expect(marks()).toEqual([
    ["s", "yellow", "Primeira"],
    ["A", "yellow", "Fonte"],
    ["B", "yellow", "Fonte"],
  ]);
  select(field("A"), 7, 3, field("B"));
  choose("Grifar em azul");
  expect(marks()).toEqual([
    ["s", "yellow", "Primeira"],
    ["A", "yellow", "Fonte"],
    ["A", "blue", "rimária"],
    ["B", "blue", "Fon"],
    ["B", "yellow", "te"],
  ]);
});

it("mantém tabelas e a formatação interna dos trechos selecionados", async () => {
  const q = {
    ...question,
    statement: "| Exame | Resultado |\n| --- | --- |\n| **Hemoglobina** | 10 g/dL |",
  };
  render(<Card q={q} answer={vi.fn()} />);
  const cell = await screen.findByRole("cell", { name: "Hemoglobina" }, { timeout: 8_000 });
  const text = cell.querySelector("[data-hl-field]")!;
  select(text, 0, 4);
  choose("Grifar em verde");
  expect(cell.querySelector("strong mark")).toHaveTextContent("Hemo");
  expect(cell.querySelector("mark")).toHaveAttribute("data-color", "green");
}, 10_000);
