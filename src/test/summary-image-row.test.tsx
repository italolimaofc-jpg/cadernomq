import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { toSummaryHtml } from "@/lib/summary-content";

afterEach(cleanup);
const row = '[data-summary-image-row="true"]';
const a = '<figure data-summary-image="true" data-summary-image-width="45"><img src="https://example.org/a.png" alt="Primeira"><figcaption>Fonte: <a href="https://example.org/fonte-a">Página</a></figcaption></figure>';
const b = '<img src="https://example.org/b.png" alt="Segunda">';

it("junta figuras adjacentes em ordem e mantém o conjunto, a fonte e a largura ao reabrir", async () => {
  const changed = vi.fn();
  render(<RichSummaryEditor content={a + "<p></p>" + b} onChange={changed} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  fireEvent.click(await within(editor).findByRole("button", { name: "Ajustar imagem: Segunda" }));
  fireEvent.click(within(editor).getByRole("button", { name: "Lado a lado" }));
  const grouped = editor.querySelector(row);
  expect(grouped).toBeInTheDocument();
  expect([...grouped!.querySelectorAll("img")].map(img => img.alt)).toEqual(["Primeira", "Segunda"]);
  expect(grouped?.querySelector("figure")).toHaveAttribute("data-summary-image-width", "45");
  expect(grouped?.querySelector("figcaption a")).toHaveAttribute("href", "https://example.org/fonte-a");

  const html = toSummaryHtml(changed.mock.lastCall?.[0] as string);
  expect(html).toContain('data-summary-image-row="true"');
  cleanup();
  render(<RichSummaryEditor content={html} onChange={vi.fn()} onUploading={vi.fn()} />);
  const reopened = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  await within(reopened).findByRole("button", { name: "Ajustar imagem: Primeira" });
  expect(reopened.querySelector(row)?.querySelectorAll("figure")).toHaveLength(2);
  fireEvent.click(within(reopened).getByRole("button", { name: "Ajustar imagem: Segunda" }));
  fireEvent.click(within(reopened).getByRole("button", { name: "Separar imagens" }));
  expect(reopened.querySelector(row)).toBeNull();
  expect([...reopened.querySelectorAll("img")].map(img => img.alt)).toEqual(["Primeira", "Segunda"]);
  expect(reopened.querySelector("figure")).toHaveAttribute("data-summary-image-width", "45");
});

it("não agrupa figuras que têm texto entre elas", async () => {
  render(<RichSummaryEditor content={a + "<p>Texto entre figuras</p>" + b} onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  fireEvent.click(await within(editor).findByRole("button", { name: "Ajustar imagem: Primeira" }));
  expect(within(editor).getByRole("button", { name: "Lado a lado" })).toBeDisabled();
  expect(editor).toHaveTextContent("Texto entre figuras");
});
