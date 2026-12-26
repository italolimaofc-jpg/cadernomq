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
  fireEvent.keyDown(within(viewer).getByRole("button", { name: "Fechar imagem" }), {
    key: "ArrowLeft",
  });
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
  act(() => {
    expect(handleNativeBack()).toBe(true);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(handleNativeBack()).toBe(false);
});

it("não muda o estado de uma questão respondida ao abrir e fechar a imagem", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const question: Question = {
    id: "q",
    source: "Exemplo",
    area: "Pediatria",
    subject: "Crescimento",
    statement: "Observe a figura.",
    options: [
      { letter: "A", text: "Primeira" },
      { letter: "B", text: "Segunda" },
    ],
    answer: "A",
    explanation: null,
    images,
    tags: [],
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
  render(
    <QuestionImages
      images={images}
      questionNumber={7}
      presentation={{ layout: "side-by-side", captions: ["Primeiro corte", "Segundo corte"] }}
    />,
  );
  const group = screen.getByRole("group", { name: "Miniaturas da questão 7" });
  expect(group).toHaveClass("grid-cols-1", "sm:grid-cols-2");
  expect(
    within(group)
      .getAllByRole("img")
      .map((img) => img.getAttribute("src")),
  ).toEqual(images);
  expect(
    within(group).getByRole("button", { name: "Abrir imagem 2 em tela cheia" }),
  ).toHaveAccessibleDescription("Segundo corte");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

  fireEvent.click(within(group).getByRole("button", { name: "Abrir imagem 2 em tela cheia" }));
  const viewer = screen.getByRole("dialog", { name: "Imagens da questão 7" });
  expect(within(viewer).getByText("Segundo corte")).toBeVisible();
  fireEvent.click(within(viewer).getByRole("button", { name: "Imagem anterior" }));
  expect(within(viewer).getByText("Primeiro corte")).toBeVisible();
});

