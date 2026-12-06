import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SummaryReader } from "@/components/SummaryReader";

const registry = new Map<string, Set<Range>>();
const html = "<p>alfa <strong>beta</strong> gama</p><p>delta e outro texto</p>";
const color = (value: string) => screen.getByRole("button", { name: `Grifar em ${value}` });
const erase = () => screen.getByRole("button", { name: "Apagar grifo da seleção" });
const all = () => screen.getByRole("button", { name: "Limpar todos os grifos" });
const texts = (value: string) => [...registry.get(`summary-session-${value}`) ?? []].map(range => range.toString());

function select(start: Node, a: number, end: Node, b: number) {
  const range = document.createRange();
  range.setStart(start, a);
  range.setEnd(end, b);
  act(() => {
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

beforeEach(() => {
  vi.stubGlobal("CSS", { highlights: registry });
  vi.stubGlobal("Highlight", Set);
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  registry.clear();
  vi.unstubAllGlobals();
});

it("grifa com várias cores, preservando o HTML e a formatação do resumo", () => {
  const { container } = render(<SummaryReader content={html} />);
  const prose = container.querySelector(".summary-prose")!;
  const original = prose.innerHTML;
  const first = prose.querySelector("p")!;
  const last = prose.querySelectorAll("p")[1]!.firstChild!;
  expect(color("amarelo")).toHaveAttribute("aria-disabled", "true");
  select(first.firstChild!, 0, first.querySelector("strong")!.firstChild!, 4);
  fireEvent.click(color("amarelo"));
  select(last, 0, last, 5);
  fireEvent.click(color("verde"));
  expect(texts("yellow")).toEqual(["alfa ", "beta"]);
  expect(texts("green")).toEqual(["delta"]);
  expect(prose.innerHTML).toBe(original);
});

it("troca a cor de um trecho, apaga apenas a seleção e limpa todos", () => {
  render(<SummaryReader content={html} />);
  const word = screen.getByText("beta").firstChild!;
  select(word, 0, word, 4);
  fireEvent.click(color("rosa"));
  select(word, 1, word, 3);
  fireEvent.click(color("azul"));
  expect(texts("pink")).toEqual(["b", "a"]);
  expect(texts("blue")).toEqual(["et"]);
  select(word, 0, word, 1);
  fireEvent.click(erase());
  expect(texts("pink")).toEqual(["a"]);
  expect(texts("blue")).toEqual(["et"]);
  fireEvent.click(all());
  expect(registry.size).toBe(0);
});

it("ignora a seleção fora do resumo, preserva o grifo na tela cheia e descarta ao sair", () => {
  const reader = (content: string, fullWidth = false) => <><p>Texto de fora</p><SummaryReader content={content} fullWidth={fullWidth} /></>;
  const { rerender, unmount } = render(reader(html));
  const word = screen.getByText("beta").firstChild!;
  const outside = screen.getByText("Texto de fora").firstChild!;
  select(outside, 0, outside, 4);
  expect(color("azul")).toHaveAttribute("aria-disabled", "true");
  select(word, 0, word, 4);
  fireEvent.click(color("azul"));
  rerender(reader(html, true));
  expect(texts("blue")).toEqual(["beta"]);
  rerender(reader("<p>Outro resumo</p>", true));
  expect(registry.size).toBe(0);
  const other = screen.getByText("Outro resumo").firstChild!;
  select(other, 0, other, 5);
  fireEvent.click(color("rosa"));
  expect(texts("pink")).toEqual(["Outro"]);
  unmount();
  expect(registry.size).toBe(0);
});

it("mantém o leitor normal quando o navegador não suporta grifos temporários", () => {
  vi.stubGlobal("Highlight", undefined);
  render(<SummaryReader content={html} />);
  expect(screen.getByText("beta")).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Grifos temporários" })).not.toBeInTheDocument();
});
