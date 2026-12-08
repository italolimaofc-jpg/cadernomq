import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SummaryCallout } from "../lib/summary-slash";
import { toSummaryHtml } from "../lib/summary-content";

afterEach(cleanup);

describe("bloco de destaque personalizável", () => {
  it("edita título e cor do bloco legado, salva no HTML e reabre sem mudar o corpo", async () => {
    let html = "";
    let readHtml: () => string = () => "";
    const legacy = '<aside data-summary-callout="true"><p>Corpo original</p></aside>';
    function Preview({ content }: { content: string }) {
      const editor = useEditor({
        extensions: [StarterKit, SummaryCallout],
        content: toSummaryHtml(content),
        onUpdate: ({ editor }) => { html = editor.getHTML(); },
      });
      if (editor) readHtml = () => editor.getHTML();
      return <EditorContent editor={editor} />;
    }
    const first = render(<Preview content={legacy} />);
    expect(await screen.findByText("Destaque")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Editar título e cor do destaque" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Título" }), { target: { value: "Conduta <1 ano>" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Cor" }), { target: { value: "azul" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar destaque" }));
    await waitFor(() => expect(html).toContain('data-callout-color="azul"'));
    expect(toSummaryHtml(html)).toContain("data-callout-title=");
    expect(toSummaryHtml(html)).toContain("<p>Corpo original</p>");
    first.unmount();

    render(<Preview content={html} />);
    expect(await screen.findByText("Conduta <1 ano>")).toBeInTheDocument();
    expect(screen.getByText("Corpo original")).toBeInTheDocument();
    expect(readHtml()).toContain('data-callout-color="azul"');
    fireEvent.click(screen.getByRole("button", { name: "Editar título e cor do destaque" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Título" }), { target: { value: "Não salvar" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Conduta <1 ano>")).toBeInTheDocument();
  });

  it("ignora cor fora da paleta ou atributos de aside comum e preserva texto literal", () => {
    const html = toSummaryHtml('<aside data-summary-callout="true" data-callout-title="Revisão &quot;rápida&quot;" data-callout-color="url(bad)" onclick="bad()"><p>Corpo</p></aside><aside data-callout-title="Não é um destaque"><p>Outro</p></aside>');
    expect(html).toContain("Revisão");
    expect(html).not.toMatch(/data-callout-color|onclick|Não é um destaque/);
    expect(html).toContain("<p>Corpo</p>");
  });
});
