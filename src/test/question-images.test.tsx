import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QuestionCard } from "@/components/QuestionCard";
import { QuestionImages } from "@/components/QuestionImages";
import { handleNativeBack } from "@/lib/native-back";
import type { Question } from "@/lib/store";

vi.mock("@/lib/native", () => ({ nativeFeedback: vi.fn() }));

const images = ["/figura-a.png", "/figura-b.png"];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("abre a miniatura escolhida no site, amplia e volta para o mesmo botão", async () => {
  const url = window.location.href;
  render(<QuestionImages images={images} questionNumber={7} />);
  const second = screen.getByRole("button", { name: "Abrir imagem 2 em tela cheia" });
  fireEvent.click(second);
  const viewer = screen.getByRole("dialog", { name: "Imagens da questão 7" });
  expect(within(viewer).getByRole("img")).toHaveAttribute("src", images[1]);
  expect(within(viewer).getByRole("button", { name: "Próxima imagem" })).toBeDisabled();
  fireEvent.click(within(viewer).getByRole("button", { name: "Ampliar" }));
  expect(within(viewer).getByRole("region", { name: /imagem ampliada/i })).toBeInTheDocument();
  fireEvent.click(within(viewer).getByRole("button", { name: "Ajustar à tela" }));
  fireEvent.keyDown(within(viewer).getByRole("button", { name: "Fechar imagem" }), { key: "ArrowLeft" });
  expect(within(viewer).getByRole("img")).toHaveAttribute("src", images[0]);
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(second).toHaveFocus());
  expect(window.location.href).toBe(url);
});

it("permite fechar via Voltar do Android e lidar com imagem indisponível", () => {
  render(<QuestionImages images={images} questionNumber={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Abrir imagem 1 em tela cheia" }));
  const viewer = screen.getByRole("dialog");
  fireEvent.error(within(viewer).getByRole("img"));
  expect(within(viewer).getByRole("alert")).toHaveTextContent("Não foi possível carregar");
  expect(within(viewer).getByRole("button", { name: "Ampliar" })).toBeDisabled();
  fireEvent.click(within(viewer).getByRole("button", { name: "Próxima imagem" }));
  expect(within(viewer).getByRole("img")).toHaveAttribute("src", images[1]);
  act(() => { expect(handleNativeBack()).toBe(true); });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(handleNativeBack()).toBe(false);
});

it("não muda o estado de uma questão respondida ao abrir e fechar a imagem", () => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  const question: Question = {
    id: "q", source: "Exemplo", area: "Pediatria", subject: "Crescimento",
    statement: "Observe a figura.", options: [{ letter: "A", text: "Primeira" }, { letter: "B", text: "Segunda" }],
    answer: "A", explanation: null, images, tags: [],
  };
  const answer = vi.fn();
  render(<QuestionCard q={question} index={1} onAnswer={answer} />);
  fireEvent.click(screen.getByRole("button", { name: /Primeira/ }));
  expect(screen.getByText("Você acertou!")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Abrir imagem 1 em tela cheia" }));
  fireEvent.click(screen.getByRole("button", { name: "Fechar imagem" }));
  expect(screen.getByText("Você acertou!")).toBeVisible();
  expect(answer).toHaveBeenCalledTimes(1);
});

it("limita a miniatura isolada e mantém uma coluna por padrão", () => {
  render(<QuestionImages images={images.slice(0, 1)} questionNumber={7} />);
  const group = screen.getByRole("group", { name: "Miniaturas da questão 7" });
  expect(group).toHaveClass("grid-cols-1");
  expect(group).not.toHaveClass("sm:grid-cols-2");
  expect(group.querySelector("figure")).toHaveClass("md:max-w-[50%]");
  expect(within(group).getByRole("img")).toHaveClass("max-w-full", "max-h-64", "object-contain");
});

it("mostra a disposição salva e as legendas sem oferecer edição a quem resolve", () => {
  render(<QuestionImages images={images} questionNumber={7} presentation={{ layout: "side-by-side", captions: ["Primeiro corte", "Segundo corte"] }} />);
  const group = screen.getByRole("group", { name: "Miniaturas da questão 7" });
  expect(group).toHaveClass("grid-cols-1", "sm:grid-cols-2");
  expect(within(group).getAllByRole("img").map(img => img.getAttribute("src"))).toEqual(images);
  expect(within(group).getByRole("button", { name: "Abrir imagem 2 em tela cheia" })).toHaveAccessibleDescription("Segundo corte");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

  fireEvent.click(within(group).getByRole("button", { name: "Abrir imagem 2 em tela cheia" }));
  const viewer = screen.getByRole("dialog", { name: "Imagens da questão 7" });
  expect(within(viewer).getByText("Segundo corte")).toBeVisible();
  fireEvent.click(within(viewer).getByRole("button", { name: "Imagem anterior" }));
  expect(within(viewer).getByText("Primeiro corte")).toBeVisible();
});
