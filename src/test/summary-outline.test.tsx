import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SummaryOutline } from "@/components/SummaryOutline";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";

afterEach(cleanup);

function Page() {
  const content = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  return <>
    <button onClick={() => setEditing(true)}>Editar</button>
    <div ref={viewport} data-testid="scroll"><div ref={content}>
      <header><h1>Título do documento</h1></header>
      {editing ? <div className="tiptap"><h2>Nova seção</h2><h3>Detalhe novo</h3></div>
        : <div className="summary-prose"><h2>Diagnóstico</h2><h3>Conduta</h3><h3> </h3></div>}
      <div className="hidden"><div className="tiptap"><h3>Não mostrar</h3></div></div>
    </div></div>
    <SummaryOutline id="toc" content={content} viewport={viewport} />
  </>;
}

it("lista apenas títulos do corpo visível em ordem e navega pelo mesmo painel", async () => {
  render(<Page />);
  const outline = screen.getByRole("navigation", { name: "Sumário do resumo" });
  expect(within(outline).getAllByRole("button").map(x => x.textContent)).toEqual(["Diagnóstico", "Conduta"]);
  const scroller = screen.getByTestId("scroll");
  const scroll = vi.fn();
  scroller.scrollTo = scroll;
  fireEvent.click(within(outline).getByRole("button", { name: "Conduta" }));
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  fireEvent.click(screen.getByRole("button", { name: "Editar" }));
  await waitFor(() => expect(within(outline).getAllByRole("button").map(x => x.textContent)).toEqual(["Nova seção", "Detalhe novo"]));
});

it("monta e recolhe o sumário sem remontar o conteúdo em edição", () => {
  function WithWorkspace() {
    const [outline, setOutline] = useState(false);
    return <SummaryWorkspace open fullscreen title="Meu resumo" outlineOpen={outline} onOutlineChange={setOutline}
      onFullscreenChange={() => {}} onClose={() => {}} onRestoreFocus={() => {}}>
      <div className="tiptap"><textarea aria-label="Rascunho" defaultValue="Guarde o texto" /><h2>Seção</h2></div>
    </SummaryWorkspace>;
  }
  render(<WithWorkspace />);
  const textarea = screen.getByRole("textbox", { name: "Rascunho" });
  fireEvent.change(textarea, { target: { value: "Texto atualizado" } });
  fireEvent.click(screen.getByRole("button", { name: "Sumário" }));
  expect(screen.getByRole("navigation", { name: "Sumário do resumo" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Rascunho" })).toBe(textarea);
  fireEvent.click(screen.getByRole("button", { name: "Sumário" }));
  expect(screen.queryByRole("navigation", { name: "Sumário do resumo" })).toBeNull();
  expect(textarea).toHaveValue("Texto atualizado");
});
