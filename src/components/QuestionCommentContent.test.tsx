// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QuestionCommentContent } from "./QuestionCommentContent";

afterEach(cleanup);

describe("QuestionCommentContent", () => {
  it("formats published plain-text comments without changing their words", () => {
    const { container } = render(<QuestionCommentContent text={[
      "Resumo do conteúdo", "Texto do resumo.", "", "Resolução", "Resposta mais defensável: B.",
      "A) Primeira opção.", "B) Segunda opção.", "", "Pontos-chave", "• Ponto um.", "• Ponto dois.",
      "", "Atenção", "Nota de ambiguidade.", "", "Fontes consultadas", "• Diretriz: https://example.org/fonte.",
    ].join("\n")} />);
    for (const title of ["Resumo do conteúdo", "Resolução", "Pontos-chave", "Atenção", "Fontes consultadas"]) {
      expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    }
    expect(container.querySelector("strong")?.textContent).toBe("A)");
    expect(screen.getByText("Resposta mais defensável: B.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "https://example.org/fonte" }).getAttribute("href")).toBe("https://example.org/fonte");
    expect(screen.getByText("Nota de ambiguidade.")).toBeTruthy();
  });

  it("conserves plain comments and formats safe inline markup", () => {
    const { container } = render(<QuestionCommentContent text={"Primeira linha\n**Destacar** e <u>sublinhar</u>."} />);
    expect(container.querySelector("p")?.textContent).toBe("Primeira linha\nDestacar e sublinhar.");
    expect(container.querySelector("strong")?.textContent).toBe("Destacar");
    expect(container.querySelector("u")?.textContent).toBe("sublinhar");
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("accepts section titles in basic Markdown and labeled source links", () => {
    render(<QuestionCommentContent text={"### **Resumo do conteúdo**\nExplicação.\n## **Fontes consultadas**\n- [Referência](https://example.org/ref)"} />);
    expect(screen.getByRole("heading", { name: "Resumo do conteúdo" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Referência" }).getAttribute("href")).toBe("https://example.org/ref");
  });

  it("does not mount arbitrary HTML or non-HTTP links", () => {
    const { container } = render(<QuestionCommentContent text={'<img src=x onerror="alert(1)"> [Teste](javascript:alert(1))'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.textContent).toContain("<img");
  });

  it("preserves legacy comment tables", async () => {
    render(<QuestionCommentContent text={"| Coluna |\n| --- |\n| Valor |"} />);
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Valor" })).toBeTruthy();
  });
  it("renders scientific names in italics without treating multiplication as markup", () => {
    const { container } = render(<QuestionCommentContent text={"Resumo do conteúdo\nColonização por *Staphylococcus aureus*.\n\nResolução\nA) *S. aureus* e 2 * 3 * 4."} />);
    expect(Array.from(container.querySelectorAll("em"), (item) => item.textContent)).toEqual(["Staphylococcus aureus", "S. aureus"]);
    expect(screen.getByText("e 2 * 3 * 4.")).toBeTruthy();
  });

  it("keeps a bold alternative phrase intact and does not bold the prose between tokens", () => {
    const { container } = render(<QuestionCommentContent text={"**Resumo do conteúdo**\nSíntese.\n\n**Resolução**\n**A) Correta — biópsia.** A fotografia justifica **biópsia da lesão cervical visível**, ou encaminhamento.\n**B)** Incorreta."} />);
    expect(Array.from(container.querySelectorAll("strong"), (item) => item.textContent)).toEqual(["A) Correta — biópsia.", "biópsia da lesão cervical visível", "B)"]);
    expect(container.textContent).not.toContain("**");
    expect(screen.getByText(/A fotografia justifica/).textContent).toContain("A fotografia justifica biópsia da lesão cervical visível, ou encaminhamento.");
  });

  it("splits run-together alternatives in their original order and recognizes legacy section names", () => {
    const { container } = render(<QuestionCommentContent text={[
      "**Resumo do conteúdo**", "Resumo de exemplo.", "**Resolução**",
      "B) Correta. Primeiro argumento. A) Incorreta. **C)** Outra alternativa. D) Última alternativa.",
      "**Ponto-chave de prova**", "Texto de revisão.", "**Referência:** Título da fonte. https://example.org/artigo",
    ].join("\n")} />);
    const paragraphs = Array.from(container.querySelectorAll("section:nth-of-type(2) p"));
    expect(paragraphs.map((paragraph) => paragraph.querySelector("strong")?.textContent))
      .toEqual(["B)", "A)", "C)", "D)"]);
    expect(paragraphs[0]?.textContent).toContain("Primeiro argumento.");
    expect(screen.getByRole("heading", { name: "Pontos-chave" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Fontes consultadas" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "https://example.org/artigo" }).getAttribute("href")).toBe("https://example.org/artigo");
  });

  it("does not split an inline mention or break a bold span that contains two labels", () => {
    const { container } = render(<QuestionCommentContent text={[
      "Resumo do conteúdo", "Texto de exemplo.", "Resolução",
      "B) A frase usa vitamina A) como exemplo.",
      "**A) Correta. B) Comparação.**",
    ].join("\n")} />);
    expect(container.querySelectorAll("section:nth-of-type(2) p")).toHaveLength(2);
    expect(screen.getByText("A) Correta. B) Comparação.").tagName).toBe("STRONG");
  });
});
