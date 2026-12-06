import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { toSummaryHtml } from "@/lib/summary-content";
import { summarySlashOptions } from "@/lib/summary-slash";

vi.mock("@/lib/images", () => ({ uploadImage: vi.fn() }));
vi.mock("@/components/SummarySelectionCard", () => ({ SummarySelectionCard: () => null }));
afterEach(cleanup);

async function placeCaretAtEnd() {
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  const last = editor.querySelector("p:last-child")?.firstChild;
  if (!last?.textContent) throw new Error("Missing command line");
  act(() => {
    editor.focus();
    window.getSelection()?.collapse(last, last.textContent!.length);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await waitFor(() => expect(window.getSelection()?.anchorNode).toBe(last));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); });
  // ProseMirror refreshes its internal selection on the keyboard path too.
  return editor;
}

it("finds commands by prefix and omits the outline command when not supplied", () => {
  expect(summarySlashOptions("", true).map(o => o.id)).toEqual(["imagem", "tabela", "checklist", "destaque", "sumario"]);
  expect(summarySlashOptions("su", false)).toEqual([]);
});

it("shows all commands for / and inserts the selected table by keyboard", async () => {
  render(<RichSummaryEditor content="<p>Não altere esta linha.</p><p>/</p>" onChange={vi.fn()} onUploading={vi.fn()} onShowOutline={vi.fn()} />);
  const editor = await placeCaretAtEnd();
  fireEvent.keyDown(editor, { key: "ArrowDown" });
  const menu = screen.getByRole("listbox", { name: "Comandos do resumo" });
  expect(within(menu).getAllByRole("option")).toHaveLength(5);
  expect(within(menu).getByRole("option", { name: /^Tabela/ })).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(editor.querySelectorAll("tr")).toHaveLength(3);
  expect(editor.querySelectorAll("th")).toHaveLength(3);
  expect(editor).toHaveTextContent("Não altere esta linha.");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("creates a task list from /checklist", async () => {
  render(<RichSummaryEditor content="<p>Estudo anterior</p><p>/checklist</p>" onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await placeCaretAtEnd();
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(editor.querySelector('[data-type="taskList"]')).toBeInTheDocument();
  expect(editor.querySelector('input[type="checkbox"]')).toBeInTheDocument();
  expect(editor).toHaveTextContent("Estudo anterior");
  expect(editor).not.toHaveTextContent("/checklist");
});

it("preserves a distinct editable highlight through HTML sanitization", async () => {
  const change = vi.fn();
  render(<RichSummaryEditor content="<p>/destaque</p>" onChange={change} onUploading={vi.fn()} />);
  const editor = await placeCaretAtEnd();
  fireEvent.keyDown(editor, { key: "Enter" });
  const callout = editor.querySelector('aside[data-summary-callout="true"]');
  expect(callout?.querySelector("p")).toBeInTheDocument();
  expect(toSummaryHtml(change.mock.lastCall?.[0] as string)).toContain('<aside data-summary-callout="true">');
  expect(toSummaryHtml('<aside data-summary-callout="true"><p>Conceito</p><script>alert(1)</script></aside>')).toBe('<aside data-summary-callout="true"><p>Conceito</p></aside>');
});

it("accepts /sumário with an accent and does not add a block to the document", async () => {
  const show = vi.fn();
  render(<RichSummaryEditor content="<p>Texto anterior</p><p>/sumário</p>" onChange={vi.fn()} onUploading={vi.fn()} onShowOutline={show} />);
  const editor = await placeCaretAtEnd();
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(show).toHaveBeenCalledOnce();
  expect(editor.querySelectorAll("p")).toHaveLength(2);
  expect(editor).toHaveTextContent("Texto anterior");
  expect(editor).not.toHaveTextContent("/sumário");
});

it("dismisses suggestions without consuming the literal slash", async () => {
  render(<RichSummaryEditor content="<p>/</p>" onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await placeCaretAtEnd();
  fireEvent.keyDown(editor, { key: "ArrowDown" });
  const menu = screen.getByRole("listbox");
  fireEvent(menu, new Event("summary-slash:dismiss", { bubbles: true }));
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(editor).toHaveTextContent("/");
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(editor.querySelector("img")).toBeNull();
});
