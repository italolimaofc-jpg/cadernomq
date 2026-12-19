import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SummaryEditor, type SummaryEditorHandle } from "@/components/SummaryEditor";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  ClientOnly: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/RichSummaryEditor", () => ({
  RichSummaryEditor: ({ content, onChange }: { content: string; onChange: (value: string) => void }) =>
    <textarea aria-label="Conteúdo do resumo" value={content} onChange={e => onChange(e.target.value)} />,
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Draft() {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const editor = useRef<SummaryEditorHandle>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} onClick={() => setOpen(true)}>Novo</button>
    <SummaryWorkspace open={open} fullscreen={full} title="Novo resumo" onFullscreenChange={setFull}
      onClose={() => void editor.current?.requestClose()} onRestoreFocus={() => trigger.current?.focus()}>
      <SummaryEditor ref={editor} defaultArea="Pediatria" defaultSubject="Crescimento"
        onCancel={() => setOpen(false)} onSaved={() => {}} />
    </SummaryWorkspace>
  </>;
}

it("expande e recolhe o mesmo editor, sem perder texto nem fechar por clique externo", async () => {
  render(<Draft />);
  fireEvent.click(screen.getByRole("button", { name: "Novo" }));
  const summary = screen.getByRole("dialog", { name: "Novo resumo" });
  const text = await within(summary).findByRole("textbox", { name: "Conteúdo do resumo" });
  fireEvent.change(within(summary).getByRole("textbox", { name: "Título" }), { target: { value: "Meu título" } });
  fireEvent.change(text, { target: { value: "Minhas anotações" } });
  fireEvent.click(within(summary).getByRole("button", { name: "Tela cheia" }));
  expect(summary).toHaveAttribute("data-fullscreen", "true");
  const page = text.closest('[class*="px-[clamp"]');
  expect(page).toHaveClass("px-[clamp(1rem,5vw,6rem)]");
  expect(page).not.toHaveClass("lg:w-[clamp(60rem,70%,84rem)]");
  expect(within(summary).getByRole("textbox", { name: "Conteúdo do resumo" })).toBe(text);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(summary).toHaveAttribute("data-fullscreen", "false");
  expect(page).toHaveClass("px-4", "sm:px-8");
  fireEvent.pointerDown(document.body);
  expect(summary).toBeVisible();
  expect(text).toHaveValue("Minhas anotações");
  expect(within(summary).getByRole("textbox", { name: "Título" })).toHaveValue("Meu título");
});

it("pede confirmação ao fechar um novo rascunho alterado e devolve o foco", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<Draft />);
  const opener = screen.getByRole("button", { name: "Novo" });
  fireEvent.click(opener);
  fireEvent.change(screen.getByRole("textbox", { name: "Título" }), { target: { value: "Rascunho" } });
  fireEvent.click(screen.getByRole("button", { name: "Fechar resumo" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Fechar resumo" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(opener).toHaveFocus());
});

it("centraliza a largura de leitura apenas em tela cheia", () => {
  function Reader() {
    const [full, setFull] = useState(false);
    return (
      <SummaryWorkspace open reading fullscreen={full} title="Resumo" onFullscreenChange={setFull}
        onClose={() => {}} onRestoreFocus={() => {}}>
        <h2>Texto do resumo</h2>
      </SummaryWorkspace>
    );
  }
  render(<Reader />);
  const dialog = screen.getByRole("dialog", { name: "Resumo" });
  const text = within(dialog).getByRole("heading", { name: "Texto do resumo" });
  const page = text.parentElement?.parentElement;
  expect(page).toHaveClass("mx-auto", "max-w-4xl");
  fireEvent.click(within(dialog).getByRole("button", { name: "Tela cheia" }));
  expect(page).toHaveClass("mx-auto", "lg:w-[clamp(60rem,70%,84rem)]", "lg:max-w-[calc(100%_-_4rem)]");
  expect(page?.parentElement).toHaveClass("lg:[scrollbar-gutter:stable_both-edges]");
  fireEvent.click(within(dialog).getByRole("button", { name: "Sair da tela cheia" }));
  expect(page).toHaveClass("mx-auto", "max-w-4xl");
});

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [
    { kind: "area", parent: null, value: "Pediatria" },
    { kind: "subject", parent: "Pediatria", value: "Crescimento" },
    { kind: "subject", parent: "Pediatria", value: "Vacinas" },
  ], pending: false, partial: false, retry: () => {} }),
}));
