import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SummaryReader } from "@/components/SummaryReader";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { handleNativeBack } from "@/lib/native-back";

const content = `<h2>Texto do resumo</h2><div data-summary-image-row="true">
  <figure data-summary-image="true" data-summary-image-width="45"><img src="/fig-a.png" alt="Primeira figura">
    <figcaption>Fonte: <a href="https://acervo.example.org/a">Acervo</a></figcaption></figure>
  <figure data-summary-image="true"><img src="/fig-b.png" alt="Segunda figura"></figure>
</div><p>Fim do resumo</p>`;

afterEach(cleanup);

it("prioriza a primeira de 250 imagens e conserva dimensões conhecidas e o original", () => {
  const figures = Array.from({ length: 250 }, (_, index) =>
    `<figure><img src="/imagem-${index}.png" width="640" height="480" alt="Figura ${index + 1}"></figure>`,
  ).join("");
  const { container } = render(<SummaryReader content={figures} />);
  const images = container.querySelectorAll("img");
  expect(images).toHaveLength(250);
  expect(images[0]).toHaveAttribute("loading", "eager");
  expect(images[0]).toHaveAttribute("fetchpriority", "high");
  expect(container.querySelectorAll('img[loading="lazy"][decoding="async"]')).toHaveLength(249);
  expect(images[249]).toHaveAttribute("width", "640");
  expect(images[249]).toHaveAttribute("height", "480");
  expect(images[249]).toHaveAttribute("src", "/imagem-249.png");
});

it("abre a figura na leitura, navega e volta ao resumo sem fechá-lo", async () => {
  const close = vi.fn();
  const changeFullscreen = vi.fn();
  render(<SummaryWorkspace open fullscreen title="Resumo de teste" onClose={close}
    onRestoreFocus={vi.fn()} onFullscreenChange={changeFullscreen}>
    <SummaryReader content={content} fullWidth />
  </SummaryWorkspace>);
  const trigger = screen.getByRole("button", { name: "Abrir imagem 2 em tela cheia" });
  fireEvent.click(trigger);
  const gallery = screen.getByRole("dialog", { name: "Imagens do resumo" });
  expect(within(gallery).getByRole("img", { name: "Segunda figura" })).toHaveAttribute("src", "/fig-b.png");
  fireEvent.click(within(gallery).getByRole("button", { name: "Imagem anterior" }));
  expect(within(gallery).getByRole("img", { name: "Primeira figura" })).toHaveAttribute("referrerpolicy", "no-referrer");
  fireEvent.click(within(gallery).getByRole("button", { name: "Ampliar" }));
  expect(within(gallery).getByRole("region", { name: /imagem ampliada/i })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Imagens do resumo" })).not.toBeInTheDocument());
  expect(screen.getByRole("dialog", { name: "Resumo de teste" })).toBeInTheDocument();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(close).not.toHaveBeenCalled();
  expect(changeFullscreen).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Acervo" })).toHaveAttribute("href", "https://acervo.example.org/a");
});

it("mantém o hiperlink de uma imagem e oferece ação separada, sem aceitar HTML interativo da origem", () => {
  render(<SummaryReader content={'<p><a href="https://acervo.example.org/a"><img src="/fig-a.png" alt="Vinculada"></a></p><button data-summary-image-index="0">Injetado</button>'} />);
  expect(screen.getByRole("link", { name: "Vinculada" })).toHaveAttribute("href", "https://acervo.example.org/a");
  expect(screen.queryByRole("button", { name: "Injetado" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Abrir imagem 1 em tela cheia" }));
  expect(within(screen.getByRole("dialog")).getByRole("img", { name: "Vinculada" })).toBeInTheDocument();
});

it("usa a ordem do editor e só fecha o visualizador pelo Voltar do Android", async () => {
  const change = vi.fn();
  const close = vi.fn();
  render(<SummaryWorkspace open fullscreen={false} title="Editar resumo" onClose={close}
    onRestoreFocus={vi.fn()} onFullscreenChange={vi.fn()}>
    <RichSummaryEditor content={content} onChange={change} onUploading={vi.fn()} />
  </SummaryWorkspace>);
  await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  const trigger = await screen.findByRole("button", { name: "Abrir imagem em tela cheia: Segunda figura" });
  fireEvent.click(trigger);
  const gallery = screen.getByRole("dialog", { name: "Imagens do resumo" });
  expect(within(gallery).getByRole("img", { name: "Segunda figura" })).toBeInTheDocument();
  fireEvent.click(within(gallery).getByRole("button", { name: "Imagem anterior" }));
  expect(within(gallery).getByRole("img", { name: "Primeira figura" })).toBeInTheDocument();
  act(() => { expect(handleNativeBack()).toBe(true); });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole("dialog", { name: "Editar resumo" })).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Ajustar imagem: Primeira figura" }));
  expect(screen.getByRole("slider", { name: "Largura da imagem" })).toHaveAttribute("aria-valuetext", "45%");
});
