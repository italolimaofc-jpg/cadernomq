import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { toSummaryHtml } from "@/lib/summary-content";

vi.mock("@/lib/images", () => ({ uploadImage: vi.fn() }));
afterEach(cleanup);
async function setup(content = "<p>Texto clínico</p>") {
  const changed = vi.fn(), save = vi.fn();
  render(<RichSummaryEditor content={content} onChange={changed} onUploading={vi.fn()} onSaveShortcut={save} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  const key = (key: string, options: Partial<KeyboardEventInit> = {}) =>
    fireEvent.keyDown(editor, { key, ctrlKey: true, ...options });
  return { editor, key, changed, save };
}
it("usa os comandos do Word PT-BR para negrito, itálico, sublinhado e salvar", async () => {
  const { editor, key, save } = await setup();
  key("a");
  expect(key("n")).toBe(false);
  expect(editor.querySelector("strong")).toHaveTextContent("Texto clínico");
  expect(key("i")).toBe(false);
  expect(editor.querySelector("em")).toHaveTextContent("Texto clínico");
  expect(key("s")).toBe(false);
  expect(editor.querySelector("u")).toHaveTextContent("Texto clínico");
  expect(save).not.toHaveBeenCalled();
  expect(key("b")).toBe(false);
  expect(save).toHaveBeenCalledTimes(1);
  expect(editor.querySelector("strong")).toHaveTextContent("Texto clínico");
  expect(key(" ")).toBe(false);
  expect(editor.querySelector("strong,em,u")).toBeNull();
});
it("alinha e justifica, preservando o alinhamento ao salvar e reabrir", async () => {
  const { editor, key, changed } = await setup();
  for (const [shortcut, align] of [["e","center"], ["r","right"], ["q","left"], ["j","justify"]] as const) {
    expect(key(shortcut)).toBe(false);
    expect(editor.querySelector("p")).toHaveStyle({ textAlign: align });
  }
  expect(toSummaryHtml(changed.mock.lastCall?.[0] as string)).toContain("text-align: justify");
});
it("aplica listas e mantém atalhos nativos compatíveis", async () => {
  const { editor, key } = await setup();
  expect(key("l", {shiftKey:true})).toBe(false);
  expect(editor.querySelector("ul li")).toHaveTextContent("Texto clínico");
  expect(key("/")).toBe(false);
  expect(editor.querySelector("ol li")).toHaveTextContent("Texto clínico");
  expect(key("z")).toBe(false);
  expect(editor.querySelector("ol li")).toBeNull();
  expect(editor).toHaveTextContent("Texto clínico");
  expect(key("y")).toBe(false);
  expect(editor.querySelector("ol li")).toHaveTextContent("Texto clínico");
  expect(key("s", {altKey:true})).toBe(true);
});
it("não dispara os atalhos quando o foco está fora do editor", async () => {
  const { editor, save } = await setup();
  fireEvent.keyDown(document.body, {key:"b", ctrlKey:true});
  fireEvent.keyDown(document.body, {key:"n", ctrlKey:true});
  expect(save).not.toHaveBeenCalled();
  expect(editor.querySelector("strong")).toBeNull();
});
