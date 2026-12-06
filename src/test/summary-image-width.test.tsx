import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { toSummaryHtml } from "@/lib/summary-content";
import { summaryImageWidth } from "@/lib/summary-image-width";

afterEach(cleanup);
const image = "https://cdn.example.org/figura.png";

it("só usa porcentagens inteiras seguras na leitura", () => {
  for (const value of [null, 9, 101, "", "50%", "55; color: red", "Infinity", "3e1", 45.5]) {
    expect(summaryImageWidth(value)).toBeNull();
  }
  expect(summaryImageWidth("55")).toBe(55);

  const html = toSummaryHtml(
    `<figure data-summary-image="true" data-summary-image-width="45" style="position:fixed"><img src="${image}" alt="Exemplo"></figure>
     <figure data-summary-image="true" data-summary-image-width="500" style="width:500%"><img src="${image}"></figure>`,
  );
  const figures = new DOMParser().parseFromString(html, "text/html").querySelectorAll("figure");
  expect(figures[0]?.getAttribute("style")).toBe("width: 45%");
  expect(figures[1]?.hasAttribute("style")).toBe(false);
  expect(figures[1]?.hasAttribute("data-summary-image-width")).toBe(false);
});

it("redimensiona apenas a figura selecionada, preserva a fonte e recupera o tamanho ao reabrir", async () => {
  const changed = vi.fn();
  render(<RichSummaryEditor content={`<p>Notas</p><img src="${image}" alt="Primeira"><img src="https://cdn.example.org/segunda.png" alt="Segunda">`}
    onChange={changed} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  const pick = await within(editor).findByRole("button", { name: "Ajustar imagem: Primeira" });
  fireEvent.click(pick);
  const controls = await within(editor).findByRole("group", { name: "Ajustar tamanho da imagem" });
  const slider = within(controls).getByRole("slider", { name: "Largura da imagem" });
  fireEvent.change(slider, { target: { value: "45" } });
  expect(slider).toHaveValue("45");
  expect(editor.querySelectorAll("figure")[0]).toHaveStyle({ width: "45%" });
  expect(editor.querySelectorAll("figure")[1]).not.toHaveAttribute("data-summary-image-width");
  expect(editor.querySelector("figcaption a")).toHaveAttribute("href", image);
  const saved = changed.mock.lastCall?.[0] as string;
  expect(saved).toContain('data-summary-image-width="45"');
  expect(saved).not.toContain("Largura da imagem");
  expect(saved).toContain("Fonte:");

  cleanup();
  render(<RichSummaryEditor content={saved} onChange={vi.fn()} onUploading={vi.fn()} />);
  const reopened = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  expect(reopened.querySelector("figure")).toHaveStyle({ width: "45%" });
  fireEvent.click(within(reopened).getByRole("button", { name: "Ajustar imagem: Primeira" }));
  fireEvent.click(within(reopened).getByRole("button", { name: "Automático" }));
  expect(reopened.querySelector("figure")).not.toHaveAttribute("data-summary-image-width");
});
