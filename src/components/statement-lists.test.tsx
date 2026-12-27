// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { parseStatementLists } from "./statement-lists";
import { TextWithTables, InsertTableButton } from "./RichText";
import { parseQuestionsJson } from "@/lib/json-import";

afterEach(cleanup);

const flattened = "Indicadores de sifilis congenita: -Taxa de deteccao. -Incidencia por 1000 nascidos vivos. -Gestantes tratadas. Assinale a alternativa correta.";

function assertSlices(text: string) {
  const xs = parseStatementLists(text).flatMap((b) => b.kind === "text" ? [b] : b.items);
  expect(xs.map((x) => x.text).join("")).toBe(text);
  for (const x of xs) expect(text.slice(x.offset, x.offset + x.text.length)).toBe(x.text);
}

describe("listas de enunciado", () => {
  it("renders a flattened legacy list with the original statement and instruction", () => {
    assertSlices(flattened);
    const target = "Incidencia por 1000 nascidos vivos";
    const offset = flattened.indexOf(target);
    const result = render(<TextWithTables text={flattened} hl={[`s:${offset}:${offset + target.length}:green`]} field="s" associationColumns />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("UL");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText(target).tagName).toBe("MARK");
    expect(screen.getByText("Assinale a alternativa correta.")).toBeTruthy();
    expect(result.container.textContent).toBe(flattened);
  });

  it("splits the seven flattened indicators and keeps the investigation outside the list", () => {
    const statement = "Em um município com 4.000 nascidos vivos em 2025, a Secretaria Municipal de Saúde analisa os indicadores de atenção ao pré-natal e de sífilis, após a imprensa divulgar aumento de casos de sífilis congênita: -Taxa de detecção de sífilis em gestantes: 32 por 1.000 nascidos vivos (em 2024: 30). -Incidência de sífilis congênita: 14 por 1.000 nascidos vivos (em 2024: 9). -Gestantes com início do pré-natal até a 12a semana: 79%. -Gestantes com 7 ou mais consultas de pré-natal: 82%. -Gestantes com teste para sífilis realizado no 1o trimestre: 91%. -Gestantes com sífilis que receberam tratamento completo com penicilina benzatina: 88%. -Parcerias sexuais das gestantes com sífilis que foram testadas e tratadas: 17%. Na investigação dos 56 casos de sífilis congênita, constatou-se que: 31 ocorreram em filhos de gestantes que completaram o tratamento com penicilina benzatina, mas apresentaram aumento de quatro vezes ou mais nos títulos do VDRL ao longo da gestação, com parceria sexual não tratada; 15 em filhos de gestantes não tratadas ou com tratamento incompleto; e 10 em filhos de gestantes com diagnóstico após o 1o trimestre. Com base nos indicadores e na investigação apresentados, a ação prioritária do plano de ação do município para reduzir a incidência de sífilis congênita é:";
    assertSlices(statement);
    render(<TextWithTables text={statement} hl={[]} field="s" associationColumns />);
    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    expect(items[0]!.textContent).toMatch(/^-Taxa/);
    expect(items[1]!.textContent).toMatch(/^-Incid/);
    expect(items[6]!.textContent).toMatch(/^-Parcerias/);
    expect(items[6]!.textContent).not.toContain("Na investiga");
    expect(screen.getByText(/^Na investiga/)).toBeTruthy();
  });
  it("keeps Roman assertion labels and does not reinterpret a lone clinical IV heading", () => {
    const statement = "Analise:\nI. Primeira assertiva\nII \u2013 Segunda assertiva\nIII) Terceira assertiva";
    assertSlices(statement);
    render(<TextWithTables text={statement} hl={[]} field="s" associationColumns />);
    expect(screen.getByRole("list").tagName).toBe("OL");
    expect(screen.getAllByRole("listitem").map(item => item.textContent!.trim())).toEqual([
      "I. Primeira assertiva", "II \u2013 Segunda assertiva", "III) Terceira assertiva",
    ]);
    expect(parseStatementLists("Conduta:\nIV. Via intravenosa\nMonitorar").every(b => b.kind === "text")).toBe(true);
  });
  it("renders numbered and bulleted JSON-imported lines without changing the source", () => {
    const statement = "Dados:\n1. Cefaleia\n2. Febre\n- Hipotensao\n- Dispineia\nQual a conduta?";
    const [q] = parseQuestionsJson(JSON.stringify([{ enunciado: statement, alternativas: ["a","b"], resposta: "A" }]));
    expect(q!.statement).toBe(statement);
    assertSlices(statement);
    render(<TextWithTables text={q!.statement} hl={["Cefaleia"]} field="s" associationColumns />);
    const lists = screen.getAllByRole("list");
    expect(lists.map((l) => l.tagName)).toEqual(["OL", "UL"]);
    expect(lists.map(l => within(l).getAllByRole("listitem").length)).toEqual([2,2]);
    expect(screen.getByText("Cefaleia").tagName).toBe("MARK");
  });

  it("preserves positional highlights across list item boundaries", () => {
    const statement = "Sinais:\n- Febre\n- Tosse\n- Dor";
    const start = statement.indexOf("Febre");
    const end = statement.indexOf("Tosse") + "Tosse".length;
    const { container } = render(<TextWithTables text={statement} hl={[`s:${start}:${end}:pink`]} field="s" />);
    const marks = [...container.querySelectorAll("mark")];
    expect(marks.map((m) => m.textContent).join("")).toBe(statement.slice(start,end));
    expect(marks.every((m) => m.dataset["color"] === "pink")).toBe(true);
  });

  it("does not interpret clinical hyphens, decimals, ranges or single inline dashes as lists", () => {
    for (const text of [
      "Paciente HIV-negativo. PA 120-140 mmHg. pH 7.35. Delta: -5 mEq/L.",
      "Achado: -Positivo em um exame, mas sem outros sinais.",
      "Valores: 1.5 mg/dL e 2.3 mg/dL.",
      "Sodio: 134 mEq/L\n- 4 mEq/L de diferenca\nOutro dado",
      "Teste: primeira dose. - Outra dose.",
    ]) {
      assertSlices(text);
      expect(parseStatementLists(text).every(b => b.kind === "text")).toBe(true);
    }
  });

  it("renders list and existing Markdown table together", async () => {
    const text = "- Febre\n- Tosse\n\n| Exame | Valor |\n| --- | --- |\n| Hb | 10 |";
    render(<TextWithTables text={text} hl={["s0:2:7"]} field="s" associationColumns />);
    expect(screen.getByRole("list")).toBeTruthy();
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByText("Febre").tagName).toBe("MARK");
  });

  it("offers both list templates only to opted-in enunciado editors", () => {
    const insert = vi.fn();
    const { rerender } = render(<InsertTableButton onInsert={insert} />);
    expect(screen.queryByRole("button", { name: "Inserir lista" })).toBeNull();
    rerender(<InsertTableButton onInsert={insert} lists />);
    fireEvent.click(screen.getByRole("button", { name: "Inserir lista" }));
    expect(insert).toHaveBeenLastCalledWith("\n- Item 1\n- Item 2\n");
    fireEvent.click(screen.getByRole("button", { name: "Inserir lista numerada" }));
    expect(insert).toHaveBeenLastCalledWith("\n1. Item 1\n2. Item 2\n");
    expect(screen.getByRole("button", { name: "Inserir tabela" })).toBeTruthy();
  });
});