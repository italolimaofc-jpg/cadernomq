import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { summaryImageUrl, toSummaryHtml } from "@/lib/summary-content";

const mock = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/images", () => ({ uploadImage: mock.uploadImage }));
afterEach(cleanup);

it("only accepts HTTPS image addresses, rejecting credentials and local addresses", () => {
  expect(summaryImageUrl(" https://cdn.example.org/image?format=webp ")).toBe("https://cdn.example.org/image?format=webp");
  for (const url of [
    "javascript:alert(1)", "data:image/png;base64,A", "http://example.org/a.png", "https://localhost/a.png",
    "https://169.254.169.254/a.png", "https://[::1]/a.png", "https://user:secret@example.org/a.png", "//example.org/a",
  ]) expect(summaryImageUrl(url)).toBeNull();
});

it("inserts at the toolbar selection without an upload and keeps the URL in reading mode", async () => {
  const change = vi.fn();
  render(<RichSummaryEditor content="<p>Anotação</p>" onChange={change} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  fireEvent.click(screen.getByRole("button", { name: "Inserir imagem por link" }));
  const input = screen.getByRole("textbox", { name: "Link da imagem" });
  fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("alert")).toHaveTextContent("endereço HTTPS");
  expect(editor.querySelector("img")).toBeNull();
  fireEvent.change(input, { target: { value: "https://cdn.example.org/figura.png" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Descrição da imagem (opcional)" }), { target: { value: "Ilustração" } });
  fireEvent.keyDown(input, { key: "Enter" });
  const image = editor.querySelector("img");
  expect(image).toHaveAttribute("src", "https://cdn.example.org/figura.png");
  expect(image).toHaveAttribute("alt", "Ilustração");
  expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
  expect(editor).toHaveTextContent("Anotação");
  const html = toSummaryHtml(change.mock.lastCall?.[0] as string);
  expect(html).toContain('src="https://cdn.example.org/figura.png"');
  expect(html).toContain('referrerpolicy="no-referrer"');
  expect(mock.uploadImage).not.toHaveBeenCalled();
});

it("replaces only /imagem at the end of a paragraph and keeps text on cancel", async () => {
  render(<RichSummaryEditor content="<p>Primeiro</p><p>/imagem</p>" onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  const arrangeCaret = () => {
    const paragraph = editor.querySelector("p:last-child");
    const text = paragraph?.firstChild;
    if (!text || !text.textContent) throw new Error("slash command missing");
    editor.focus();
    const selection = window.getSelection();
    selection?.collapse(text, text.textContent.length);
    document.dispatchEvent(new Event("selectionchange"));
  };
  act(arrangeCaret);
  await waitFor(() => expect(window.getSelection()?.anchorNode?.textContent).toBe("/imagem"));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(screen.getByRole("textbox", { name: "Link da imagem" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar link" }));
  expect(editor).toHaveTextContent("/imagem");
  act(arrangeCaret);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  fireEvent.keyDown(editor, { key: "Enter" });
  const input = screen.getByRole("textbox", { name: "Link da imagem" });
  fireEvent.change(input, { target: { value: "https://cdn.example.org/a.png" } });
  fireEvent.click(screen.getByRole("button", { name: "Inserir no resumo" }));
  expect(editor.querySelector("img")).toHaveAttribute("src", "https://cdn.example.org/a.png");
  expect(editor).toHaveTextContent("Primeiro");
  expect(editor).not.toHaveTextContent("/imagem");
});
