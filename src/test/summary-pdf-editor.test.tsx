import { act, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { RichSummaryEditor, type RichSummaryEditorHandle } from "@/components/RichSummaryEditor";

vi.mock("@/lib/images", () => ({ uploadImage: vi.fn() }));

describe("texto importado do PDF no editor de resumos", () => {
  it("acrescenta páginas ao conteúdo existente sem executar marcação do PDF", async () => {
    const ref = createRef<RichSummaryEditorHandle>();
    const onChange = vi.fn();
    render(<RichSummaryEditor ref={ref} content="<p>Anotação anterior</p>" onChange={onChange} onUploading={vi.fn()} />);
    const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
    await waitFor(() => expect(ref.current).not.toBeNull());

    act(() => {
      expect(ref.current?.appendPdfPages([
        { number: 1, text: "Linha um\nLinha dois" },
        { number: 3, text: "<script>texto</script>" },
      ])).toBe(true);
    });
    expect(editor.querySelector("p")).toHaveTextContent("Anotação anterior");
    expect(Array.from(editor.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual(["Página 1", "Página 3"]);
    expect(editor.querySelector("script")).toBeNull();
    expect(editor).toHaveTextContent("<script>texto</script>");
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("&lt;script&gt;texto&lt;/script&gt;"));
  });

  it("preenche um resumo vazio sem deixar um parágrafo vazio no início", async () => {
    const ref = createRef<RichSummaryEditorHandle>();
    render(<RichSummaryEditor ref={ref} content="" onChange={vi.fn()} onUploading={vi.fn()} />);
    const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
    await waitFor(() => expect(ref.current).not.toBeNull());

    act(() => {
      expect(ref.current?.appendPdfPages([{ number: 1, text: "Texto local" }])).toBe(true);
    });
    expect(editor.firstElementChild?.tagName).toBe("H2");
    expect(editor).toHaveTextContent("Página 1Texto local");
  });
});

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [
    { kind: "area", parent: null, value: "Pediatria" },
    { kind: "subject", parent: "Pediatria", value: "Crescimento" },
    { kind: "subject", parent: "Pediatria", value: "Vacinas" },
  ], pending: false, partial: false, retry: () => {} }),
}));
