import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SummaryEditor } from "@/components/SummaryEditor";
import { discardSummaryDraft, readSummaryDraft, summaryDraftKey, writeSummaryDraft } from "@/lib/summary-draft";

const db = vi.hoisted(() => ({ insert: vi.fn(), update: vi.fn(), done: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({
    insert: (payload: unknown) => {
      db.insert(payload);
      return { select: () => ({ single: db.done }) };
    },
    update: (payload: unknown) => {
      db.update(payload);
      return { eq: () => ({ select: () => ({ single: db.done }) }) };
    },
  }) },
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  ClientOnly: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/RichSummaryEditor", () => ({
  RichSummaryEditor: ({ content, onChange }: { content: string; onChange: (html: string) => void }) => (
    <textarea aria-label="Conteúdo do resumo" value={content} onChange={event => onChange(event.target.value)} />
  ),
}));

const user = "test-account";
const text = (name: string) => screen.getByRole("textbox", { name });
const change = (name: string, value: string) => fireEvent.change(text(name), { target: { value } });
beforeEach(() => {
  localStorage.clear();
  db.insert.mockClear();
  db.update.mockClear();
  db.done.mockReset().mockResolvedValue({ data: { id: "s1" }, error: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("guarda o conteúdo mais recente ao recarregar, isolado por conta, sem usar o banco", async () => {
  render(<SummaryEditor draftOwner={user} onSaved={vi.fn()} onCancel={vi.fn()} />);
  await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  change("Título", "  Resumo local  ");
  fireEvent.change(screen.getByRole("combobox", { name: "Área" }), { target: { value: "Pediatria" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Assunto (opcional)" }), { target: { value: "Crescimento" } });
  change("Conteúdo do resumo", "<h2>Nota</h2><p>Últimas palavras.</p>");
  const reload = new Event("beforeunload", { cancelable: true });
  act(() => { window.dispatchEvent(reload); });
  expect(reload.defaultPrevented).toBe(false);
  const saved = readSummaryDraft(user);
  expect(saved?.fields).toEqual({
    title: "  Resumo local  ", area: "Pediatria", subject: "Crescimento",
    content: "<h2>Nota</h2><p>Últimas palavras.</p>", is_public: false,
  });
  expect(readSummaryDraft("outra-conta")).toBeNull();
  expect(db.insert).not.toHaveBeenCalled();
  cleanup();
  render(<SummaryEditor draftOwner={user} localDraft={saved} onSaved={vi.fn()} onCancel={vi.fn()} />);
  expect(text("Título")).toHaveValue("  Resumo local  ");
  expect(await screen.findByRole("textbox", { name: "Conteúdo do resumo" })).toHaveValue("<h2>Nota</h2><p>Últimas palavras.</p>");
});

it("mantém ao fechar e remove a cópia local apenas depois do primeiro salvar bem-sucedido", async () => {
  const close = vi.fn();
  render(<SummaryEditor draftOwner={user} defaultArea="Pediatria" defaultSubject="Crescimento" onSaved={vi.fn()} onCancel={close} />);
  change("Título", "Resumo");
  fireEvent.click(screen.getByRole("button", { name: "Fechar rascunho" }));
  expect(close).toHaveBeenCalledOnce();
  const saved = readSummaryDraft(user);
  expect(saved?.fields.title).toBe("Resumo");
  cleanup();
  const finish = vi.fn();
  render(<SummaryEditor draftOwner={user} localDraft={saved} onSaved={finish} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(finish).toHaveBeenCalledWith("s1"));
  expect(db.insert).toHaveBeenCalledOnce();
  expect(readSummaryDraft(user)).toBeNull();
});

it("protege o texto quando o navegador recusa gravar o rascunho", () => {
  const close = vi.fn();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("storage full", "QuotaExceededError"); });
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SummaryEditor draftOwner={user} onSaved={vi.fn()} onCancel={close} />);
  change("Título", "Não pode sumir");
  const reload = new Event("beforeunload", { cancelable: true });
  act(() => { window.dispatchEvent(reload); });
  expect(reload.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Fechar rascunho" }));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível guardar");
  expect(text("Título")).toHaveValue("Não pode sumir");
});

it("não descarta nem sobrescreve um rascunho diferente de outra aba", () => {
  const fields = { title: "Um", area: "", subject: "", content: "", is_public: false };
  expect(writeSummaryDraft(user, { id: "a", fields })).toBe(true);
  expect(writeSummaryDraft(user, { id: "b", fields: { ...fields, title: "Outro" } })).toBe(false);
  expect(discardSummaryDraft(user, "b")).toBe(false);
  expect(readSummaryDraft(user)?.fields.title).toBe("Um");
  expect(discardSummaryDraft(user, "a")).toBe(true);
  expect(localStorage.getItem(summaryDraftKey(user))).toBeNull();
});

it("mantém a edição mais recente se uma primeira gravação terminar enquanto o usuário ainda digita", async () => {
  let resolve: (result: { data: { id: string }; error: null }) => void = () => {};
  db.done.mockImplementationOnce(() => new Promise<typeof result>(done => { resolve = done; }));
  const result = { data: { id: "s1" }, error: null };
  const finish = vi.fn();
  render(<SummaryEditor draftOwner={user} defaultArea="Pediatria" defaultSubject="Crescimento" onSaved={finish} onCancel={vi.fn()} />);
  change("Título", "Título enviado");
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(db.insert).toHaveBeenCalledOnce());
  change("Título", "Título mais recente");
  await act(async () => { resolve(result); });
  const draft = readSummaryDraft(user);
  expect(draft?.fields.title).toBe("Título mais recente");
  expect(draft?.savedId).toBe("s1");
  expect(finish).not.toHaveBeenCalled();
  cleanup();
  render(<SummaryEditor draftOwner={user} localDraft={draft} onSaved={finish} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(db.update).toHaveBeenCalledOnce());
  await waitFor(() => expect(finish).toHaveBeenCalledWith("s1"));
  expect(db.insert).toHaveBeenCalledOnce();
  expect(readSummaryDraft(user)).toBeNull();
});

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({ facets: [
    { kind: "area", parent: null, value: "Pediatria" },
    { kind: "subject", parent: "Pediatria", value: "Crescimento" },
    { kind: "subject", parent: "Pediatria", value: "Vacinas" },
  ], pending: false, partial: false, retry: () => {} }),
}));