it("recolhe o comentário sem ocultar o gabarito e reinicia a abertura ao tentar de novo", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const question: Question = {
    id: "q-comentario",
    source: "Exemplo",
    area: "Ginecologia",
    subject: "Endometriose",
    statement: "Enunciado de exemplo.",
    options: [
      { letter: "A", text: "Primeira" },
      { letter: "B", text: "Segunda" },
    ],
    answer: "A",
    explanation: "Resumo do conteúdo da questão.",
    images: [],
    tags: [],
  };
  const answer = vi.fn();
  render(<QuestionCard q={question} index={1} onAnswer={answer} fresh />);
  expect(screen.queryByRole("button", { name: "Mostrar comentários" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Segunda/ }));
  expect(screen.getByRole("status")).toHaveTextContent("Resposta correta: A");
  const toggle = screen.getByRole("button", { name: "Mostrar comentários" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(question.explanation!)).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.getByRole("button", { name: "Ocultar comentários" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(screen.getByText(question.explanation!)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Ocultar comentários" }));
  expect(screen.queryByText(question.explanation!)).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Resposta correta: A");
  fireEvent.click(screen.getByRole("button", { name: "Mostrar comentários" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações da questão" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Refazer questão" }));
  fireEvent.click(screen.getByRole("button", { name: /Primeira/ }));
  expect(screen.getByRole("button", { name: "Mostrar comentários" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(answer).toHaveBeenCalledTimes(2);
});

it("não oferece Mostrar comentários para texto em branco nem recolhe a resposta modelo", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const question: Question = {
    id: "q-sem-comentario",
    source: "Exemplo",
    area: "Ginecologia",
    subject: "Endometriose",
    statement: "Enunciado de exemplo.",
    options: [
      { letter: "A", text: "Primeira" },
      { letter: "B", text: "Segunda" },
    ],
    answer: "A",
    explanation: "   ",
    images: [],
    tags: [],
  };
  const answer = vi.fn();
  const { rerender } = render(<QuestionCard q={question} index={1} onAnswer={answer} />);
  fireEvent.click(screen.getByRole("button", { name: /Primeira/ }));
  expect(screen.queryByRole("button", { name: "Mostrar comentários" })).not.toBeInTheDocument();
  rerender(
    <QuestionCard
      key="discursiva"
      q={{ ...question, id: "q-discursiva", options: [], explanation: "Exemplo de resposta." }}
      index={2}
      onAnswer={answer}
    />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Sua resposta" }), {
    target: { value: "Resposta do aluno" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ver resposta modelo" }));
  expect(screen.getByText("Exemplo de resposta.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mostrar comentários" })).not.toBeInTheDocument();
});

it("renderiza tabelas do comentário só quando o painel é aberto", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const question: Question = {
    id: "q-tabela",
    source: "Exemplo",
    area: "Ginecologia",
    subject: "Endometriose",
    statement: "Enunciado de exemplo.",
    options: [
      { letter: "A", text: "Primeira" },
      { letter: "B", text: "Segunda" },
    ],
    answer: "A",
    explanation: "| Tópico | Revisão |\n| --- | --- |\n| Conceito | Exemplo |",
    images: [],
    tags: [],
  };
  render(<QuestionCard q={question} index={1} onAnswer={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Primeira/ }));
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mostrar comentários" }));
  expect(await screen.findByRole("table")).toBeVisible();
});

it("formata a resposta modelo com o mesmo renderizador sem mudar a autoavaliação", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const question: Question = {
    id: "q-disc-formatada",
    source: "Exemplo",
    area: "Dermatologia",
    subject: "Dermatozoonoses",
    statement: "Enunciado de exemplo.",
    options: [],
    answer: null,
    images: [],
    tags: [],
    explanation: [
      "**Resumo do conteúdo**",
      "Comece pelo **conceito central**.",
      "**Resolução**",
      "- Primeiro passo.",
      "- Segundo passo.",
      "**Pontos-chave**",
      "Observe o <u>contexto</u>.",
      "**Atenção**",
      "Nota de contexto.",
      "**Referências para estudo**",
      "- [Diretriz](https://example.org/diretriz)",
    ].join("\n"),
  };
  const answer = vi.fn();
  render(<QuestionCard q={question} index={1} onAnswer={answer} />);
  expect(screen.queryByRole("heading", { name: "Resumo do conteúdo" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Sua resposta" }), {
    target: { value: "Minha resposta" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ver resposta modelo" }));
  expect(screen.getByText("Resposta modelo")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Resumo do conteúdo" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Atenção" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Referências para estudo" })).toBeVisible();
  expect(screen.getByText("conceito central").tagName).toBe("STRONG");
  expect(screen.getByText("contexto", { exact: true }).tagName).toBe("U");
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.getByRole("link", { name: "Diretriz" })).toHaveAttribute(
    "href",
    "https://example.org/diretriz",
  );
  expect(screen.queryByText(/\*\*Resumo do conteúdo\*\*/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Mostrar comentários" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Parcial" }));
  expect(answer).toHaveBeenCalledTimes(1);
});

it("repete a carga só da figura com falha e conserva o foco", () => {
  render(<QuestionImages images={images} questionNumber={7} />);
  const first = screen.getByAltText("Imagem 1 da questão 7");
  fireEvent.error(screen.getByAltText("Imagem 2 da questão 7"));
  const retry = screen.getByRole("button", { name: "Tentar novamente a imagem 2" });
  retry.focus();
  fireEvent.click(retry);
  expect(screen.getByAltText("Imagem 1 da questão 7")).toBe(first);
  expect(screen.getByAltText("Imagem 2 da questão 7")).toHaveAttribute("src", images[1]);
  expect(screen.getByRole("button", { name: "Abrir imagem 2 em tela cheia" })).toHaveFocus();
});

it("retira pistas do DOM até responder em modo prova", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const q: Question = {
    id: "exemplo",
    source: "Exemplo",
    area: "Clínica",
    subject: "Diagnóstico",
    statement: "Escolha a opção.",
    options: [
      { letter: "A", text: "Primeira" },
      { letter: "B", text: "Segunda" },
    ],
    answer: "A",
    explanation: "Comentário",
    images: [],
  };
  const answer = vi.fn();
  render(
    <QuestionCard
      q={q}
      index={1}
      forceExam
      onAnswer={answer}
      publicActions={<p>SIADH</p>}
      tags={["PTHrP"]}
      onTags={() => {}}
    />,
  );
  expect(document.body.textContent).not.toMatch(/SIADH|PTHrP|Diagnóstico|Aprofundar/);
  expect(answer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Primeira/ }));
  expect(answer).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toMatch(/SIADH|PTHrP|Diagnóstico|Aprofundar/);
  fireEvent.click(screen.getByRole("button", { name: /Segunda/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar resposta" }));
  expect(answer).toHaveBeenCalledOnce();
  expect(answer.mock.calls[0]?.[0]).toBe("B");
  expect(screen.getByText("SIADH")).toBeVisible();
});

it("não revela o modelo de discursiva do simulado até a etapa de correção", () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const q: Question = {
    id: "discursiva",
    source: "Teste",
    area: "Clínica",
    subject: "Diagnóstico",
    statement: "Qual a conduta?",
    options: [],
    answer: null,
    explanation: "Modelo reservado",
    images: [],
  };
  const onAnswer = vi.fn(),
    defer = vi.fn();
  const view = render(
    <QuestionCard q={q} index={1} forceExam onAnswer={onAnswer} deferDiscursive={defer} />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Sua resposta" }), {
    target: { value: "Resposta entregue" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar resposta" }));
  expect(defer).toHaveBeenCalledWith("Resposta entregue", undefined);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(screen.queryByText("Modelo reservado")).not.toBeInTheDocument();
  view.rerender(
    <QuestionCard
      q={q}
      index={1}
      forceExam
      onAnswer={onAnswer}
      pendingDiscursiveResponse="Resposta entregue"
    />,
  );
  expect(screen.getByText("Modelo reservado")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Sua resposta" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Acertei" }));
  expect(onAnswer).toHaveBeenCalledWith("acertou", undefined, "Resposta entregue");
});