it("não salva sem decidir o vínculo e exige confirmar o aviso para salvar sem vínculo", async () => {
  render(<SummaryEditor draftOwner={user} onSaved={vi.fn()} onCancel={vi.fn()} />);
  change("Título", "Resumo sem vínculo");
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  expect(db.insert).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Não vincular a área ou assunto" }));
  const warning = await screen.findByRole("alertdialog");
  expect(warning).toHaveTextContent("Na Área de Estudo, este material ficará em “Sem vínculo”.");
  expect(warning).toHaveTextContent("às questões, aos flashcards nem aos resumos");
  const icon = warning.querySelector<SVGElement>(".text-warning svg");
  const title = screen.getByRole("heading", { name: "Atenção: material sem vínculo" });
  expect(icon).toHaveClass("size-12");
  expect(title).not.toContainElement(icon);
  expect(icon?.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
  expect(db.insert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Não vincular a área ou assunto" }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar sem vínculo" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({
    area: "Sem vínculo", subject: "Sem vínculo",
  })));
});

it("edita um resumo existente escolhendo somente uma área do catálogo", async () => {
  render(<SummaryEditor summary={{
    id: "s1", user_id: user, title: "Resumo existente", content: "", is_public: false,
    area: "Antiga", subject: "Assunto fora do catálogo", created_at: "", updated_at: "",
  }} onSaved={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Área" }), { target: { value: "Pediatria" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(db.update).toHaveBeenCalledWith(expect.objectContaining({
    area: "Pediatria", subject: "Sem assunto",
  })));
});
